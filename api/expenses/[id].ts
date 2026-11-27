import { authenticateRequest } from '../../src/server/supabaseServer.js';
import {
  deleteExpenseAuthoritative,
  updateExpenseAuthoritative,
} from '../../src/server/expenseService.js';

export default async function handler(req: any, res: any) {
  const expenseId = Array.isArray(req.query?.id) ? req.query.id[0] : req.query?.id;
  if (!expenseId || typeof expenseId !== 'string') {
    return res.status(400).json({ error: 'ID da despesa inválido.' });
  }

  try {
    const auth = await authenticateRequest(req.headers?.authorization);
    if (!auth.context) {
      return res.status(auth.status || 401).json({ error: auth.error });
    }
    if (!auth.context.familyId) {
      return res.status(403).json({ error: 'Família não configurada.' });
    }

    if (req.method === 'PUT') {
      const expense = await updateExpenseAuthoritative(
        auth.context.supabaseAdmin,
        auth.context.familyId,
        expenseId,
        req.body
      );
      return res.status(200).json({ expense });
    }

    if (req.method === 'DELETE') {
      const result = await deleteExpenseAuthoritative(
        auth.context.supabaseAdmin,
        auth.context.familyId,
        expenseId
      );
      return res.status(200).json(result);
    }

    return res.status(405).json({ error: 'Método não permitido.' });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Erro ao processar despesa.';
    return res.status(400).json({ error: message });
  }
}
