import type {
  DuplicateMatch,
  Expense,
  ExpenseSplit,
  FamilyMember,
  MemberFinancialSummary,
  MonthlySettlementResult,
  ReceiptLineItem,
  ReceiptOcrExtraction,
  ReceiptRecord,
} from '../types/domain.js';

export const DEFAULT_CATEGORY_NAMES = [
  'Supermercado',
  'Moradia',
  'Água',
  'Energia',
  'Internet',
  'Transporte',
  'Saúde',
  'Educação',
  'Lazer',
  'Alimentação',
  'Compras',
  'Outros',
] as const;

/**
 * Converte valor monetário em string ou número (ex: "R$ 99,99", "99.99", 99.99)
 * para inteiro em centavos sem erro de ponto flutuante.
 */
export function parseBRLToCents(input: string | number): number {
  if (typeof input === 'number') {
    if (!Number.isFinite(input)) return 0;
    return Math.round(input * 100);
  }

  const trimmed = input.trim();
  if (!trimmed) return 0;

  // Remove símbolo R$, espaços e caracteres inválidos
  let normalized = trimmed.replace(/[R$\s]/gi, '');

  // Se houver vírgula e ponto (formato brasileiro 1.234,56)
  if (normalized.includes(',') && normalized.includes('.')) {
    const lastComma = normalized.lastIndexOf(',');
    const lastDot = normalized.lastIndexOf('.');
    if (lastComma > lastDot) {
      normalized = normalized.replace(/\./g, '').replace(',', '.');
    } else {
      normalized = normalized.replace(/,/g, '');
    }
  } else if (normalized.includes(',')) {
    normalized = normalized.replace(',', '.');
  }

  const match = normalized.match(/^-?\d+(?:\.\d{1,2})?/);
  if (!match) return 0;

  const [wholePart, decPart = ''] = match[0].split('.');
  const isNegative = wholePart.startsWith('-');
  const absWhole = Math.abs(parseInt(wholePart, 10) || 0);
  const paddedDec = (decPart + '00').slice(0, 2);
  const cents = absWhole * 100 + parseInt(paddedDec, 10);

  return isNegative ? -cents : cents;
}

/**
 * Formata um inteiro em centavos para moeda brasileira (R$ 1.234,56).
 */
export function formatCentsToBRL(cents: number): string {
  const safeCents = Number.isFinite(cents) ? Math.round(cents) : 0;
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(safeCents / 100);
}

/**
 * Formata uma data ISO YYYY-MM-DD para o padrão brasileiro DD/MM/AAAA.
 */
export function formatDateBR(isoDate: string): string {
  if (!isoDate) return '';
  const match = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return isoDate;
  return `${match[3]}/${match[2]}/${match[1]}`;
}

/**
 * Extrai ano e mês estritamente a partir da data da compra (Regra de negócio #1).
 */
export function getYearMonthFromDate(isoDate: string): { year: number; month: number } | null {
  const match = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return null;
  return {
    year: parseInt(match[1], 10),
    month: parseInt(match[2], 10),
  };
}

/**
 * Divisão meio a meio determinística em centavos.
 * Exemplo: R$ 99,99 (9999 centavos) -> [5000, 4999].
 * O centavo restante é sempre atribuído ao primeiro membro da lista ordenada.
 */
export function calculateEqualSplit(
  totalCents: number,
  memberIds: [string, string]
): ExpenseSplit[] {
  if (totalCents <= 0) {
    throw new Error('O valor da despesa deve ser maior que zero.');
  }

  const baseCents = Math.floor(totalCents / 2);
  const remainder = totalCents - baseCents * 2;

  return [
    {
      member_id: memberIds[0],
      percentage: 50,
      amount_cents: baseCents + remainder,
    },
    {
      member_id: memberIds[1],
      percentage: 50,
      amount_cents: baseCents,
    },
  ];
}

/**
 * Divisão personalizada por percentual usando o método do maior resto (Hamilton)
 * garantindo que a soma das parcelas em centavos seja EXATAMENTE igual a totalCents.
 */
