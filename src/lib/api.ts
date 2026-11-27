import { supabase } from './supabaseClient';
import {
  calculateCustomSplit,
  calculateEqualSplit,
  validateSplitsSum,
} from './finance';
import type {
  DuplicateMatch,
  Expense,
  ExpenseSplit,
  FamilyMember,
  ReceiptOcrExtraction,
} from '../types/domain';
import type { SaveExpenseInput } from '../server/expenseService';

import { extractErrorMessage } from './utils';

async function getAccessToken(): Promise<string> {
  if (!supabase) {
    throw new Error('Supabase não configurado.');
  }
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) {
    throw new Error('Sessão expirada. Faça login novamente.');
  }
  return token;
}

export async function createFamilyViaApiOrRpc(params: {
  familyName: string;
  displayName: string;
}): Promise<{ familyName: string }> {
  if (!supabase) throw new Error('Supabase não configurado.');
  const token = await getAccessToken();

  const res = await fetch('/api/families', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(params),
  });

  if (res.ok) {
    const data = await res.json();
    return { familyName: data?.family?.name || params.familyName };
  }

  // Fallback para RPC segura caso SUPABASE_SERVICE_ROLE_KEY não esteja no servidor
  if (res.status === 503) {
    const { error: rpcError } = await supabase.rpc('create_family_with_member', {
      p_family_name: params.familyName.trim(),
      p_display_name: params.displayName.trim(),
    });
    if (rpcError) {
      throw new Error(extractErrorMessage(rpcError, 'Erro ao criar família no Supabase.'));
    }
    return { familyName: params.familyName.trim() };
  }

  const errBody = await res.json().catch(() => ({}));
  throw new Error(
    extractErrorMessage(errBody, 'Não foi possível criar a família. Tente novamente.')
  );
}

export async function joinFamilyViaApiOrRpc(params: {
  inviteCode: string;
  displayName: string;
}): Promise<{ familyName: string }> {
  if (!supabase) throw new Error('Supabase não configurado.');
  const token = await getAccessToken();

  const res = await fetch('/api/families/join', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(params),
  });

  if (res.ok) {
    const data = await res.json();
    return { familyName: data?.family?.name || '' };
  }

  if (res.status === 503) {
    const { error: rpcError } = await supabase.rpc('join_family_by_code', {
      p_invite_code: params.inviteCode.trim().toUpperCase(),
      p_display_name: params.displayName.trim(),
    });
    if (rpcError) {
      throw new Error(extractErrorMessage(rpcError, 'Erro ao entrar na família.'));
    }
    return { familyName: '' };
  }

  const errBody = await res.json().catch(() => ({}));
  throw new Error(
    extractErrorMessage(errBody, 'Código inválido ou família já completa.')
  );
}

export async function analyzeReceiptOnServer(params: {
  fileBase64: string;
  mimeType: string;
  fileName: string;
}): Promise<{
  fileHash: string;
  extraction: ReceiptOcrExtraction;
  duplicateMatches: DuplicateMatch[];
}> {
  const token = await getAccessToken();
  const res = await fetch('/api/receipts/analyze', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(params),
  });

  const payload = await res.json();
  if (!res.ok) {
    throw new Error(payload?.error || 'Falha ao analisar comprovante no servidor.');
  }
  return payload;
}

export async function getSignedReceiptUrl(storagePath: string): Promise<string> {
  if (!supabase) throw new Error('Supabase não configurado.');
  const token = await getAccessToken();

  try {
    const res = await fetch('/api/receipts/signed-url', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ storagePath }),
    });
    if (res.ok) {
      const data = await res.json();
      if (data?.signedUrl) return data.signedUrl;
    }
  } catch {
    // Fallback para SDK autenticado via RLS do Storage
  }

  const { data, error } = await supabase.storage
    .from('receipts')
    .createSignedUrl(storagePath, 300);

  if (error || !data?.signedUrl) {
    throw new Error('Não foi possível abrir o comprovante.');
  }

  return data.signedUrl;
}

export async function uploadReceiptToPrivateStorage(
  familyId: string,
  file: File
): Promise<{ storagePath: string }> {
  if (!supabase) throw new Error('Supabase não configurado.');
  const ext = file.name.split('.').pop()?.toLowerCase() || 'bin';
  const safeExt = ext.replace(/[^a-z0-9]/g, '') || 'bin';
  const uniqueName = `${Date.now()}-${crypto.randomUUID()}.${safeExt}`;
  const storagePath = `${familyId}/${uniqueName}`;

  const { error } = await supabase.storage.from('receipts').upload(storagePath, file, {
    contentType: file.type,
    upsert: false,
  });

  if (error) {
    throw new Error(`Erro ao enviar arquivo para o Storage: ${error.message}`);
  }

  return { storagePath };
}

