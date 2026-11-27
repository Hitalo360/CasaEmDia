import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  calculateCustomSplit,
  calculateEqualSplit,
  calculateMonthlySummaryAndSettlement,
  detectPotentialDuplicateExpense,
  parseBRLToCents,
  sanitizeReceiptExtraction,
  validateSplitsSum,
} from '../src/lib/finance';
import {
  deleteExpenseAuthoritative,
  updateExpenseAuthoritative,
} from '../src/server/expenseService';
import type { Expense, FamilyMember, ReceiptRecord } from '../src/types/domain';

const ANA: FamilyMember = {
  id: 'member-ana',
  family_id: 'family-1',
  user_id: 'user-ana',
  display_name: 'Ana',
  role: 'admin',
  joined_at: '2026-01-01T00:00:00Z',
};

const BRUNO: FamilyMember = {
  id: 'member-bruno',
  family_id: 'family-1',
  user_id: 'user-bruno',
  display_name: 'Bruno',
  role: 'member',
  joined_at: '2026-01-02T00:00:00Z',
};

test('Teste 1 — Divisão de R$ 99,99 deve somar exatamente 9999 centavos', () => {
  const totalCents = parseBRLToCents('R$ 99,99');
  assert.equal(totalCents, 9999);

  // Divisão meio a meio: Ana R$ 50,00 (5000) e Bruno R$ 49,99 (4999)
  const equalSplits = calculateEqualSplit(totalCents, [ANA.id, BRUNO.id]);
  assert.equal(equalSplits[0].amount_cents, 5000);
  assert.equal(equalSplits[1].amount_cents, 4999);
  assert.equal(validateSplitsSum(totalCents, equalSplits), true);

  // Divisão personalizada (70% / 30%): 6999 + 3000 = 9999
  const customSplits = calculateCustomSplit(totalCents, [
    { memberId: ANA.id, percentage: 70 },
    { memberId: BRUNO.id, percentage: 30 },
  ]);
  const sum = customSplits.reduce((acc, s) => acc + s.amount_cents, 0);
  assert.equal(sum, 9999);
  assert.equal(validateSplitsSum(totalCents, customSplits), true);
});

test('Teste 2 — Compra com desconto: subtotal 160, desconto 10, recebido 200, troco 50 -> total 150,00', () => {
  // Cenário A: OCR retorna corretamente 15000
  const ok = sanitizeReceiptExtraction({
    merchant_name: 'Supermercado Central',
    purchase_date: '2026-03-15',
    subtotal_cents: 16000,
    discount_cents: 1000,
    total_cents: 15000,
    amount_paid_cents: 20000,
    change_cents: 5000,
    suggested_category: 'Supermercado',
    confidence: 0.96,
  });
  assert.equal(ok.total_cents, 15000);
  assert.equal(ok.unreadable, false);

  // Cenário B: Caso o modelo confunda total com valor pago em dinheiro (20000) ou subtotal (16000)
  const correctedFromPaid = sanitizeReceiptExtraction({
    merchant_name: 'Supermercado Central',
    subtotal_cents: 16000,
    discount_cents: 1000,
    total_cents: 20000,
    amount_paid_cents: 20000,
    change_cents: 5000,
  });
  assert.equal(correctedFromPaid.total_cents, 15000);

  const correctedFromSubtotal = sanitizeReceiptExtraction({
    merchant_name: 'Supermercado Central',
    subtotal_cents: 16000,
    discount_cents: 1000,
    total_cents: 16000,
  });
  assert.equal(correctedFromSubtotal.total_cents, 15000);
});

test('Teste 3 — Comprovante ilegível marca unreadable=true e permite preenchimento manual', () => {
  const unreadable = sanitizeReceiptExtraction({
    merchant_name: null,
    purchase_date: null,
    total_cents: null,
    confidence: 0.12,
    unreadable: true,
  });

  assert.equal(unreadable.unreadable, true);
  assert.equal(unreadable.total_cents, null);
  assert.ok(unreadable.unreadable_reason && unreadable.unreadable_reason.length > 10);
});