export function calculateCustomSplit(
  totalCents: number,
  inputs: { memberId: string; percentage: number }[]
): ExpenseSplit[] {
  if (totalCents <= 0) {
    throw new Error('O valor da despesa deve ser maior que zero.');
  }
  if (inputs.length !== 2) {
    throw new Error('A divisão deve envolver exatamente 2 integrantes.');
  }

  const pctSum = inputs.reduce((acc, item) => acc + item.percentage, 0);
  if (Math.abs(pctSum - 100) > 0.01) {
    throw new Error('A soma dos percentuais de divisão deve ser exatamente 100%.');
  }

  for (const item of inputs) {
    if (item.percentage < 0 || item.percentage > 100) {
      throw new Error('Os percentuais devem estar entre 0% e 100%.');
    }
  }

  // Cálculo em milésimos de centavo para evitar ponto flutuante
  const rawAllocations = inputs.map((item, idx) => {
    const exactCents = (totalCents * Math.round(item.percentage * 100)) / 10000;
    const floored = Math.floor(exactCents);
    const remainder = exactCents - floored;
    return {
      idx,
      memberId: item.memberId,
      percentage: Number(item.percentage.toFixed(2)),
      floored,
      remainder,
    };
  });

  const allocatedSum = rawAllocations.reduce((acc, item) => acc + item.floored, 0);
  let missingCents = totalCents - allocatedSum;

  // Distribui centavos faltantes de forma determinística pelo maior resto (e menor índice em empate)
  const orderedByRemainder = [...rawAllocations].sort((a, b) => {
    if (Math.abs(b.remainder - a.remainder) > 1e-9) {
      return b.remainder - a.remainder;
    }
    return a.idx - b.idx;
  });

  for (let i = 0; i < missingCents; i++) {
    orderedByRemainder[i % orderedByRemainder.length].floored += 1;
  }

  return rawAllocations.map((item) => ({
    member_id: item.memberId,
    percentage: item.percentage,
    amount_cents: item.floored,
  }));
}

/**
 * Valida se as parcelas da despesa somam exatamente o valor total.
 */
export function validateSplitsSum(totalCents: number, splits: ExpenseSplit[]): boolean {
  const sum = splits.reduce((acc, split) => acc + split.amount_cents, 0);
  return sum === totalCents;
}

/**
 * Calcula todos os indicadores do mês e o acerto líquido entre as duas pessoas.
 * Segue estritamente as regras:
 * - Competência pela data da compra (purchase_date)
 * - Despesa da casa entra uma única vez no total mensal
 * - Apenas despesas da casa com is_shared=true entram no acerto
 * - Despesas pessoais nunca interferem no saldo de acerto
 */
export function calculateMonthlySummaryAndSettlement(
  expenses: Expense[],
  members: FamilyMember[],
  year: number,
  month: number
): MonthlySettlementResult {
  const monthExpenses = expenses.filter((exp) => {
    const ym = getYearMonthFromDate(exp.purchase_date);
    return ym !== null && ym.year === year && ym.month === month;
  });

  let totalMonthCents = 0;
  let totalHouseCents = 0;
  let sharedHouseCents = 0;
  let nonSharedHouseCents = 0;
  let totalPersonalCents = 0;

  const summaryMap = new Map<string, MemberFinancialSummary>();
  for (const m of members) {
    summaryMap.set(m.id, {
      memberId: m.id,
      displayName: m.display_name,
      totalSpentOverallCents: 0,
      personalExpensesCents: 0,
      sharedPaidCents: 0,
      sharedResponsibilityCents: 0,
      netBalanceCents: 0,
    });
  }

  for (const expense of monthExpenses) {
    totalMonthCents += expense.amount_cents;

    const payerSummary = summaryMap.get(expense.paid_by_member_id);
    if (payerSummary) {
      payerSummary.totalSpentOverallCents += expense.amount_cents;
    }

    if (expense.expense_type === 'personal') {
      totalPersonalCents += expense.amount_cents;
      const ownerId = expense.owner_member_id ?? expense.paid_by_member_id;
      const ownerSummary = summaryMap.get(ownerId);
      if (ownerSummary) {
        ownerSummary.personalExpensesCents += expense.amount_cents;
      }
      continue;
    }

    // Despesa da casa
    totalHouseCents += expense.amount_cents;

    if (!expense.is_shared) {
      nonSharedHouseCents += expense.amount_cents;
      continue;
    }

    sharedHouseCents += expense.amount_cents;
    if (payerSummary) {
      payerSummary.sharedPaidCents += expense.amount_cents;
    }

    // Responsabilidade por pessoa com base nas parcelas salvas (ou fallback igual se legado)
    if (expense.expense_splits && expense.expense_splits.length > 0) {
      for (const split of expense.expense_splits) {
        const memberSummary = summaryMap.get(split.member_id);
        if (memberSummary) {
          memberSummary.sharedResponsibilityCents += split.amount_cents;
        }
      }
    } else if (members.length === 2) {
      const fallbackSplits = calculateEqualSplit(expense.amount_cents, [
        members[0].id,
        members[1].id,
      ]);
      for (const split of fallbackSplits) {
        const memberSummary = summaryMap.get(split.member_id);
        if (memberSummary) {
          memberSummary.sharedResponsibilityCents += split.amount_cents;
        }
      }
    } else if (payerSummary) {
      payerSummary.sharedResponsibilityCents += expense.amount_cents;
    }
  }

  const memberSummaries = Array.from(summaryMap.values()).map((summary) => ({
    ...summary,
    netBalanceCents: summary.sharedPaidCents - summary.sharedResponsibilityCents,
  }));

  let transfer: MonthlySettlementResult['transfer'] = null;

  if (memberSummaries.length === 2) {
    const creditors = memberSummaries.filter((m) => m.netBalanceCents > 0);
    const debtors = memberSummaries.filter((m) => m.netBalanceCents < 0);

    if (creditors.length === 1 && debtors.length === 1) {
      const transferAmount = Math.min(
        creditors[0].netBalanceCents,
        Math.abs(debtors[0].netBalanceCents)
      );
      if (transferAmount > 0) {
        transfer = {
          fromMemberId: debtors[0].memberId,
          fromMemberName: debtors[0].displayName,
          toMemberId: creditors[0].memberId,
          toMemberName: creditors[0].displayName,
          amountCents: transferAmount,
        };
      }
    }
  }

  return {
    year,
    month,
    totalMonthCents,
    totalHouseCents,
    sharedHouseCents,
    nonSharedHouseCents,
    totalPersonalCents,
    memberSummaries,
    transfer,
  };
}

