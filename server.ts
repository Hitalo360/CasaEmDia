import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createServer as createViteServer } from 'vite';
import { authenticateRequest, getSupabaseConfig } from './src/server/supabaseServer.js';
import { analyzeReceiptDocument } from './src/server/receiptAnalyzer.js';
import {
  createExpenseAuthoritative,
  deleteExpenseAuthoritative,
  updateExpenseAuthoritative,
} from './src/server/expenseService.js';
import {
  createFamilyAuthoritative,
  FamilyServiceError,
  joinFamilyAuthoritative,
} from './src/server/familyService.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const app = express();
  const port = Number(process.env.PORT) || 3000;

  app.use(express.json({ limit: '15mb' }));

  // Health & Config Check (never exposes secrets)
  app.get('/api/health', (_req, res) => {
    const supa = getSupabaseConfig();
    res.json({
      ok: true,
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
      supabaseClientConfigured: supa.isClientConfigured,
      supabaseServerConfigured: supa.isServerConfigured,
      supabaseServiceRoleValid: supa.serviceRoleValid,
    });
  });

  // Criação transacional de família + vínculo do usuário autenticado
  app.post('/api/families', async (req, res) => {
    try {
      const auth = await authenticateRequest(req.headers.authorization);
      if (!auth.context) {
        return res.status(auth.status || 401).json({ error: auth.error });
      }

      const { familyName, displayName } = req.body ?? {};
      const result = await createFamilyAuthoritative(auth.context.supabaseAdmin, {
        userId: auth.context.userId,
        email: auth.context.email,
        fullName: auth.context.userFullName,
        familyName: typeof familyName === 'string' ? familyName : '',
        displayName:
          typeof displayName === 'string' && displayName.trim()
            ? displayName
            : auth.context.userFullName,
        isServiceRole: auth.context.isServiceRole,
      });

      return res.status(201).json(result);
    } catch (error) {
      if (error instanceof FamilyServiceError) {
        return res.status(error.statusCode).json({ error: error.message });
      }
      const message =
        error instanceof Error ? error.message : 'Erro interno ao criar família.';
      console.error('[api/families] unexpected error:', message);
      return res.status(500).json({ error: message });
    }
  });

  // Entrada em família existente via código de convite
  app.post('/api/families/join', async (req, res) => {
    try {
      const auth = await authenticateRequest(req.headers.authorization);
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
  });

  // OCR + IA de Comprovantes (Server-Side)
  app.post('/api/receipts/analyze', async (req, res) => {
    try {
      const auth = await authenticateRequest(req.headers.authorization);
      if (!auth.context) {
        return res.status(auth.status || 401).json({ error: auth.error });
      }
      if (!auth.context.familyId) {
        return res.status(403).json({
          error: 'Vincule-se a uma família antes de enviar comprovantes.',
        });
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

      return res.json(result);
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Erro ao processar comprovante.';
      return res.status(400).json({ error: message });
    }
  });

  // URL assinada privada para visualização de comprovante
  app.post('/api/receipts/signed-url', async (req, res) => {
    try {
      const auth = await authenticateRequest(req.headers.authorization);
      if (!auth.context) {
        return res.status(auth.status || 401).json({ error: auth.error });
      }
      if (!auth.context.familyId) {
        return res.status(403).json({ error: 'Família não encontrada.' });
      }

      const { storagePath } = req.body ?? {};
      if (
        typeof storagePath !== 'string' ||
        !storagePath.startsWith(`${auth.context.familyId}/`)
      ) {
        return res.status(403).json({ error: 'Acesso negado a este comprovante.' });
      }

      const { data, error } = await auth.context.supabaseAdmin.storage
        .from('receipts')
        .createSignedUrl(storagePath, 300);

      if (error || !data?.signedUrl) {
        return res.status(404).json({ error: 'Não foi possível gerar link do comprovante.' });
      }

      return res.json({ signedUrl: data.signedUrl });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Erro interno.';
      return res.status(500).json({ error: message });
    }
  });

  // CRUD autoritativo de despesas (validação server-side de centavos e isolamento familiar)
  app.post('/api/expenses', async (req, res) => {
    try {
      const auth = await authenticateRequest(req.headers.authorization);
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
  });

  app.put('/api/expenses/:id', async (req, res) => {
    try {
      const auth = await authenticateRequest(req.headers.authorization);
      if (!auth.context) {
        return res.status(auth.status || 401).json({ error: auth.error });
      }
      if (!auth.context.familyId) {
        return res.status(403).json({ error: 'Família não configurada.' });
      }

      const expense = await updateExpenseAuthoritative(
        auth.context.supabaseAdmin,
        auth.context.familyId,
        req.params.id,
        req.body
      );

      return res.json({ expense });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Erro ao atualizar despesa.';
      return res.status(400).json({ error: message });
    }
  });

  app.delete('/api/expenses/:id', async (req, res) => {
    try {
      const auth = await authenticateRequest(req.headers.authorization);
      if (!auth.context) {
        return res.status(auth.status || 401).json({ error: auth.error });
      }
      if (!auth.context.familyId) {
        return res.status(403).json({ error: 'Família não configurada.' });
      }

      const result = await deleteExpenseAuthoritative(
        auth.context.supabaseAdmin,
        auth.context.familyId,
        req.params.id
      );

      return res.json(result);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Erro ao excluir despesa.';
      return res.status(400).json({ error: message });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build não encontrado.');
      }
    });
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`CasaEmDia rodando na porta ${port}`);
  });
}

startServer();