test('Teste 4 — Comprovante duplicado identifica duplicidade por hash e por valor/data/estabelecimento', () => {
  const existingExpenses: Expense[] = [
    {
      id: 'exp-1',
      family_id: 'family-1',
      created_by: 'user-ana',
      paid_by_member_id: ANA.id,
      owner_member_id: null,
      category_id: null,
      description: 'Supermercado Bom Preço',
      amount_cents: 15000,
      purchase_date: '2026-03-18',
      expense_type: 'house',
      is_shared: true,
      split_mode: 'equal',
      notes: null,
      created_at: '2026-03-18T14:00:00Z',
      updated_at: '2026-03-18T14:00:00Z',
    },
  ];

  const existingReceipts: ReceiptRecord[] = [
    {
      id: 'rec-1',
      family_id: 'family-1',
      expense_id: 'exp-1',
      uploaded_by: 'user-ana',
      storage_path: 'family-1/cupom.jpg',
      file_name: 'cupom.jpg',
      mime_type: 'image/jpeg',
      file_size_bytes: 1024,
      file_hash: 'sha256-hash-identico',
      merchant_name: 'Supermercado Bom Preço',
      receipt_date: '2026-03-18',
      subtotal_cents: 16000,
      discount_cents: 1000,
      total_cents: 15000,
      amount_paid_cents: null,
      change_cents: null,
      suggested_category: 'Supermercado',
      ocr_confidence: 0.95,
      created_at: '2026-03-18T14:00:00Z',
    },
  ];

  const dupByHash = detectPotentialDuplicateExpense(
    {
      amount_cents: 15000,
      purchase_date: '2026-03-18',
      description: 'Supermercado Bom Preço',
      file_hash: 'sha256-hash-identico',
    },
    existingExpenses,
    existingReceipts
  );
  assert.equal(dupByHash.length, 1);
  assert.equal(dupByHash[0].reason, 'same_receipt_file');

  const dupByFields = detectPotentialDuplicateExpense(
    {
      amount_cents: 15000,
      purchase_date: '2026-03-18',
      description: 'Supermercado Bom Preço',
      file_hash: 'outro-hash',
    },
    existingExpenses,
    existingReceipts
  );
  assert.equal(dupByFields.length, 1);
  assert.equal(dupByFields[0].reason, 'same_amount_date_merchant');
});

test('Teste 5 — Despesa retroativa de 31/03 cadastrada em 02/04 aparece no relatório de março', () => {
  const retroactiveExpense: Expense = {
    id: 'exp-retro',
    family_id: 'family-1',
    created_by: 'user-ana',
    paid_by_member_id: ANA.id,
    owner_member_id: null,
    category_id: null,
    description: 'Farmácia',
    amount_cents: 8500,
    purchase_date: '2026-03-31',
    expense_type: 'house',
    is_shared: true,
    split_mode: 'equal',
    notes: null,
    created_at: '2026-04-02T10:00:00Z',
    updated_at: '2026-04-02T10:00:00Z',
    expense_splits: calculateEqualSplit(8500, [ANA.id, BRUNO.id]),
  };

  const marchReport = calculateMonthlySummaryAndSettlement(
    [retroactiveExpense],
    [ANA, BRUNO],
    2026,
    3
  );
  const aprilReport = calculateMonthlySummaryAndSettlement(
    [retroactiveExpense],
    [ANA, BRUNO],
    2026,
    4
  );

  assert.equal(marchReport.totalMonthCents, 8500);
  assert.equal(aprilReport.totalMonthCents, 0);
});

test('Teste 6 — Acerto entre duas pessoas (exemplo obrigatório Ana e Bruno -> R$ 60,00)', () => {
  const expenses: Expense[] = [
    {
      id: 'exp-mercado',
      family_id: 'family-1',
      created_by: 'user-ana',
      paid_by_member_id: ANA.id,
      owner_member_id: null,
      category_id: null,
      description: 'Supermercado',
      amount_cents: 20000,
      purchase_date: '2026-03-10',
      expense_type: 'house',
      is_shared: true,
      split_mode: 'equal',
      notes: null,
      created_at: '2026-03-10T10:00:00Z',
      updated_at: '2026-03-10T10:00:00Z',
      expense_splits: calculateEqualSplit(20000, [ANA.id, BRUNO.id]),
    },
    {
      id: 'exp-pessoal-ana',
      family_id: 'family-1',
      created_by: 'user-ana',
      paid_by_member_id: ANA.id,
      owner_member_id: ANA.id,
      category_id: null,
      description: 'Compra pessoal Ana',
      amount_cents: 6000,
      purchase_date: '2026-03-12',
      expense_type: 'personal',
      is_shared: false,
      split_mode: 'none',
      notes: null,
      created_at: '2026-03-12T10:00:00Z',
      updated_at: '2026-03-12T10:00:00Z',
    },
    {
      id: 'exp-internet',
      family_id: 'family-1',
      created_by: 'user-bruno',
      paid_by_member_id: BRUNO.id,
      owner_member_id: null,
      category_id: null,
      description: 'Internet',
      amount_cents: 8000,
      purchase_date: '2026-03-15',
      expense_type: 'house',
      is_shared: true,
      split_mode: 'equal',
      notes: null,
      created_at: '2026-03-15T10:00:00Z',
      updated_at: '2026-03-15T10:00:00Z',
      expense_splits: calculateEqualSplit(8000, [ANA.id, BRUNO.id]),
    },
  ];

  const result = calculateMonthlySummaryAndSettlement(expenses, [ANA, BRUNO], 2026, 3);

  assert.equal(result.totalMonthCents, 34000); // R$ 340,00
  assert.equal(result.totalHouseCents, 28000); // R$ 280,00
  assert.equal(result.totalPersonalCents, 6000); // R$ 60,00

  const anaSummary = result.memberSummaries.find((m) => m.memberId === ANA.id)!;
  const brunoSummary = result.memberSummaries.find((m) => m.memberId === BRUNO.id)!;

  assert.equal(anaSummary.personalExpensesCents, 6000);
  assert.equal(anaSummary.sharedPaidCents, 20000);
  assert.equal(anaSummary.sharedResponsibilityCents, 14000);

  assert.equal(brunoSummary.sharedPaidCents, 8000);
  assert.equal(brunoSummary.sharedResponsibilityCents, 14000);

  assert.ok(result.transfer);
  assert.equal(result.transfer.fromMemberId, BRUNO.id);
  assert.equal(result.transfer.toMemberId, ANA.id);
  assert.equal(result.transfer.amountCents, 6000); // Bruno repassa R$ 60,00 para Ana
});