/**
 * Sugere uma categoria dentre as 12 iniciais com base no estabelecimento e palavras-chave.
 */
export function suggestCategoryFromText(merchantOrDescription: string, extraText = ''): string {
  const corpus = `${merchantOrDescription} ${extraText}`
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

  const rules: { category: string; keywords: string[] }[] = [
    {
      category: 'Supermercado',
      keywords: [
        'supermercado',
        'mercado',
        'atacadao',
        'assai',
        'carrefour',
        'extra',
        'pao de acucar',
        'hortifruti',
        'sacolao',
        'acougue',
        'padaria',
        'mercearia',
      ],
    },
    {
      category: 'Água',
      keywords: ['sabesp', 'sanepar', 'copasa', 'cedae', 'embasa', 'conta de agua', 'agua e esgoto', 'saneamento'],
    },
    {
      category: 'Energia',
      keywords: ['enel', 'cpfl', 'cemig', 'light', 'coelba', 'celesc', 'equatorial', 'energia eletrica', 'conta de luz'],
    },
    {
      category: 'Internet',
      keywords: ['vivo fibra', 'claro net', 'tim fibra', 'oi fibra', 'internet', 'banda larga', 'provedor', 'fibra'],
    },
    {
      category: 'Moradia',
      keywords: ['aluguel', 'condominio', 'iptu', 'imobiliaria', 'gas', 'manutencao casa', 'leroy', 'telhanorte'],
    },
    {
      category: 'Transporte',
      keywords: ['uber', '99app', 'posto', 'combustivel', 'gasolina', 'etanol', 'estacionamento', 'pedagio', 'ipiranga', 'shell', 'metro', 'onibus'],
    },
    {
      category: 'Saúde',
      keywords: ['farmacia', 'drogaria', 'droga raia', 'drogasil', 'pacheco', 'hospital', 'clinica', 'laboratorio', 'exame', 'consulta', 'plano de saude', 'unimed'],
    },
    {
      category: 'Educação',
      keywords: ['escola', 'faculdade', 'universidade', 'curso', 'mensalidade', 'livraria', 'papelaria', 'udemy', 'alura'],
    },
    {
      category: 'Alimentação',
      keywords: ['restaurante', 'lanchonete', 'ifood', 'rappi', 'pizzaria', 'hamburguer', 'cafeteria', 'cafe', 'bar ', 'churrascaria'],
    },
    {
      category: 'Lazer',
      keywords: ['cinema', 'ingresso', 'netflix', 'spotify', 'amazon prime', 'disney', 'viagem', 'hotel', 'teatro', 'show', 'parque'],
    },
    {
      category: 'Compras',
      keywords: ['amazon', 'mercado livre', 'shopee', 'magalu', 'magazine luiza', 'americanas', 'renner', 'riachuelo', 'cea', 'vestuario', 'calcados'],
    },
  ];

  for (const rule of rules) {
    if (rule.keywords.some((kw) => corpus.includes(kw))) {
      return rule.category;
    }
  }

  return 'Outros';
}

