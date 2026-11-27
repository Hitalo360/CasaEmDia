import crypto from 'node:crypto';
import { GoogleGenAI, Type } from '@google/genai';
import {
  DEFAULT_CATEGORY_NAMES,
  detectPotentialDuplicateExpense,
  sanitizeReceiptExtraction,
} from '../lib/finance.js';
import type { DuplicateMatch, Expense, ReceiptOcrExtraction, ReceiptRecord } from '../types/domain.js';
import type { SupabaseClient } from '@supabase/supabase-js';

const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'application/pdf',
]);

const MAX_FILE_BYTES = 10 * 1024 * 1024; // 10 MB

export interface AnalyzeReceiptPayload {
  fileBase64: string;
  mimeType: string;
  fileName: string;
}

export interface AnalyzeReceiptResult {
  fileHash: string;
  extraction: ReceiptOcrExtraction;
  duplicateMatches: DuplicateMatch[];
}

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;

  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export async function analyzeReceiptDocument(
  payload: AnalyzeReceiptPayload,
  supabaseAdmin: SupabaseClient,
  familyId: string
): Promise<AnalyzeReceiptResult> {
  const mimeType = (payload.mimeType || '').toLowerCase() === 'image/jpg'
    ? 'image/jpeg'
    : (payload.mimeType || '').toLowerCase();

  if (!ALLOWED_MIME_TYPES.has(mimeType)) {
    throw new Error('Formato de arquivo não suportado. Envie JPG, PNG, WEBP ou PDF.');
  }

  const cleanBase64 = payload.fileBase64.replace(/^data:[^;]+;base64,/, '').trim();
  if (!cleanBase64) {
    throw new Error('Arquivo vazio ou inválido.');
  }

  const buffer = Buffer.from(cleanBase64, 'base64');
  if (buffer.byteLength === 0 || buffer.byteLength > MAX_FILE_BYTES) {
    throw new Error('O comprovante deve ter entre 1 byte e 10 MB.');
  }

  const fileHash = crypto.createHash('sha256').update(buffer).digest('hex');

  const ai = getGeminiClient();
  let extraction: ReceiptOcrExtraction;

  if (!ai) {
    extraction = sanitizeReceiptExtraction({
      unreadable: true,
      confidence: 0,
      unreadable_reason:
        'A chave GEMINI_API_KEY não está configurada no servidor. Você ainda pode preencher os dados da despesa manualmente abaixo.',
    });
  } else {
    try {
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: {
          parts: [
            {
              inlineData: {
                mimeType,
                data: cleanBase64,
              },
            },
            {
              text:
                'Analise este comprovante fiscal, cupom, nota ou recibo brasileiro e extraia os dados estruturados em JSON. ' +
                'Todos os valores monetários devem ser retornados em CENTAVOS (números inteiros, ex: R$ 150,00 = 15000). ' +
                'Atenção rigorosa: se houver Subtotal, Desconto, Total a Pagar, Valor Recebido em Dinheiro e Troco, ' +
                'o campo total_cents deve ser EXCLUSIVAMENTE o Valor Total líquido da compra (Subtotal menos Desconto), NUNCA o Valor Recebido/Pago em dinheiro, NUNCA o Troco e NUNCA o Subtotal bruto quando houver desconto.',
            },
          ],
        },
        config: {
          systemInstruction:
            'Você é um especialista em OCR financeiro brasileiro (NFC-e, SAT, NF-e, boletos e comprovantes PIX/cartão). ' +
            `Escolha suggested_category estritamente dentre: ${DEFAULT_CATEGORY_NAMES.join(', ')}. ` +
            'Se a imagem estiver ilegível, borrada ou não for um comprovante, marque unreadable=true e explique em unreadable_reason.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              merchant_name: {
                type: Type.STRING,
                description: 'Nome do estabelecimento ou recebedor.',
              },
              purchase_date: {
                type: Type.STRING,
                description: 'Data da compra no formato ISO YYYY-MM-DD, se visível.',
              },
              subtotal_cents: {
                type: Type.INTEGER,
                description: 'Subtotal bruto antes de descontos em centavos, se existir.',
              },
              discount_cents: {
                type: Type.INTEGER,
                description: 'Valor total de descontos em centavos, se existir.',
              },
              total_cents: {
                type: Type.INTEGER,
                description: 'Valor final líquido da compra em centavos (nunca o valor pago em dinheiro ou troco).',
              },
              amount_paid_cents: {
                type: Type.INTEGER,
                description: 'Valor entregue/recebido em dinheiro ou cartão, se indicado separadamente.',
              },
              change_cents: {
                type: Type.INTEGER,
                description: 'Troco devolvido em centavos, se indicado.',
              },
              suggested_category: {
                type: Type.STRING,
                description: `Uma das categorias: ${DEFAULT_CATEGORY_NAMES.join(', ')}.`,
              },
              additional_notes: {
                type: Type.STRING,
                description: 'Resumo curto de itens principais ou forma de pagamento.',
              },
              confidence: {
                type: Type.NUMBER,
                description: 'Confiança da leitura de 0.0 a 1.0.',
              },
              unreadable: {
                type: Type.BOOLEAN,
                description: 'Verdadeiro se não for possível ler o valor total com segurança.',
              },
              unreadable_reason: {
                type: Type.STRING,
                description: 'Motivo caso unreadable seja true.',
              },
            },
          },
        },
      });

      const rawText = (response.text ?? '{}').trim();
      const parsed = JSON.parse(rawText) as Partial<ReceiptOcrExtraction>;
      extraction = sanitizeReceiptExtraction(parsed);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro desconhecido ao processar imagem';
      extraction = sanitizeReceiptExtraction({
        unreadable: true,
        confidence: 0,
        unreadable_reason: `Não foi possível ler automaticamente o comprovante (${msg}). Preencha os dados manualmente para salvar.`,
      });
    }
  }

  // Verifica possíveis duplicidades dentro da mesma família
  const [{ data: existingReceipts }, { data: existingExpenses }] = await Promise.all([
    supabaseAdmin
      .from('receipts')
      .select('id, family_id, expense_id, file_hash, merchant_name, receipt_date, total_cents')
      .eq('family_id', familyId),
    supabaseAdmin
      .from('expenses')
      .select('id, family_id, description, amount_cents, purchase_date')
      .eq('family_id', familyId)
      .order('purchase_date', { ascending: false })
      .limit(200),
  ]);

  const duplicateMatches = detectPotentialDuplicateExpense(
    {
      amount_cents: extraction.total_cents ?? 0,
      purchase_date: extraction.purchase_date ?? '',
      description: extraction.merchant_name ?? '',
      file_hash: fileHash,
    },
    (existingExpenses as Expense[] | null) ?? [],
    (existingReceipts as ReceiptRecord[] | null) ?? []
  );

  return {
    fileHash,
    extraction,
    duplicateMatches,
  };
}