test('Teste 7 — Segurança: isolamento estrito por família (RLS no SQL + bloqueio cross-family no servidor)', async () => {
  // 1. Verifica que o schema SQL protege todas as tabelas privadas e o Storage com RLS
  const schemaPath = path.resolve(process.cwd(), 'supabase/schema.sql');
  const sql = fs.readFileSync(schemaPath, 'utf-8');

  const protectedTables = [
    'profiles',
    'families',
    'family_members',
    'categories',
    'expenses',
    'expense_splits',
    'receipts',
    'settlements',
  ];

  for (const table of protectedTables) {
    assert.ok(
      sql.includes(`ALTER TABLE public.${table} ENABLE ROW LEVEL SECURITY`),
      `Tabela ${table} deve possuir RLS habilitado.`
    );
  }
  assert.ok(sql.includes('CREATE POLICY receipts_storage_select ON storage.objects'));
  assert.ok(sql.includes('public.is_family_member('));

  // 2. Simula tentativa de um usuário da família-A editar ou excluir despesa da família-B
  const mockSupabaseScoped = {
    from() {
      const chain: any = {
        select: () => chain,
        delete: () => chain,
        eq: () => chain,
        maybeSingle: async () => ({ data: null, error: null }), // Nenhuma linha retornada por pertencer a outra família
      };
      return chain;
    },
  } as any;

  await assert.rejects(
    () =>
      updateExpenseAuthoritative(mockSupabaseScoped, 'family-A', 'expense-from-family-B', {
        description: 'Tentativa indevida',
        amount_cents: 1000,
        purchase_date: '2026-03-10',
        category_id: null,
        expense_type: 'house',
        paid_by_member_id: 'member-ana',
        owner_member_id: null,
        is_shared: false,
        split_mode: 'none',
      }),
    /Despesa não encontrada ou acesso negado/
  );

  await assert.rejects(
    () => deleteExpenseAuthoritative(mockSupabaseScoped, 'family-A', 'expense-from-family-B'),
    /Despesa não encontrada ou acesso negado/
  );
});

test('Teste 8 — Extração de CNPJ e itens da nota fiscal higieniza sem inventar dados', () => {
  const extracted = sanitizeReceiptExtraction({
    merchant_name: 'Mercado Paulista Ltda',
    merchant_cnpj: '12345678000190',
    purchase_date: '2026-11-20',
    subtotal_cents: 4500,
    discount_cents: 500,
    total_cents: 4000,
    items: [
      {
        name: 'Arroz Integral 1kg',
        quantity: 2,
        unit: 'UN',
        unit_price_cents: 1250,
        total_price_cents: 2500,
      },
      {
        name: 'Café Torrado 500g',
        quantity: 1,
        unit: 'UN',
        unit_price_cents: 2000,
        total_price_cents: 2000,
      },
    ],
    confidence: 0.94,
  });

  assert.equal(extracted.merchant_cnpj, '12.345.678/0001-90');
  assert.equal(extracted.items.length, 2);
  assert.equal(extracted.items[0].name, 'Arroz Integral 1kg');
  assert.equal(extracted.items[0].quantity, 2);
  assert.equal(extracted.items[0].unit_price_cents, 1250);
  assert.equal(extracted.items[0].total_price_cents, 2500);
  assert.equal(extracted.suggested_category, 'Supermercado');

  // Quando ilegível ou sem CNPJ/itens, não inventa dados
  const empty = sanitizeReceiptExtraction({
    merchant_cnpj: '123',
    items: [],
    unreadable: true,
  });
  assert.equal(empty.merchant_cnpj, null);
  assert.deepEqual(empty.items, []);
  assert.equal(empty.unreadable, true);
});

