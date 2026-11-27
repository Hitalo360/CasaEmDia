import crypto from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';

export interface CreateFamilyInput {
  userId: string;
  email: string;
  fullName: string;
  familyName: string;
  displayName: string;
  isServiceRole?: boolean;
}

export interface JoinFamilyInput {
  userId: string;
  email: string;
  fullName: string;
  inviteCode: string;
  displayName: string;
  isServiceRole?: boolean;
}

export class FamilyServiceError extends Error {
  statusCode: number;

  constructor(message: string, statusCode = 400) {
    super(message);
    this.name = 'FamilyServiceError';
    this.statusCode = statusCode;
  }
}

async function ensureProfileExists(
  dbClient: SupabaseClient,
  params: { userId: string; email: string; fullName: string }
) {
  const { error } = await dbClient.from('profiles').upsert(
    {
      id: params.userId,
      full_name: params.fullName.trim() || 'Integrante',
      email: params.email.trim(),
    },
    { onConflict: 'id', ignoreDuplicates: true }
  );

  if (error) {
    console.error('[families/ensureProfileExists]', {
      code: error.code,
      message: error.message,
      hint: error.hint,
    });
    throw new FamilyServiceError(
      `Não foi possível preparar o perfil do usuário (${error.message}).`,
      500
    );
  }
}

export async function createFamilyAuthoritative(
  dbClient: SupabaseClient,
  input: CreateFamilyInput
) {
  const cleanFamilyName = (input.familyName || '').trim();
  const cleanDisplayName = (input.displayName || '').trim();

  if (cleanFamilyName.length < 2) {
    throw new FamilyServiceError('Informe um nome com pelo menos 2 caracteres para a família.', 400);
  }
  if (cleanDisplayName.length < 1) {
    throw new FamilyServiceError('Informe como você deseja aparecer nos lançamentos.', 400);
  }

  // Quando operando com o JWT do usuário (authenticated + RLS), prioriza a RPC transacional SECURITY DEFINER
  if (input.isServiceRole === false && typeof (dbClient as any).rpc === 'function') {
    const { data: rpcRows, error: rpcErr } = await dbClient.rpc('create_family_with_member', {
      p_family_name: cleanFamilyName,
      p_display_name: cleanDisplayName,
    });

    if (!rpcErr) {
      const createdRow = Array.isArray(rpcRows) ? rpcRows[0] : rpcRows;
      if (createdRow?.family_id) {
        const [{ data: fam }, { data: mem }] = await Promise.all([
          dbClient.from('families').select('*').eq('id', createdRow.family_id).single(),
          dbClient.from('family_members').select('*').eq('id', createdRow.member_id).single(),
        ]);
        if (fam && mem) {
          return { family: fam, member: mem };
        }
      }
    } else if (rpcErr.code !== 'PGRST202' && rpcErr.code !== '42883') {
      // Erros de negócio da RPC (ex: já vinculado a família) devem ser retornados diretamente
      console.error('[families/rpcCreate]', { code: rpcErr.code, message: rpcErr.message });
      const status = rpcErr.message?.includes('já está vinculado') ? 409 : 400;
      throw new FamilyServiceError(rpcErr.message || 'Erro ao criar família.', status);
    }
  }

  // 1. Garante perfil existente em public.profiles para evitar violação de FK
  await ensureProfileExists(dbClient, {
    userId: input.userId,
    email: input.email,
    fullName: input.fullName || cleanDisplayName,
  });

  // 2. Evita duplicidade caso usuário já esteja vinculado a uma família
  const { data: existingMembership, error: checkErr } = await dbClient
    .from('family_members')
    .select('id, family_id')
    .eq('user_id', input.userId)
    .maybeSingle();

  if (checkErr) {
    console.error('[families/checkMembership]', {
      code: checkErr.code,
      message: checkErr.message,
    });
    throw new FamilyServiceError(
      `Erro ao verificar vínculo existente (${checkErr.message}).`,
      500
    );
  }

  if (existingMembership) {
    throw new FamilyServiceError('Você já está vinculado a uma família.', 409);
  }

  // 3. Gera código de convite único e cria família
  const inviteCode = crypto.randomBytes(4).toString('hex').toUpperCase();

  const { data: createdFamily, error: familyErr } = await dbClient
    .from('families')
    .insert({
      name: cleanFamilyName,
      invite_code: inviteCode,
      created_by: input.userId,
    })
    .select('*')
    .single();

  if (familyErr || !createdFamily) {
    console.error('[families/insertFamily]', {
      code: familyErr?.code,
      message: familyErr?.message,
      details: familyErr?.details,
      hint: familyErr?.hint,
    });
    throw new FamilyServiceError(
      `Não foi possível criar a família no banco de dados (${familyErr?.message || 'erro desconhecido'}).`,
      500
    );
  }

  // 4. Cria o vínculo em family_members; em caso de falha, desfaz a família criada (rollback)
  const { data: createdMember, error: memberErr } = await dbClient
    .from('family_members')
    .insert({
      family_id: createdFamily.id,
      user_id: input.userId,
      display_name: cleanDisplayName,
      role: 'admin',
    })
    .select('*')
    .single();

  if (memberErr || !createdMember) {
    console.error('[families/insertMember_rollback]', {
      code: memberErr?.code,
      message: memberErr?.message,
      details: memberErr?.details,
    });

    await dbClient.from('families').delete().eq('id', createdFamily.id);

    throw new FamilyServiceError(
      `Não foi possível vincular seu usuário à família (${memberErr?.message || 'erro desconhecido'}). Nenhuma alteração parcial foi mantida.`,
      500
    );
  }

  return {
    family: createdFamily,
    member: createdMember,
  };
}

