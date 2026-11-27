import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  FileText,
  Plus,
  RefreshCw,
  Trash2,
  Upload,
} from 'lucide-react';
import { analyzeReceiptOnServer, uploadReceiptToPrivateStorage } from '../lib/api';
import { formatCentsToBRL, formatDateBR, parseBRLToCents } from '../lib/finance';
import type {
  Category,
  DuplicateMatch,
  Expense,
  FamilyMember,
  ReceiptLineItem,
  ReceiptOcrExtraction,
  ReceiptRecord,
} from '../types/domain';
import type { SaveExpenseInput } from '../server/expenseService';
import { CameraCaptureModal } from './CameraCaptureModal';
import { ExpenseForm } from './ExpenseForm';
import { Button, Card, Input } from './ui/Primitives';

interface ReceiptScannerViewProps {
  familyId: string;
  userId: string;
  members: FamilyMember[];
  categories: Category[];
  existingExpenses: Expense[];
  existingReceipts: ReceiptRecord[];
  onExpenseCreated: () => Promise<void>;
}

const ACCEPTED_TYPES = [
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'application/pdf',
];

function resolveAcceptedMimeType(file: File): string {
  const mime = (file.type || '').toLowerCase();
  if (mime === 'image/jpg') return 'image/jpeg';
  if (ACCEPTED_TYPES.includes(mime)) return mime;

  const ext = file.name.split('.').pop()?.toLowerCase();
  if (ext === 'jpg' || ext === 'jpeg') return 'image/jpeg';
  if (ext === 'png') return 'image/png';
  if (ext === 'webp') return 'image/webp';
  if (ext === 'pdf') return 'application/pdf';
  return '';
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      resolve(result);
    };
    reader.onerror = () => reject(new Error('Falha ao ler arquivo selecionado.'));
    reader.readAsDataURL(file);
  });
}

async function prepareOcrPayload(
  file: File,
  resolvedMimeType: string
): Promise<{ fileBase64: string; mimeType: string }> {
  // Funções serverless na Vercel possuem limite de 4,5 MB no corpo JSON da requisição.
  // Fotos grandes de celular são redimensionadas apenas para o OCR, mantendo o original no Storage.
  if (resolvedMimeType.startsWith('image/') && file.size > 2.5 * 1024 * 1024) {
    try {
      const dataUrl = await fileToBase64(file);
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('Imagem inválida'));
        el.src = dataUrl;
      });
      const maxDim = 2000;
      const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.width * scale));
      canvas.height = Math.max(1, Math.round(img.height * scale));
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        return {
          fileBase64: canvas.toDataURL('image/jpeg', 0.85),
          mimeType: 'image/jpeg',
        };
      }
    } catch {
      // Continua com arquivo original caso falhe a compressão no canvas
    }
  }

  return {
    fileBase64: await fileToBase64(file),
    mimeType: resolvedMimeType,
  };
}