function computeClientSplits(
  input: SaveExpenseInput,
  members: FamilyMember[]
): ExpenseSplit[] {
  if (input.expense_type === 'personal' || !input.is_shared || input.split_mode === 'none') {
    return [];
  }
  if (members.length < 2) {
    throw new Error('São necessários 2 integrantes na família para dividir uma despesa.');
  }
  const pair: [string, string] = [members[0].id, members[1].id];
  const splits =
    input.split_mode === 'equal'
      ? calculateEqualSplit(input.amount_cents, pair)
      : calculateCustomSplit(
          input.amount_cents,
          (input.splits ?? []).map((s) => ({
            memberId: s.member_id,
            percentage: s.percentage,
          }))
        );

  if (!validateSplitsSum(input.amount_cents, splits)) {
    throw new Error('Soma das parcelas não corresponde ao valor da despesa.');
  }
  return splits;
}

export async function saveExpenseViaApiOrRls(params: {
  expenseId?: string;
  familyId: string;
  userId: string;
  members: FamilyMember[];
  input: SaveExpenseInput;
}): Promise<Expense> {
  const token = await getAccessToken();
  const endpoint = params.expenseId ? `/api/expenses/${params.expenseId}` : '/api/expenses';
  const method = params.expenseId ? 'PUT' : 'POST';

  // Tenta primeiro a rota server-side autoritativa
  const response = await fetch(endpoint, {
    method,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(params.input),
  });

  if (response.ok) {
    const data = await response.json();
    return data.expense as Expense;
  }

  // Se o servidor ainda não estiver com SUPABASE_SERVICE_ROLE_KEY, usa o cliente Supabase protegido por RLS
  if (response.status === 503 && supabase) {
    const computedSplits = computeClientSplits(params.input, params.members);
    const payload = {
      family_id: params.familyId,
      created_by: params.userId,
      paid_by_member_id: params.input.paid_by_member_id,
      owner_member_id:
        params.input.expense_type === 'personal' ? params.input.owner_member_id : null,
      category_id: params.input.category_id,
      description: params.input.description.trim(),
      amount_cents: params.input.amount_cents,
      purchase_date: params.input.purchase_date,
      expense_type: params.input.expense_type,
      is_shared: params.input.expense_type === 'house' ? params.input.is_shared : false,
      split_mode:
        params.input.expense_type === 'house' && params.input.is_shared
          ? params.input.split_mode
          : 'none',
      notes: params.input.notes?.trim() || null,
    };

    if (params.expenseId) {
      const { data: updated, error: updErr } = await supabase
        .from('expenses')
        .update(payload)
        .eq('id', params.expenseId)
        .eq('family_id', params.familyId)
        .select('*')
        .single();
      if (updErr || !updated) throw new Error(updErr?.message || 'Erro ao atualizar despesa.');

      await supabase
        .from('expense_splits')
        .delete()
        .eq('expense_id', params.expenseId)
        .eq('family_id', params.familyId);

      if (computedSplits.length > 0) {
        const { error: spErr } = await supabase.from('expense_splits').insert(
          computedSplits.map((s) => ({
            expense_id: params.expenseId,
            family_id: params.familyId,
            member_id: s.member_id,
            percentage: s.percentage,
            amount_cents: s.amount_cents,
          }))
        );
        if (spErr) throw new Error(spErr.message);
      }

      return updated as Expense;
    }

    const { data: created, error: insErr } = await supabase
      .from('expenses')
      .insert(payload)
      .select('*')
      .single();
    if (insErr || !created) throw new Error(insErr?.message || 'Erro ao salvar despesa.');

    if (computedSplits.length > 0) {
      const { error: spErr } = await supabase.from('expense_splits').insert(
        computedSplits.map((s) => ({
          expense_id: created.id,
          family_id: params.familyId,
          member_id: s.member_id,
          percentage: s.percentage,
          amount_cents: s.amount_cents,
        }))
      );
      if (spErr) throw new Error(spErr.message);
    }

    if (params.input.receipt) {
      const { error: recErr } = await supabase.from('receipts').insert({
        family_id: params.familyId,
        expense_id: created.id,
        uploaded_by: params.userId,
        ...params.input.receipt,
      });
      if (recErr) throw new Error(recErr.message);
    }

    return created as Expense;
  }

  const errBody = await response.json().catch(() => ({}));
  throw new Error(errBody?.error || 'Erro ao salvar despesa.');
}

export async function deleteExpenseViaApiOrRls(params: {
  expenseId: string;
  familyId: string;
}): Promise<void> {
  const token = await getAccessToken();
  const response = await fetch(`/api/expenses/${params.expenseId}`, {
    method: 'DELETE',
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });

  if (response.ok) return;

  if (response.status === 503 && supabase) {
    const { data: recs } = await supabase
      .from('receipts')
      .select('storage_path')
      .eq('expense_id', params.expenseId)
      .eq('family_id', params.familyId);

    const { error } = await supabase
      .from('expenses')
      .delete()
      .eq('id', params.expenseId)
      .eq('family_id', params.familyId);

    if (error) throw new Error(error.message);

    if (recs && recs.length > 0) {
      await supabase.storage
        .from('receipts')
        .remove(recs.map((r) => r.storage_path));
    }
    return;
  }

  const errBody = await response.json().catch(() => ({}));
  throw new Error(errBody?.error || 'Erro ao excluir despesa.');
}
