import type { SupabaseClient } from '@supabase/supabase-js';
import {
  calculateCustomSplit,
  calculateEqualSplit,
  validateSplitsSum,
} from '../lib/finance.js';
import type {
  ExpenseSplit,
  ExpenseType,
  ReceiptOcrRawJson,
  SplitMode,
} from '../types/domain.js';

export interface SaveExpenseInput {
  description: string;
  amount_cents: number;
  purchase_date: string;
  category_id: string | null;
  expense_type: ExpenseType;
  paid_by_member_id: string;
  owner_member_id: string | null;
  is_shared: boolean;
  split_mode: SplitMode;
  splits?: { member_id: string; percentage: number }[];
  notes?: string | null;
  receipt?: {
    storage_path: string;
    file_name: string;
    mime_type: string;
    file_size_bytes: number | null;
    file_hash: string;
    merchant_name: string | null;
    receipt_date: string | null;
    subtotal_cents: number | null;
    discount_cents: number | null;
    total_cents: number | null;
    amount_paid_cents: number | null;
    change_cents: number | null;
    suggested_category: string | null;
    ocr_confidence: number | null;
    ocr_raw_json?: ReceiptOcrRawJson | null;
  } | null;
}

export async function validateAndComputeSplits(
  supabaseAdmin: SupabaseClient,
  familyId: string,
  input: SaveExpenseInput
): Promise<{
  cleanInput: SaveExpenseInput;
  computedSplits: ExpenseSplit[];
}> {
  const description = (input.description || '').trim();
  if (!description) {
    throw new Error('A descrição da despesa é obrigatória.');
  }

  if (!Number.isInteger(input.amount_cents) || input.amount_cents <= 0) {
    throw new Error('O valor da despesa deve ser um número inteiro positivo em centavos.');
  }

  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.purchase_date)) {
    throw new Error('Data da compra inválida. Use o formato YYYY-MM-DD.');
  }

  const { data: members, error: membersErr } = await supabaseAdmin
    .from('family_members')
    .select('id, display_name')
    .eq('family_id', familyId)
    .order('joined_at', { ascending: true });

  if (membersErr || !members) {
    throw new Error('Não foi possível validar os integrantes da família.');
  }

  const memberIds = new Set(members.map((m) => m.id));
  if (!memberIds.has(input.paid_by_member_id)) {
    throw new Error('Responsável pelo pagamento inválido para esta família.');
  }

  if (input.expense_type === 'personal') {
    const ownerId = input.owner_member_id;
    if (!ownerId || !memberIds.has(ownerId)) {
      throw new Error('Para despesas pessoais, informe a quem a despesa pertence.');
    }
    return {
      cleanInput: {
        ...input,
        description,
        owner_member_id: ownerId,
        is_shared: false,
        split_mode: 'none',
      },
      computedSplits: [],
    };
  }

  // Despesa da casa
  if (!input.is_shared || input.split_mode === 'none') {
    return {
      cleanInput: {
        ...input,
        description,
        owner_member_id: null,
        is_shared: false,
        split_mode: 'none',
      },
      computedSplits: [],
    };
  }

  if (members.length < 2) {
    throw new Error('Para dividir despesas da casa, a família precisa ter 2 integrantes vinculados.');
  }

  const pairIds: [string, string] = [members[0].id, members[1].id];
  let computedSplits: ExpenseSplit[] = [];

  if (input.split_mode === 'equal') {
    computedSplits = calculateEqualSplit(input.amount_cents, pairIds);
  } else if (input.split_mode === 'custom') {
    const rawSplits = input.splits ?? [];
    if (rawSplits.length !== 2) {
      throw new Error('A divisão personalizada exige percentuais para os 2 integrantes.');
    }
    for (const s of rawSplits) {
      if (!memberIds.has(s.member_id)) {
        throw new Error('Integrante inválido na divisão personalizada.');
      }
    }
    computedSplits = calculateCustomSplit(
      input.amount_cents,
      rawSplits.map((s) => ({ memberId: s.member_id, percentage: Number(s.percentage) }))
    );
  } else {
    throw new Error('Modo de divisão inválido.');
  }

  if (!validateSplitsSum(input.amount_cents, computedSplits)) {
    throw new Error('Inconsistência matemática: a soma das parcelas difere do valor total.');
  }

  return {
    cleanInput: {
      ...input,
      description,
      owner_member_id: null,
      is_shared: true,
    },
    computedSplits,
  };
}

