import React, { useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Info } from 'lucide-react';
import {
  calculateCustomSplit,
  calculateEqualSplit,
  detectPotentialDuplicateExpense,
  formatCentsToBRL,
  formatDateBR,
  parseBRLToCents,
} from '../lib/finance';
import { saveExpenseViaApiOrRls } from '../lib/api';
import type {
  Category,
  DuplicateMatch,
  Expense,
  ExpenseType,
  FamilyMember,
  ReceiptRecord,
  SplitMode,
} from '../types/domain';
import type { SaveExpenseInput } from '../server/expenseService';
import { Button, Input, Select, Textarea } from './ui/Primitives';

interface ExpenseFormProps {
  familyId: string;
  userId: string;
  members: FamilyMember[];
  categories: Category[];
  existingExpenses: Expense[];
  existingReceipts: ReceiptRecord[];
  initialExpense?: Expense | null;
  prefill?: {
    description?: string;
    amountCents?: number | null;
    purchaseDate?: string | null;
    categoryId?: string | null;
    notes?: string | null;
    receiptPayload?: SaveExpenseInput['receipt'];
    initialDuplicates?: DuplicateMatch[];
  };
  onSaved: (expense: Expense) => Promise<void>;
  onCancel?: () => void;
  submitLabel?: string;
  beforeSaveUpload?: () => Promise<SaveExpenseInput['receipt'] | null>;
}

function centsToInputValue(cents: number | null | undefined): string {
  if (!cents || cents <= 0) return '';
  return (cents / 100).toFixed(2).replace('.', ',');
}

