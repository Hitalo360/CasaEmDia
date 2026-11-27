import { authenticateRequest } from '../../src/server/supabaseServer.js';
import {
  FamilyServiceError,
  joinFamilyAuthoritative,
} from '../../src/server/familyService.js';

export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Método não permitido.' });
  }

  try {
    const auth = await authenticateRequest(req.headers?.authorization);
    if (!auth.context) {
      return res.status(auth.status || 401).json({ error: auth.error });
    }

    const { inviteCode, displayName } = req.body ?? {};
    const result = await joinFamilyAuthoritative(auth.context.supabaseAdmin, {
      userId: auth.context.userId,
      email: auth.context.email,
      fullName: auth.context.userFullName,
      inviteCode: typeof inviteCode === 'string' ? inviteCode : '',
      displayName:
        typeof displayName === 'string' && displayName.trim()
          ? displayName
          : auth.context.userFullName,
      isServiceRole: auth.context.isServiceRole,
    });

    return res.status(200).json(result);
  } catch (error) {
    if (error instanceof FamilyServiceError) {
      return res.status(error.statusCode).json({ error: error.message });
    }
    const message =
      error instanceof Error ? error.message : 'Erro interno ao entrar na família.';
    console.error('[api/families/join] unexpected error:', message);
    return res.status(500).json({ error: message });
  }
}