export async function joinFamilyAuthoritative(
  dbClient: SupabaseClient,
  input: JoinFamilyInput
) {
  const cleanCode = (input.inviteCode || '').trim().toUpperCase();
  const cleanDisplayName = (input.displayName || '').trim();

  if (cleanCode.length < 4) {
    throw new FamilyServiceError('Informe um código de convite válido.', 400);
  }
  if (cleanDisplayName.length < 1) {
    throw new FamilyServiceError('Informe seu nome de exibição na família.', 400);
  }

  if (input.isServiceRole === false && typeof (dbClient as any).rpc === 'function') {
    const { data: rpcRows, error: rpcErr } = await dbClient.rpc('join_family_by_code', {
      p_invite_code: cleanCode,
      p_display_name: cleanDisplayName,
    });

    if (!rpcErr) {
      const row = Array.isArray(rpcRows) ? rpcRows[0] : rpcRows;
      if (row?.family_id) {
        const [{ data: fam }, { data: mem }] = await Promise.all([
          dbClient.from('families').select('*').eq('id', row.family_id).single(),
          dbClient.from('family_members').select('*').eq('id', row.member_id).single(),
        ]);
        if (fam && mem) {
          return { family: fam, member: mem };
        }
      }
    } else if (rpcErr.code !== 'PGRST202' && rpcErr.code !== '42883') {
      console.error('[families/rpcJoin]', { code: rpcErr.code, message: rpcErr.message });
      const status = rpcErr.message?.includes('inválido') ? 404 : 409;
      throw new FamilyServiceError(rpcErr.message || 'Erro ao entrar na família.', status);
    }
  }

  await ensureProfileExists(dbClient, {
    userId: input.userId,
    email: input.email,
    fullName: input.fullName || cleanDisplayName,
  });

  const { data: existingMembership, error: checkErr } = await dbClient
    .from('family_members')
    .select('id, family_id')
    .eq('user_id', input.userId)
    .maybeSingle();

  if (checkErr) {
    console.error('[families/joinCheckMembership]', {
      code: checkErr.code,
      message: checkErr.message,
    });
    throw new FamilyServiceError(
      `Erro ao verificar vínculo atual (${checkErr.message}).`,
      500
    );
  }

  if (existingMembership) {
    throw new FamilyServiceError('Você já está vinculado a uma família.', 409);
  }

  const { data: targetFamily, error: famErr } = await dbClient
    .from('families')
    .select('*')
    .ilike('invite_code', cleanCode)
    .maybeSingle();

  if (famErr) {
    console.error('[families/findInvite]', {
      code: famErr.code,
      message: famErr.message,
    });
    throw new FamilyServiceError(
      `Erro ao consultar código de convite (${famErr.message}).`,
      500
    );
  }

  if (!targetFamily) {
    throw new FamilyServiceError('Código de convite inválido ou não encontrado.', 404);
  }

  const { count, error: countErr } = await dbClient
    .from('family_members')
    .select('id', { count: 'exact', head: true })
    .eq('family_id', targetFamily.id);

  if (countErr) {
    throw new FamilyServiceError('Erro ao verificar vagas na família.', 500);
  }

  if ((count ?? 0) >= 2) {
    throw new FamilyServiceError('Esta família já possui 2 integrantes cadastrados.', 409);
  }

  const { data: createdMember, error: memberErr } = await dbClient
    .from('family_members')
    .insert({
      family_id: targetFamily.id,
      user_id: input.userId,
      display_name: cleanDisplayName,
      role: 'member',
    })
    .select('*')
    .single();

  if (memberErr || !createdMember) {
    console.error('[families/joinInsertMember]', {
      code: memberErr?.code,
      message: memberErr?.message,
    });
    throw new FamilyServiceError(
      memberErr?.message || 'Não foi possível entrar na família.',
      400
    );
  }

  return {
    family: targetFamily,
    member: createdMember,
  };
}