export function ExpenseForm({
  familyId,
  userId,
  members,
  categories,
  existingExpenses,
  existingReceipts,
  initialExpense,
  prefill,
  onSaved,
  onCancel,
  submitLabel,
  beforeSaveUpload,
}: ExpenseFormProps) {
  const todayISO = new Date().toISOString().slice(0, 10);

  const [description, setDescription] = useState(
    initialExpense?.description ?? prefill?.description ?? ''
  );
  const [amountInput, setAmountInput] = useState(
    initialExpense
      ? centsToInputValue(initialExpense.amount_cents)
      : centsToInputValue(prefill?.amountCents)
  );
  const [purchaseDate, setPurchaseDate] = useState(
    initialExpense?.purchase_date ?? prefill?.purchaseDate ?? todayISO
  );
  const [categoryId, setCategoryId] = useState<string>(
    initialExpense?.category_id ?? prefill?.categoryId ?? categories[0]?.id ?? ''
  );
  const [expenseType, setExpenseType] = useState<ExpenseType>(
    initialExpense?.expense_type ?? 'house'
  );
  const [paidByMemberId, setPaidByMemberId] = useState<string>(
    initialExpense?.paid_by_member_id ?? members[0]?.id ?? ''
  );
  const [ownerMemberId, setOwnerMemberId] = useState<string>(
    initialExpense?.owner_member_id ?? members[0]?.id ?? ''
  );
  const [isShared, setIsShared] = useState<boolean>(
    initialExpense ? initialExpense.is_shared : members.length === 2
  );
  const [splitMode, setSplitMode] = useState<SplitMode>(
    initialExpense?.split_mode && initialExpense.split_mode !== 'none'
      ? initialExpense.split_mode
      : 'equal'
  );

  const initialFirstPct = useMemo(() => {
    if (initialExpense?.split_mode === 'custom' && initialExpense.expense_splits?.length === 2) {
      const firstSplit = initialExpense.expense_splits.find(
        (s) => s.member_id === members[0]?.id
      );
      if (firstSplit) return Number(firstSplit.percentage);
    }
    return 50;
  }, [initialExpense, members]);

  const [firstMemberPct, setFirstMemberPct] = useState<number>(initialFirstPct);
  const [notes, setNotes] = useState(initialExpense?.notes ?? prefill?.notes ?? '');

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [duplicateConfirmation, setDuplicateConfirmation] = useState<DuplicateMatch[] | null>(
    prefill?.initialDuplicates && prefill.initialDuplicates.length > 0
      ? prefill.initialDuplicates
      : null
  );
  const [duplicateConfirmedByUser, setDuplicateConfirmedByUser] = useState(false);

  const amountCents = useMemo(() => parseBRLToCents(amountInput), [amountInput]);
  const secondMemberPct = useMemo(() => Number((100 - firstMemberPct).toFixed(2)), [firstMemberPct]);

  const previewSplits = useMemo(() => {
    if (expenseType !== 'house' || !isShared || members.length < 2 || amountCents <= 0) {
      return [];
    }
    try {
      if (splitMode === 'equal') {
        return calculateEqualSplit(amountCents, [members[0].id, members[1].id]);
      }
      return calculateCustomSplit(amountCents, [
        { memberId: members[0].id, percentage: firstMemberPct },
        { memberId: members[1].id, percentage: secondMemberPct },
      ]);
    } catch {
      return [];
    }
  }, [expenseType, isShared, members, amountCents, splitMode, firstMemberPct, secondMemberPct]);

  async function executeSave(ignoreDuplicateCheck: boolean) {
    setError(null);

    if (!description.trim()) {
      setError('Informe a descrição da despesa.');
      return;
    }
    if (amountCents <= 0) {
      setError('Informe um valor válido maior que R$ 0,00.');
      return;
    }
    if (!purchaseDate) {
      setError('Informe a data da compra.');
      return;
    }
    if (!paidByMemberId) {
      setError('Selecione quem realizou o pagamento.');
      return;
    }
    if (expenseType === 'house' && isShared && members.length < 2) {
      setError(
        'Para dividir uma despesa, a segunda pessoa precisa estar vinculada à família pelo código de convite.'
      );
      return;
    }

    if (!ignoreDuplicateCheck && !duplicateConfirmedByUser) {
      const found = detectPotentialDuplicateExpense(
        {
          amount_cents: amountCents,
          purchase_date: purchaseDate,
          description: description.trim(),
          file_hash: prefill?.receiptPayload?.file_hash,
          ignoreExpenseId: initialExpense?.id,
        },
        existingExpenses,
        existingReceipts
      );

      if (found.length > 0) {
        setDuplicateConfirmation(found);
        return;
      }
    }

    setSaving(true);
    try {
      let receiptPayload: SaveExpenseInput['receipt'] = prefill?.receiptPayload ?? null;
      if (beforeSaveUpload) {
        receiptPayload = (await beforeSaveUpload()) ?? null;
      }

      const payload: SaveExpenseInput = {
        description: description.trim(),
        amount_cents: amountCents,
        purchase_date: purchaseDate,
        category_id: categoryId || null,
        expense_type: expenseType,
        paid_by_member_id: paidByMemberId,
        owner_member_id: expenseType === 'personal' ? ownerMemberId : null,
        is_shared: expenseType === 'house' ? isShared : false,
        split_mode:
          expenseType === 'house' && isShared ? splitMode : 'none',
        splits:
          expenseType === 'house' && isShared && splitMode === 'custom' && members.length === 2
            ? [
                { member_id: members[0].id, percentage: firstMemberPct },
                { member_id: members[1].id, percentage: secondMemberPct },
              ]
            : undefined,
        notes: notes.trim() || null,
        receipt: receiptPayload,
      };

      const saved = await saveExpenseViaApiOrRls({
        expenseId: initialExpense?.id,
        familyId,
        userId,
        members,
        input: payload,
      });

      await onSaved(saved);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao salvar despesa.');
    } finally {
      setSaving(false);
    }
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    executeSave(false);
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {duplicateConfirmation && duplicateConfirmation.length > 0 && !duplicateConfirmedByUser && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 space-y-3">
          <div className="flex items-start gap-3">
            <AlertTriangle className="h-5 w-5 text-amber-700 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <p className="text-sm font-semibold text-amber-900">
                Possível lançamento ou comprovante duplicado
              </p>
              <ul className="text-sm text-amber-800 space-y-1">
                {duplicateConfirmation.map((match, idx) => (
                  <li key={`${match.existingExpenseId}-${idx}`}>{match.message}</li>
                ))}
              </ul>
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
            {onCancel && (
              <Button variant="outline" size="sm" onClick={onCancel}>
                Cancelar lançamento
              </Button>
            )}
            <Button
              variant="primary"
              size="sm"
              onClick={() => {
                setDuplicateConfirmedByUser(true);
                executeSave(true);
              }}
            >
              Confirmar mesmo assim
            </Button>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="md:col-span-2 space-y-1.5">
          <label className="block text-sm font-medium text-slate-700">
            Descrição da despesa
          </label>
          <Input
            type="text"
            required
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Ex: Supermercado Extra, Conta de Internet, Farmácia..."
          />
        </div>

        <div className="space-y-1.5">
          <label className="block text-sm font-medium text-slate-700">
            Valor total (R$)
          </label>
          <Input
            type="text"
            inputMode="decimal"
            required
            value={amountInput}
            onChange={(e) => setAmountInput(e.target.value)}
            placeholder="0,00"
            className="font-mono-num"
          />
          {amountCents > 0 && (
            <p className="text-xs text-slate-500 font-mono-num">
              Valor exato: {formatCentsToBRL(amountCents)}
            </p>
          )}
        </div>

        <div className="space-y-1.5">
          <label className="block text-sm font-medium text-slate-700">
            Data da compra
          </label>
          <Input
            type="date"
            required
            value={purchaseDate}
            onChange={(e) => setPurchaseDate(e.target.value)}
          />
          {purchaseDate && (
            <p className="text-xs text-slate-500">
              Competência: {formatDateBR(purchaseDate)}
            </p>
          )}
        </div>

        <div className="space-y-1.5">
          <label className="block text-sm font-medium text-slate-700">
            Categoria
          </label>
          <Select
            value={categoryId}
            onChange={(e) => setCategoryId(e.target.value)}
          >
            <option value="">Sem categoria</option>
            {categories.map((cat) => (
              <option key={cat.id} value={cat.id}>
                {cat.name}
              </option>
            ))}
          </Select>
        </div>

        <div className="space-y-1.5">
          <label className="block text-sm font-medium text-slate-700">
            Quem realizou o pagamento?
          </label>
          <Select
            value={paidByMemberId}
            onChange={(e) => setPaidByMemberId(e.target.value)}
          >
            {members.map((m) => (
              <option key={m.id} value={m.id}>
                {m.display_name}
              </option>
            ))}
          </Select>
        </div>
      </div>

      {/* Tipo de despesa */}
      <div className="space-y-2 border-t border-slate-100 pt-4">
        <label className="block text-sm font-medium text-slate-700">
          Tipo de despesa
        </label>
        <div className="grid grid-cols-2 gap-2 p-1 bg-slate-100 rounded-lg">
          <button
            type="button"
            onClick={() => setExpenseType('house')}
            className={`h-10 rounded-md text-sm font-medium transition-colors cursor-pointer ${
              expenseType === 'house'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Despesa da casa
          </button>
          <button
            type="button"
            onClick={() => setExpenseType('personal')}
            className={`h-10 rounded-md text-sm font-medium transition-colors cursor-pointer ${
              expenseType === 'personal'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Despesa pessoal
          </button>
        </div>
      </div>

      {expenseType === 'personal' ? (
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-3">
          <div className="space-y-1.5">
            <label className="block text-sm font-medium text-slate-700">
              A quem pertence esta despesa pessoal?
            </label>
            <Select
              value={ownerMemberId}
              onChange={(e) => setOwnerMemberId(e.target.value)}
            >
              {members.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.display_name}
                </option>
              ))}
            </Select>
          </div>
          <p className="text-xs text-slate-500 flex items-center gap-1.5">
            <Info className="h-3.5 w-3.5 shrink-0" />
            <span>
              Despesas pessoais não entram na divisão nem alteram o saldo de acerto entre o casal.
            </span>
          </p>
        </div>
      ) : (
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-4">
          <div className="flex items-center justify-between gap-4">
            <div>
              <p className="text-sm font-medium text-slate-900">
                Dividir despesa entre as duas pessoas?
              </p>
              <p className="text-xs text-slate-500">
                Apenas despesas da casa marcadas para divisão entram no acerto mensal.
              </p>
            </div>
            <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg shrink-0">
              <button
                type="button"
                onClick={() => setIsShared(true)}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                  isShared
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Sim, dividir
              </button>
              <button
                type="button"
                onClick={() => setIsShared(false)}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                  !isShared
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Não dividir
              </button>
            </div>
          </div>

          {isShared && members.length < 2 && (
            <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
              A segunda pessoa ainda não entrou na família. Compartilhe o código de convite na barra lateral ou salve sem dividir por enquanto.
            </p>
          )}

          {isShared && members.length === 2 && (
            <div className="space-y-4 pt-2 border-t border-slate-200">
              <div className="grid grid-cols-2 gap-2 p-1 bg-slate-200/70 rounded-lg">
                <button
                  type="button"
                  onClick={() => setSplitMode('equal')}
                  className={`h-9 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                    splitMode === 'equal'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Divisão meio a meio (50% / 50%)
                </button>
                <button
                  type="button"
                  onClick={() => setSplitMode('custom')}
                  className={`h-9 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                    splitMode === 'custom'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Divisão personalizada (%)
                </button>
              </div>

              {splitMode === 'custom' && (
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="block text-xs font-medium text-slate-700">
                      % {members[0].display_name}
                    </label>
                    <Input
                      type="number"
                      min={0}
                      max={100}
                      step={1}
                      value={firstMemberPct}
                      onChange={(e) => {
                        const val = Math.max(0, Math.min(100, Number(e.target.value) || 0));
                        setFirstMemberPct(val);
                      }}
                      className="font-mono-num"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="block text-xs font-medium text-slate-700">
                      % {members[1].display_name}
                    </label>
                    <Input
                      type="number"
                      min={0}
                      max={100}
                      step={1}
                      value={secondMemberPct}
                      onChange={(e) => {
                        const val = Math.max(0, Math.min(100, Number(e.target.value) || 0));
                        setFirstMemberPct(Number((100 - val).toFixed(2)));
                      }}
                      className="font-mono-num"
                    />
                  </div>
                </div>
              )}

              {previewSplits.length === 2 && (
                <div className="rounded-lg bg-white border border-slate-200 p-3 space-y-2">
                  <div className="flex items-center justify-between text-xs text-slate-500">
                    <span>Parcelas exatas em centavos</span>
                    <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Soma exata: {formatCentsToBRL(amountCents)}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-3 pt-1">
                    {previewSplits.map((split) => {
                      const member = members.find((m) => m.id === split.member_id);
                      return (
                        <div
                          key={split.member_id}
                          className="flex items-center justify-between rounded-md bg-slate-50 px-3 py-2 text-sm"
                        >
                          <span className="text-slate-700 truncate">
                            {member?.display_name} ({split.percentage}%)
                          </span>
                          <span className="font-mono-num font-semibold text-slate-900">
                            {formatCentsToBRL(split.amount_cents)}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      <div className="space-y-1.5">
        <label className="block text-sm font-medium text-slate-700">
          Observações (opcional)
        </label>
        <Textarea
          rows={2}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Detalhes adicionais sobre esta compra..."
        />
      </div>

      <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-100">
        {onCancel && (
          <Button variant="outline" onClick={onCancel} disabled={saving}>
            Cancelar
          </Button>
        )}
        <Button type="submit" variant="secondary" size="lg" disabled={saving}>
          {saving
            ? 'Salvando...'
            : submitLabel ?? (initialExpense ? 'Salvar alterações' : 'Cadastrar despesa')}
        </Button>
      </div>
    </form>
  );
}