/**
 * Higieniza os dados extraídos do comprovante aplicando as regras financeiras obrigatórias:
 * - Nunca usar valor pago em dinheiro ou troco ou subtotal bruto como valor total.
 * - Quando há subtotal e desconto, garante consistência de total = subtotal - desconto caso total esteja ausente ou igual ao subtotal.
 */
function normalizeCnpj(rawCnpj: string | null | undefined): string | null {
  if (!rawCnpj || typeof rawCnpj !== 'string') return null;
  const digits = rawCnpj.replace(/\D/g, '');
  if (digits.length !== 14) return null;
  return `${digits.slice(0, 2)}.${digits.slice(2, 5)}.${digits.slice(5, 8)}/${digits.slice(8, 12)}-${digits.slice(12, 14)}`;
}

function sanitizeReceiptItems(rawItems: unknown): ReceiptLineItem[] {
  if (!Array.isArray(rawItems)) return [];
  const clean: ReceiptLineItem[] = [];
  for (const item of rawItems) {
    if (!item || typeof item !== 'object') continue;
    const row = item as Partial<ReceiptLineItem>;
    const name = typeof row.name === 'string' ? row.name.trim() : '';
    if (!name) continue;

    const quantity =
      typeof row.quantity === 'number' && Number.isFinite(row.quantity) && row.quantity > 0
        ? Number(row.quantity.toFixed(3))
        : 1;

    const unit =
      typeof row.unit === 'string' && row.unit.trim().length > 0
        ? row.unit.trim().slice(0, 16)
        : null;

    const unitPriceCents =
      typeof row.unit_price_cents === 'number' &&
      Number.isFinite(row.unit_price_cents) &&
      row.unit_price_cents >= 0
        ? Math.round(row.unit_price_cents)
        : null;

    const totalPriceCents =
      typeof row.total_price_cents === 'number' &&
      Number.isFinite(row.total_price_cents) &&
      row.total_price_cents >= 0
        ? Math.round(row.total_price_cents)
        : unitPriceCents !== null
          ? Math.round(unitPriceCents * quantity)
          : null;

    clean.push({
      name,
      quantity,
      unit,
      unit_price_cents: unitPriceCents,
      total_price_cents: totalPriceCents,
    });
  }
  return clean.slice(0, 100);
}

export function sanitizeReceiptExtraction(
  raw: Partial<ReceiptOcrExtraction>
): ReceiptOcrExtraction {
  const subtotal =
    typeof raw.subtotal_cents === 'number' && Number.isFinite(raw.subtotal_cents) && raw.subtotal_cents > 0
      ? Math.round(raw.subtotal_cents)
      : null;

  const discount =
    typeof raw.discount_cents === 'number' && Number.isFinite(raw.discount_cents) && raw.discount_cents >= 0
      ? Math.round(raw.discount_cents)
      : null;

  const amountPaid =
    typeof raw.amount_paid_cents === 'number' && Number.isFinite(raw.amount_paid_cents) && raw.amount_paid_cents > 0
      ? Math.round(raw.amount_paid_cents)
      : null;

  const change =
    typeof raw.change_cents === 'number' && Number.isFinite(raw.change_cents) && raw.change_cents >= 0
      ? Math.round(raw.change_cents)
      : null;

  let total =
    typeof raw.total_cents === 'number' && Number.isFinite(raw.total_cents) && raw.total_cents > 0
      ? Math.round(raw.total_cents)
      : null;

  // Se a IA retornou acidentalmente o valor recebido em dinheiro (quando há troco), corrige para amountPaid - change
  if (amountPaid !== null && change !== null && change > 0 && total === amountPaid) {
    total = amountPaid - change;
  }

  // Se existe subtotal e desconto > 0, e o total veio igual ao subtotal (ou nulo), aplica subtotal - desconto
  if (subtotal !== null && discount !== null && discount > 0) {
    const netExpected = subtotal - discount;
    if (netExpected > 0 && (total === null || total === subtotal)) {
      total = netExpected;
    }
  }

  const merchantName = raw.merchant_name?.trim() || null;
  const merchantCnpj = normalizeCnpj(raw.merchant_cnpj);
  const items = sanitizeReceiptItems(raw.items);

  const itemsText = items.map((i) => i.name).join(' ');
  const suggestedCategory =
    raw.suggested_category &&
    (DEFAULT_CATEGORY_NAMES as readonly string[]).includes(raw.suggested_category)
      ? raw.suggested_category
      : suggestCategoryFromText(merchantName ?? '', `${raw.additional_notes ?? ''} ${itemsText}`);

  const confidence =
    typeof raw.confidence === 'number' && Number.isFinite(raw.confidence)
      ? Math.max(0, Math.min(1, raw.confidence))
      : total !== null
        ? 0.75
        : 0.1;

  const unreadable = Boolean(raw.unreadable) || total === null || total <= 0;

  return {
    merchant_name: merchantName,
    merchant_cnpj: merchantCnpj,
    purchase_date:
      raw.purchase_date && /^\d{4}-\d{2}-\d{2}$/.test(raw.purchase_date)
        ? raw.purchase_date
        : null,
    subtotal_cents: subtotal,
    discount_cents: discount,
    total_cents: total,
    amount_paid_cents: amountPaid,
    change_cents: change,
    suggested_category: suggestedCategory,
    additional_notes: raw.additional_notes?.trim() || null,
    items,
    confidence,
    unreadable,
    unreadable_reason: unreadable
      ? raw.unreadable_reason?.trim() ||
        'Não foi possível identificar com clareza o valor total deste comprovante. Preencha ou corrija os dados manualmente.'
      : null,
  };
}

