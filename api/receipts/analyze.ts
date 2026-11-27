import { authenticateRequest } from '../../src/server/supabaseServer.js';
import { analyzeReceiptDocument } from '../../src/server/receiptAnalyzer.js';

export const config = {
  api: {
    bodyParser: {
      sizeLimit: '15mb',
    },
  },
};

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
      return res.status(403).json({ error: 'Vincule-se a uma família antes de enviar comprovantes.' });
    }

    const { fileBase64, mimeType, fileName } = req.body ?? {};
    if (typeof fileBase64 !== 'string' || typeof mimeType !== 'string') {
      return res.status(400).json({ error: 'Dados do comprovante inválidos.' });
    }

    const result = await analyzeReceiptDocument(
      {
        fileBase64,
        mimeType,
        fileName: typeof fileName === 'string' ? fileName : 'comprovante',
      },
      auth.context.supabaseAdmin,
      auth.context.familyId
    );

    return res.status(200).json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Erro ao processar comprovante.';
    return res.status(400).json({ error: message });
  }
}