export async function createExpenseAuthoritative(
  supabaseAdmin: SupabaseClient,
  familyId: string,
  userId: string,
  input: SaveExpenseInput
) {
  const { cleanInput, computedSplits } = await validateAndComputeSplits(
    supabaseAdmin,
    familyId,
    input
  );

  const { data: expense, error: insertErr } = await supabaseAdmin
    .from('expenses')
    .insert({
      family_id: familyId,
      created_by: userId,
      paid_by_member_id: cleanInput.paid_by_member_id,
      owner_member_id: cleanInput.owner_member_id,
      category_id: cleanInput.category_id,
      description: cleanInput.description,
      amount_cents: cleanInput.amount_cents,
      purchase_date: cleanInput.purchase_date,
      expense_type: cleanInput.expense_type,
      is_shared: cleanInput.is_shared,
      split_mode: cleanInput.split_mode,
      notes: cleanInput.notes?.trim() || null,
    })
    .select('*')
    .single();

  if (insertErr || !expense) {
    throw new Error(insertErr?.message || 'Falha ao salvar despesa.');
  }

  if (computedSplits.length > 0) {
    const { error: splitsErr } = await supabaseAdmin.from('expense_splits').insert(
      computedSplits.map((split) => ({
        expense_id: expense.id,
        family_id: familyId,
        member_id: split.member_id,
        percentage: split.percentage,
        amount_cents: split.amount_cents,
      }))
    );

    if (splitsErr) {
      await supabaseAdmin.from('expenses').delete().eq('id', expense.id);
      throw new Error('Falha ao salvar divisão da despesa.');
    }
  }

  if (cleanInput.receipt) {
    if (!cleanInput.receipt.storage_path.startsWith(`${familyId}/`)) {
      throw new Error('Caminho do comprovante inválido para esta família.');
    }

    const { error: receiptErr } = await supabaseAdmin.from('receipts').insert({
      family_id: familyId,
      expense_id: expense.id,
      uploaded_by: userId,
      storage_path: cleanInput.receipt.storage_path,
      file_name: cleanInput.receipt.file_name,
      mime_type: cleanInput.receipt.mime_type,
      file_size_bytes: cleanInput.receipt.file_size_bytes,
      file_hash: cleanInput.receipt.file_hash,
      merchant_name: cleanInput.receipt.merchant_name,
      receipt_date: cleanInput.receipt.receipt_date,
      subtotal_cents: cleanInput.receipt.subtotal_cents,
      discount_cents: cleanInput.receipt.discount_cents,
      total_cents: cleanInput.receipt.total_cents,
      amount_paid_cents: cleanInput.receipt.amount_paid_cents,
      change_cents: cleanInput.receipt.change_cents,
      suggested_category: cleanInput.receipt.suggested_category,
      ocr_confidence: cleanInput.receipt.ocr_confidence,
      ocr_raw_json: cleanInput.receipt.ocr_raw_json ?? null,
    });

    if (receiptErr) {
      throw new Error('Despesa criada, mas falhou o vínculo do comprovante.');
    }
  }

  return expense;
}

export async function updateExpenseAuthoritative(
  supabaseAdmin: SupabaseClient,
  familyId: string,
  expenseId: string,
  input: SaveExpenseInput
) {
  // Garante isolamento: a despesa precisa pertencer à família do usuário autenticado
  const { data: existing, error: fetchErr } = await supabaseAdmin
    .from('expenses')
    .select('id, family_id')
    .eq('id', expenseId)
    .eq('family_id', familyId)
    .maybeSingle();

  if (fetchErr || !existing) {
    throw new Error('Despesa não encontrada ou acesso negado.');
  }

  const { cleanInput, computedSplits } = await validateAndComputeSplits(
    supabaseAdmin,
    familyId,
    input
  );

  const { data: updated, error: updateErr } = await supabaseAdmin
    .from('expenses')
    .update({
      paid_by_member_id: cleanInput.paid_by_member_id,
      owner_member_id: cleanInput.owner_member_id,
      category_id: cleanInput.category_id,
      description: cleanInput.description,
      amount_cents: cleanInput.amount_cents,
      purchase_date: cleanInput.purchase_date,
      expense_type: cleanInput.expense_type,
      is_shared: cleanInput.is_shared,
      split_mode: cleanInput.split_mode,
      notes: cleanInput.notes?.trim() || null,
    })
    .eq('id', expenseId)
    .eq('family_id', familyId)
    .select('*')
    .single();

  if (updateErr || !updated) {
    throw new Error(updateErr?.message || 'Falha ao atualizar despesa.');
  }

  await supabaseAdmin
    .from('expense_splits')
    .delete()
    .eq('expense_id', expenseId)
    .eq('family_id', familyId);

  if (computedSplits.length > 0) {
    const { error: splitsErr } = await supabaseAdmin.from('expense_splits').insert(
      computedSplits.map((split) => ({
        expense_id: expenseId,
        family_id: familyId,
        member_id: split.member_id,
        percentage: split.percentage,
        amount_cents: split.amount_cents,
      }))
    );

    if (splitsErr) {
      throw new Error('Falha ao atualizar parcelas da divisão.');
    }
  }

  return updated;
}

export async function deleteExpenseAuthoritative(
  supabaseAdmin: SupabaseClient,
  familyId: string,
  expenseId: string
) {
  const { data: receipts } = await supabaseAdmin
    .from('receipts')
    .select('storage_path')
    .eq('expense_id', expenseId)
    .eq('family_id', familyId);

  const { data: deleted, error: deleteErr } = await supabaseAdmin
    .from('expenses')
    .delete()
    .eq('id', expenseId)
    .eq('family_id', familyId)
    .select('id')
    .maybeSingle();

  if (deleteErr || !deleted) {
    throw new Error('Despesa não encontrada ou acesso negado.');
  }

  if (receipts && receipts.length > 0) {
    const paths = receipts
      .map((r) => r.storage_path)
      .filter((p): p is string => typeof p === 'string' && p.startsWith(`${familyId}/`));
    if (paths.length > 0) {
      await supabaseAdmin.storage.from('receipts').remove(paths);
    }
  }

  return { deletedId: deleted.id };
}