/**
 * Detecta possíveis comprovantes ou lançamentos duplicados na mesma família.
 */
export function detectPotentialDuplicateExpense(
  candidate: {
    amount_cents: number;
    purchase_date: string;
    description: string;
    file_hash?: string | null;
    ignoreExpenseId?: string;
  },
  existingExpenses: Expense[],
  existingReceipts: ReceiptRecord[] = []
): DuplicateMatch[] {
  const matches: DuplicateMatch[] = [];
  const seenExpenseIds = new Set<string>();

  // 1. Verifica hash exato do arquivo de comprovante
  if (candidate.file_hash) {
    const matchingReceipt = existingReceipts.find(
      (r) =>
        r.file_hash === candidate.file_hash &&
        r.expense_id &&
        r.expense_id !== candidate.ignoreExpenseId
    );
    if (matchingReceipt) {
      const linkedExpense = existingExpenses.find((e) => e.id === matchingReceipt.expense_id);
      if (linkedExpense) {
        seenExpenseIds.add(linkedExpense.id);
        matches.push({
          reason: 'same_receipt_file',
          message: `Este arquivo de comprovante já foi anexado ao lançamento "${linkedExpense.description}" em ${formatDateBR(linkedExpense.purchase_date)}.`,
          existingExpenseId: linkedExpense.id,
          existingDescription: linkedExpense.description,
          existingDate: linkedExpense.purchase_date,
          existingAmountCents: linkedExpense.amount_cents,
        });
      }
    }
  }

  // 2. Verifica mesma data + mesmo valor + descrição/estabelecimento similar
  const normCandidate = candidate.description
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();

  for (const exp of existingExpenses) {
    if (exp.id === candidate.ignoreExpenseId || seenExpenseIds.has(exp.id)) continue;

    if (exp.purchase_date === candidate.purchase_date && exp.amount_cents === candidate.amount_cents) {
      const normExisting = exp.description
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .trim();

      const similarText =
        normCandidate.length > 2 &&
        normExisting.length > 2 &&
        (normExisting.includes(normCandidate) || normCandidate.includes(normExisting));

      matches.push({
        reason: similarText ? 'same_amount_date_merchant' : 'same_amount_and_date',
        message: similarText
          ? `Já existe um lançamento muito parecido ("${exp.description}") no mesmo valor de ${formatCentsToBRL(exp.amount_cents)} em ${formatDateBR(exp.purchase_date)}.`
          : `Já existe uma despesa de ${formatCentsToBRL(exp.amount_cents)} na data ${formatDateBR(exp.purchase_date)} ("${exp.description}").`,
        existingExpenseId: exp.id,
        existingDescription: exp.description,
        existingDate: exp.purchase_date,
        existingAmountCents: exp.amount_cents,
      });
    }
  }

  return matches;
}
