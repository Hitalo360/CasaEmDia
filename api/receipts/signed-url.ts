import { authenticateRequest } from '../../src/server/supabaseServer.js';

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
      return res.status(403).json({ error: 'Família não encontrada.' });
    }

    const { storagePath } = req.body ?? {};
    if (typeof storagePath !== 'string' || !storagePath.startsWith(`${auth.context.familyId}/`)) {
      return res.status(403).json({ error: 'Acesso negado a este comprovante.' });
    }

    const { data, error } = await auth.context.supabaseAdmin.storage
      .from('receipts')
      .createSignedUrl(storagePath, 300);

    if (error || !data?.signedUrl) {
      return res.status(404).json({ error: 'Não foi possível gerar link do comprovante.' });
    }

    return res.status(200).json({ signedUrl: data.signedUrl });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Erro interno.';
    return res.status(500).json({ error: message });
  }
}
