import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export interface AuthenticatedContext {
  userId: string;
  email: string;
  userFullName: string;
  familyId: string | null;
  memberId: string | null;
  isServiceRole: boolean;
  supabaseAdmin: SupabaseClient; // Cliente de banco (service_role quando válida, ou autenticado com JWT + RLS)
  supabaseUser: SupabaseClient;  // Cliente autenticado com o JWT do usuário (papel authenticated + RLS)
}

export function isTrueServiceRoleKey(key: string): boolean {
  const trimmed = key.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('sb_secret_')) return true;
  if (trimmed.startsWith('sb_publishable_')) return false;

  const parts = trimmed.split('.');
  if (parts.length !== 3) return false;

  try {
    const payloadJson = Buffer.from(parts[1], 'base64url').toString('utf-8');
    const payload = JSON.parse(payloadJson) as { role?: string };
    return payload.role === 'service_role';
  } catch {
    return false;
  }
}

export function getSupabaseConfig() {
  const url = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim();
  const serviceRoleKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  const anonKey = (process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY || '').trim();
  const serviceRoleValid = isTrueServiceRoleKey(serviceRoleKey);

  return {
    url,
    serviceRoleKey,
    anonKey,
    serviceRoleValid,
    isServerConfigured: Boolean(url && (serviceRoleKey || anonKey)),
    isClientConfigured: Boolean(url && anonKey),
  };
}

export function createSupabaseAdminClient(): SupabaseClient | null {
  const { url, serviceRoleKey, serviceRoleValid } = getSupabaseConfig();
  if (!url || !serviceRoleValid) return null;

  return createClient(url, serviceRoleKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}

export function createSupabaseUserClient(accessToken: string): SupabaseClient | null {
  const { url, anonKey, serviceRoleKey } = getSupabaseConfig();
  const apiKey = anonKey || serviceRoleKey;
  if (!url || !apiKey) return null;

  return createClient(url, apiKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
    global: {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    },
  });
}

export async function authenticateRequest(
  authHeader: string | undefined
): Promise<{ context: AuthenticatedContext | null; error?: string; status?: number }> {
  const config = getSupabaseConfig();
  if (!config.url || (!config.serviceRoleKey && !config.anonKey)) {
    return {
      context: null,
      error: 'Configuração do servidor Supabase incompleta (SUPABASE_URL e chaves).',
      status: 503,
    };
  }

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return {
      context: null,
      error: 'Sessão ausente. Faça login novamente.',
      status: 401,
    };
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    return {
      context: null,
      error: 'Token de autenticação inválido.',
      status: 401,
    };
  }

  const supabaseUser = createSupabaseUserClient(token);
  if (!supabaseUser) {
    return {
      context: null,
      error: 'Não foi possível inicializar o cliente autenticado do Supabase.',
      status: 503,
    };
  }

  const supabaseServiceClient = createSupabaseAdminClient();
  const authVerifier = supabaseServiceClient ?? supabaseUser;

  const { data: userData, error: userError } = await authVerifier.auth.getUser(token);
  if (userError || !userData?.user) {
    return {
      context: null,
      error: 'Sessão expirada ou inválida. Faça login novamente.',
      status: 401,
    };
  }

  const isServiceRole = Boolean(supabaseServiceClient);
  // Usa o cliente autenticado com o JWT do usuário (authenticated + RLS) ou service_role quando válida.
  // Nunca executa consultas de banco como papel anon.
  const dbClient = supabaseServiceClient ?? supabaseUser;

  const { data: memberRow, error: memberError } = await dbClient
    .from('family_members')
    .select('id, family_id')
    .eq('user_id', userData.user.id)
    .maybeSingle();

  if (memberError) {
    console.error('[auth/family_members]', {
      code: memberError.code,
      message: memberError.message,
      roleMode: isServiceRole ? 'service_role' : 'authenticated',
      serviceRoleKeyPresent: Boolean(config.serviceRoleKey),
      serviceRoleKeyValid: config.serviceRoleValid,
    });
    return {
      context: null,
      error: `Erro ao validar vínculo familiar: ${memberError.message}`,
      status: 500,
    };
  }

  const rawMetaName = userData.user.user_metadata?.full_name;
  const fallbackName =
    typeof rawMetaName === 'string' && rawMetaName.trim().length > 0
      ? rawMetaName.trim()
      : (userData.user.email || '').split('@')[0] || 'Integrante';

  return {
    context: {
      userId: userData.user.id,
      email: userData.user.email || '',
      userFullName: fallbackName,
      familyId: memberRow?.family_id ?? null,
      memberId: memberRow?.id ?? null,
      isServiceRole,
      supabaseAdmin: dbClient,
      supabaseUser,
    },
  };
}
