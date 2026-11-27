import { authenticateRequest } from '../../src/server/supabaseServer.js';
import { createExpenseAuthoritative } from '../../src/server/expenseService.js';

export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Método não permitido.' });
  }

  try {
    const auth = await authenticateRequest(req.headers?.authorization);
    if (!auth.context) {
      return res.status(auth.status || 401).json({ error: auth.error });
    }
    if (!auth.context.familyId) {
      return res.status(403).json({ error: 'Família não configurada.' });
    }

    const expense = await createExpenseAuthoritative(
      auth.context.supabaseAdmin,
      auth.context.familyId,
      auth.context.userId,
      req.body
    );

    return res.status(201).json({ expense });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Erro ao cadastrar despesa.';
    return res.status(400).json({ error: message });
  }
}