export function ReceiptScannerView({
  familyId,
  userId,
  members,
  categories,
  existingExpenses,
  existingReceipts,
  onExpenseCreated,
}: ReceiptScannerViewProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);

  const [cameraModalOpen, setCameraModalOpen] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [analyzeError, setAnalyzeError] = useState<string | null>(null);

  const [analysisResult, setAnalysisResult] = useState<{
    fileHash: string;
    extraction: ReceiptOcrExtraction;
    duplicateMatches: DuplicateMatch[];
  } | null>(null);

  const [savedNotice, setSavedNotice] = useState(false);
  const [editedCnpj, setEditedCnpj] = useState<string>('');
  const [editedItems, setEditedItems] = useState<ReceiptLineItem[]>([]);

  function resetAll() {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setSelectedFile(null);
    setPreviewUrl(null);
    setAnalysisResult(null);
    setAnalyzeError(null);
    setEditedCnpj('');
    setEditedItems([]);
  }

  function handleOpenCamera() {
    setSavedNotice(false);
    setAnalyzeError(null);
    if (
      typeof navigator !== 'undefined' &&
      navigator.mediaDevices &&
      typeof navigator.mediaDevices.getUserMedia === 'function'
    ) {
      setCameraModalOpen(true);
      return;
    }
    cameraInputRef.current?.click();
  }

  async function handleFileSelected(file: File | undefined) {
    if (!file) return;
    setSavedNotice(false);
    setAnalyzeError(null);

    const resolvedMime = resolveAcceptedMimeType(file);
    if (!resolvedMime) {
      setAnalyzeError('Formato não aceito. Envie JPG, JPEG, PNG, WEBP ou PDF.');
      return;
    }

    if (file.size > 10 * 1024 * 1024) {
      setAnalyzeError('O arquivo excede o limite de 10 MB.');
      return;
    }

    const normalizedFile =
      file.type === resolvedMime
        ? file
        : new File([file], file.name, { type: resolvedMime });

    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setSelectedFile(normalizedFile);
    setPreviewUrl(
      resolvedMime.startsWith('image/') ? URL.createObjectURL(normalizedFile) : null
    );
    setAnalysisResult(null);
    setEditedCnpj('');
    setEditedItems([]);

    // Inicia leitura automática via servidor seguro (ainda exige confirmação manual antes de salvar!)
    setAnalyzing(true);
    try {
      const prepared = await prepareOcrPayload(normalizedFile, resolvedMime);
      const res = await analyzeReceiptOnServer({
        fileBase64: prepared.fileBase64,
        mimeType: prepared.mimeType,
        fileName: file.name,
      });
      setAnalysisResult(res);
      setEditedCnpj(res.extraction.merchant_cnpj ?? '');
      setEditedItems(res.extraction.items ?? []);
    } catch (err) {
      setAnalyzeError(
        err instanceof Error
          ? err.message
          : 'Erro ao processar comprovante. Você pode preencher manualmente.'
      );
      setAnalysisResult({
        fileHash: '',
        extraction: {
          merchant_name: null,
          merchant_cnpj: null,
          purchase_date: null,
          subtotal_cents: null,
          discount_cents: null,
          total_cents: null,
          amount_paid_cents: null,
          change_cents: null,
          suggested_category: 'Outros',
          additional_notes: null,
          items: [],
          confidence: 0,
          unreadable: true,
          unreadable_reason:
            'Falha na leitura automática do comprovante. Preencha os campos manualmente para confirmar.',
        },
        duplicateMatches: [],
      });
    } finally {
      setAnalyzing(false);
    }
  }

  const matchedCategoryId = useMemo(() => {
    if (!analysisResult) return categories[0]?.id ?? '';
    const target = analysisResult.extraction.suggested_category.toLowerCase();
    const found = categories.find((c) => c.name.toLowerCase() === target);
    return found?.id ?? categories.find((c) => c.slug === 'outros')?.id ?? '';
  }, [analysisResult, categories]);

  async function uploadAndBuildReceiptPayload(): Promise<SaveExpenseInput['receipt']> {
    if (!selectedFile || !analysisResult) return null;
    const { storagePath } = await uploadReceiptToPrivateStorage(familyId, selectedFile);

    const ext = analysisResult.extraction;
    const cleanCnpj = editedCnpj.trim() || null;
    const cleanItems = editedItems.filter((item) => item.name.trim().length > 0);

    return {
      storage_path: storagePath,
      file_name: selectedFile.name,
      mime_type: selectedFile.type,
      file_size_bytes: selectedFile.size,
      file_hash: analysisResult.fileHash || `${selectedFile.name}-${selectedFile.size}`,
      merchant_name: ext.merchant_name,
      receipt_date: ext.purchase_date,
      subtotal_cents: ext.subtotal_cents,
      discount_cents: ext.discount_cents,
      total_cents: ext.total_cents,
      amount_paid_cents: ext.amount_paid_cents,
      change_cents: ext.change_cents,
      suggested_category: ext.suggested_category,
      ocr_confidence: ext.confidence,
      ocr_raw_json: {
        merchant_cnpj: cleanCnpj,
        items: cleanItems,
      },
    };
  }

  function updateItem(index: number, patch: Partial<ReceiptLineItem>) {
    setEditedItems((prev) =>
      prev.map((item, idx) => (idx === index ? { ...item, ...patch } : item))
    );
  }

  function removeItem(index: number) {
    setEditedItems((prev) => prev.filter((_, idx) => idx !== index));
  }

  function addEmptyItem() {
    setEditedItems((prev) => [
      ...prev,
      {
        name: '',
        quantity: 1,
        unit: 'UN',
        unit_price_cents: null,
        total_price_cents: null,
      },
    ]);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            Ler Comprovante com IA
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Envie uma foto, cupom fiscal ou PDF. Os dados passam por revisão obrigatória antes de salvar.
          </p>
        </div>
        {selectedFile && (
          <Button variant="outline" size="sm" onClick={resetAll}>
            <RefreshCw className="h-4 w-4" />
            <span>Enviar outro comprovante</span>
          </Button>
        )}
      </div>

      {savedNotice && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800 flex items-center gap-2.5">
          <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0" />
          <span>
            Despesa e comprovante salvos com segurança no banco de dados e Storage privado!
          </span>
        </div>
      )}

      {!selectedFile ? (
        <Card className="p-8 sm:p-12">
          <div className="max-w-lg mx-auto text-center space-y-5">
            <div className="mx-auto h-14 w-14 rounded-2xl bg-slate-100 text-slate-800 flex items-center justify-center">
              <Upload className="h-6 w-6" />
            </div>

            <div className="space-y-1.5">
              <h2 className="text-lg font-semibold text-slate-900">
                Selecione ou fotografe a nota fiscal
              </h2>
              <p className="text-sm text-slate-500">
                Formatos aceitos: JPG, JPEG, PNG, WEBP ou PDF (máx. 10 MB).
              </p>
            </div>

            {analyzeError && (
              <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-700">
                {analyzeError}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
              <input
                ref={fileInputRef}
                type="file"
                accept=".jpg,.jpeg,.png,.webp,.pdf,image/jpeg,image/png,image/webp,application/pdf"
                className="sr-only"
                onChange={(e) => {
                  const chosen = e.target.files?.[0];
                  e.target.value = '';
                  handleFileSelected(chosen);
                }}
              />
              <input
                ref={cameraInputRef}
                type="file"
                accept="image/*"
                capture="environment"
                className="sr-only"
                onChange={(e) => {
                  const captured = e.target.files?.[0];
                  e.target.value = '';
                  handleFileSelected(captured);
                }}
              />

              <Button
                variant="primary"
                size="lg"
                onClick={() => fileInputRef.current?.click()}
              >
                <Upload className="h-4 w-4" />
                <span>Escolher arquivo</span>
              </Button>
              <Button
                variant="outline"
                size="lg"
                onClick={handleOpenCamera}
              >
                <Camera className="h-4 w-4" />
                <span>Usar câmera</span>
              </Button>
            </div>
          </div>
        </Card>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Coluna Esquerda: Preview + Resumo da Leitura */}
          <Card className="lg:col-span-5 p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-slate-900 truncate">
                  {selectedFile.name}
                </p>
                <p className="text-xs text-slate-500">
                  {(selectedFile.size / 1024).toFixed(0)} KB · {selectedFile.type}
                </p>
              </div>
            </div>

            {previewUrl ? (
              <div className="rounded-lg border border-slate-200 bg-slate-100 overflow-hidden max-h-96 flex items-center justify-center">
                <img
                  src={previewUrl}
                  alt="Pré-visualização do comprovante enviado"
                  className="max-h-96 w-auto object-contain"
                />
              </div>
            ) : (
              <div className="rounded-lg border border-slate-200 bg-slate-50 py-12 flex flex-col items-center justify-center gap-2 text-slate-600">
                <FileText className="h-10 w-10 text-slate-400" />
                <span className="text-sm font-medium">Documento PDF selecionado</span>
              </div>
            )}

            {analyzing && (
              <div className="rounded-lg border border-blue-200 bg-blue-50 p-4 text-sm text-blue-900 flex items-center gap-3">
                <span className="h-4 w-4 rounded-full border-2 border-blue-600 border-t-transparent animate-spin shrink-0" />
                <span>
                  Analisando nota fiscal com Google Gemini (estabelecimento, CNPJ, itens e totais)...
                </span>
              </div>
            )}

            {!analyzing && analysisResult && (
              <div className="space-y-3 border-t border-slate-100 pt-4">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-500">Confiança da leitura</span>
                  <span className="font-mono-num font-semibold text-slate-900">
                    {Math.round(analysisResult.extraction.confidence * 100)}%
                  </span>
                </div>

                <div className="space-y-1">
                  <label className="block text-xs font-medium text-slate-600">
                    CNPJ do estabelecimento
                  </label>
                  <Input
                    type="text"
                    value={editedCnpj}
                    onChange={(e) => setEditedCnpj(e.target.value)}
                    placeholder="00.000.000/0000-00 (se visível)"
                    className="h-9 text-xs font-mono-num"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div className="rounded-lg bg-slate-50 p-2.5">
                    <span className="text-slate-500 block">Subtotal</span>
                    <span className="font-mono-num font-medium text-slate-900">
                      {analysisResult.extraction.subtotal_cents !== null
                        ? formatCentsToBRL(analysisResult.extraction.subtotal_cents)
                        : '—'}
                    </span>
                  </div>
                  <div className="rounded-lg bg-slate-50 p-2.5">
                    <span className="text-slate-500 block">Descontos</span>
                    <span className="font-mono-num font-medium text-emerald-700">
                      {analysisResult.extraction.discount_cents !== null
                        ? `- ${formatCentsToBRL(analysisResult.extraction.discount_cents)}`
                        : '—'}
                    </span>
                  </div>
                  <div className="rounded-lg bg-slate-50 p-2.5">
                    <span className="text-slate-500 block">Valor recebido</span>
                    <span className="font-mono-num font-medium text-slate-700">
                      {analysisResult.extraction.amount_paid_cents !== null
                        ? formatCentsToBRL(analysisResult.extraction.amount_paid_cents)
                        : '—'}
                    </span>
                  </div>
                  <div className="rounded-lg bg-slate-50 p-2.5">
                    <span className="text-slate-500 block">Troco</span>
                    <span className="font-mono-num font-medium text-slate-700">
                      {analysisResult.extraction.change_cents !== null
                        ? formatCentsToBRL(analysisResult.extraction.change_cents)
                        : '—'}
                    </span>
                  </div>
                </div>

                {analysisResult.extraction.purchase_date && (
                  <p className="text-xs text-slate-500">
                    Data detectada no cupom:{' '}
                    <span className="font-mono-num font-medium text-slate-800">
                      {formatDateBR(analysisResult.extraction.purchase_date)}
                    </span>
                  </p>
                )}

                <div className="border-t border-slate-100 pt-3 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-700">
                      Itens extraídos da nota ({editedItems.length})
                    </span>
                    <button
                      type="button"
                      onClick={addEmptyItem}
                      className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:text-blue-800 cursor-pointer"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>Adicionar item</span>
                    </button>
                  </div>

                  {editedItems.length === 0 ? (
                    <p className="text-xs text-slate-500">
                      Nenhum produto discriminado detectado. Você pode adicionar manualmente ou salvar apenas o valor total.
                    </p>
                  ) : (
                    <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                      {editedItems.map((item, idx) => (
                        <div
                          key={idx}
                          className="rounded-lg border border-slate-200 bg-slate-50/70 p-2.5 space-y-2"
                        >
                          <div className="flex items-center gap-1.5">
                            <Input
                              type="text"
                              value={item.name}
                              onChange={(e) => updateItem(idx, { name: e.target.value })}
                              placeholder="Nome do produto"
                              className="h-8 text-xs flex-1 bg-white"
                            />
                            <button
                              type="button"
                              onClick={() => removeItem(idx)}
                              aria-label="Remover item"
                              className="h-8 w-8 inline-flex items-center justify-center rounded-md text-slate-400 hover:text-red-600 hover:bg-red-50 cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                          <div className="grid grid-cols-3 gap-1.5">
                            <div>
                              <span className="text-[11px] text-slate-500 block">Qtd</span>
                              <Input
                                type="number"
                                step="any"
                                min={0}
                                value={item.quantity}
                                onChange={(e) =>
                                  updateItem(idx, {
                                    quantity: Math.max(0, Number(e.target.value) || 0),
                                  })
                                }
                                className="h-7 text-xs font-mono-num bg-white"
                              />
                            </div>
                            <div>
                              <span className="text-[11px] text-slate-500 block">Unit. (R$)</span>
                              <Input
                                type="text"
                                inputMode="decimal"
                                defaultValue={
                                  item.unit_price_cents !== null
                                    ? (item.unit_price_cents / 100).toFixed(2).replace('.', ',')
                                    : ''
                                }
                                onBlur={(e) => {
                                  const cents = parseBRLToCents(e.target.value);
                                  updateItem(idx, {
                                    unit_price_cents: e.target.value.trim() ? cents : null,
                                  });
                                }}
                                placeholder="0,00"
                                className="h-7 text-xs font-mono-num bg-white"
                              />
                            </div>
                            <div>
                              <span className="text-[11px] text-slate-500 block">Total (R$)</span>
                              <Input
                                type="text"
                                inputMode="decimal"
                                defaultValue={
                                  item.total_price_cents !== null
                                    ? (item.total_price_cents / 100).toFixed(2).replace('.', ',')
                                    : ''
                                }
                                onBlur={(e) => {
                                  const cents = parseBRLToCents(e.target.value);
                                  updateItem(idx, {
                                    total_price_cents: e.target.value.trim() ? cents : null,
                                  });
                                }}
                                placeholder="0,00"
                                className="h-7 text-xs font-mono-num bg-white"
                              />
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </Card>

          {/* Coluna Direita: Tela de Revisão e Confirmação Obrigatória */}
          <Card className="lg:col-span-7 p-6 space-y-5">
            <div>
              <h2 className="text-lg font-semibold text-slate-900">
                Revisão obrigatória antes de salvar
              </h2>
              <p className="text-sm text-slate-500">
                Confira ou corrija os campos extraídos antes de confirmar o lançamento.
              </p>
            </div>

            {analyzeError && (
              <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
                {analyzeError}
              </div>
            )}

            {!analyzing && analysisResult?.extraction.unreadable && (
              <div className="rounded-lg border border-amber-200 bg-amber-50 p-3.5 flex items-start gap-2.5 text-sm text-amber-900">
                <AlertTriangle className="h-4 w-4 text-amber-700 shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold">Leitura parcial ou comprovante ilegível</p>
                  <p className="text-amber-800 mt-0.5">
                    {analysisResult.extraction.unreadable_reason}
                  </p>
                </div>
              </div>
            )}

            {!analyzing && analysisResult && (
              <ExpenseForm
                key={`${selectedFile.name}-${analysisResult.fileHash}`}
                familyId={familyId}
                userId={userId}
                members={members}
                categories={categories}
                existingExpenses={existingExpenses}
                existingReceipts={existingReceipts}
                prefill={{
                  description: analysisResult.extraction.merchant_name ?? '',
                  amountCents: analysisResult.extraction.total_cents,
                  purchaseDate: analysisResult.extraction.purchase_date,
                  categoryId: matchedCategoryId,
                  notes: analysisResult.extraction.additional_notes,
                  initialDuplicates: analysisResult.duplicateMatches,
                }}
                beforeSaveUpload={uploadAndBuildReceiptPayload}
                submitLabel="Confirmar e Salvar Despesa"
                onCancel={resetAll}
                onSaved={async () => {
                  await onExpenseCreated();
                  resetAll();
                  setSavedNotice(true);
                }}
              />
            )}
          </Card>
        </div>
      )}

      <CameraCaptureModal
        open={cameraModalOpen}
        onClose={() => setCameraModalOpen(false)}
        onCapture={(capturedFile) => handleFileSelected(capturedFile)}
        onFallbackNativeCamera={() => cameraInputRef.current?.click()}
      />
    </div>
  );
}
