import { useMemo, useState } from 'react';
import {
  Edit2,
  ExternalLink,
  Eye,
  FileText,
  Search,
  Trash2,
} from 'lucide-react';
import { deleteExpenseViaApiOrRls, getSignedReceiptUrl } from '../lib/api';
import {
  formatCentsToBRL,
  formatDateBR,
  getYearMonthFromDate,
} from '../lib/finance';
import type { Category, Expense, FamilyMember } from '../types/domain';
import {
  Button,
  Card,
  ConfirmDialog,
  Input,
  Modal,
  Select,
} from './ui/Primitives';

interface ExpensesListViewProps {
  familyId: string;
  expenses: Expense[];
  members: FamilyMember[];
  categories: Category[];
  onEditExpense: (expense: Expense) => void;
  onRefresh: () => Promise<void>;
}

const MONTH_NAMES = [
  'Janeiro',
  'Fevereiro',
  'Março',
  'Abril',
  'Maio',
  'Junho',
  'Julho',
  'Agosto',
  'Setembro',
  'Outubro',
  'Novembro',
  'Dezembro',
];

export function ExpensesListView({
  familyId,
  expenses,
  members,
  categories,
  onEditExpense,
  onRefresh,
}: ExpensesListViewProps) {
  const now = new Date();
  const [search, setSearch] = useState('');
  const [monthFilter, setMonthFilter] = useState<string>(String(now.getMonth() + 1));
  const [yearFilter, setYearFilter] = useState<string>(String(now.getFullYear()));
  const [memberFilter, setMemberFilter] = useState<string>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [typeFilter, setTypeFilter] = useState<string>('all');
  const [sharedFilter, setSharedFilter] = useState<string>('all');

  const [detailExpense, setDetailExpense] = useState<Expense | null>(null);
  const [receiptUrlLoading, setReceiptUrlLoading] = useState(false);
  const [receiptPreviewUrl, setReceiptPreviewUrl] = useState<string | null>(null);
  const [receiptPreviewError, setReceiptPreviewError] = useState<string | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<Expense | null>(null);
  const [deleting, setDeleting] = useState(false);

  const yearOptions = useMemo(() => {
    const set = new Set<number>([now.getFullYear(), now.getFullYear() - 1]);
    for (const exp of expenses) {
      const ym = getYearMonthFromDate(exp.purchase_date);
      if (ym) set.add(ym.year);
    }
    return Array.from(set).sort((a, b) => b - a);
  }, [expenses]);

  const filteredExpenses = useMemo(() => {
    const q = search.trim().toLowerCase();
    return expenses.filter((exp) => {
      if (q && !exp.description.toLowerCase().includes(q)) return false;

      const ym = getYearMonthFromDate(exp.purchase_date);
      if (monthFilter !== 'all' && ym && ym.month !== Number(monthFilter)) return false;
      if (yearFilter !== 'all' && ym && ym.year !== Number(yearFilter)) return false;

      if (memberFilter !== 'all' && exp.paid_by_member_id !== memberFilter) return false;
      if (categoryFilter !== 'all' && exp.category_id !== categoryFilter) return false;
      if (typeFilter !== 'all' && exp.expense_type !== typeFilter) return false;

      if (sharedFilter === 'shared' && !exp.is_shared) return false;
      if (sharedFilter === 'unshared' && exp.is_shared) return false;

      return true;
    });
  }, [
    expenses,
    search,
    monthFilter,
    yearFilter,
    memberFilter,
    categoryFilter,
    typeFilter,
    sharedFilter,
  ]);

  const filteredTotalCents = useMemo(
    () => filteredExpenses.reduce((acc, e) => acc + e.amount_cents, 0),
    [filteredExpenses]
  );

  async function handleOpenDetails(expense: Expense) {
    setDetailExpense(expense);
    setReceiptPreviewUrl(null);
    setReceiptPreviewError(null);

    const firstReceipt = expense.receipts?.[0];
    if (firstReceipt) {
      setReceiptUrlLoading(true);
      try {
        const signed = await getSignedReceiptUrl(firstReceipt.storage_path);
        setReceiptPreviewUrl(signed);
      } catch (err) {
        setReceiptPreviewError(
          err instanceof Error ? err.message : 'Não foi possível carregar o comprovante.'
        );
      } finally {
        setReceiptUrlLoading(false);
      }
    }
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await deleteExpenseViaApiOrRls({
        expenseId: deleteTarget.id,
        familyId,
      });
      setDeleteTarget(null);
      await onRefresh();
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Lançamentos</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Consulte, filtre, edite ou exclua despesas cadastradas pela família
          </p>
        </div>
        <div className="text-sm text-slate-600">
          Total filtrado:{' '}
          <span className="font-mono-num font-bold text-slate-900">
            {formatCentsToBRL(filteredTotalCents)}
          </span>
        </div>
      </div>

      {/* Filtros */}
      <Card className="p-4 space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-6 gap-3">
          <div className="md:col-span-2 relative">
            <Search className="h-4 w-4 text-slate-400 absolute left-3 top-3" />
            <Input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Pesquisar pela descrição..."
              className="pl-9"
            />
          </div>

          <Select
            aria-label="Filtrar por mês"
            value={monthFilter}
            onChange={(e) => setMonthFilter(e.target.value)}
          >
            <option value="all">Todos os meses</option>
            {MONTH_NAMES.map((name, i) => (
              <option key={name} value={i + 1}>
                {name}
              </option>
            ))}
          </Select>

          <Select
            aria-label="Filtrar por ano"
            value={yearFilter}
            onChange={(e) => setYearFilter(e.target.value)}
          >
            <option value="all">Todos os anos</option>
            {yearOptions.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </Select>

          <Select
            aria-label="Filtrar por pessoa"
            value={memberFilter}
            onChange={(e) => setMemberFilter(e.target.value)}
          >
            <option value="all">Todas as pessoas</option>
            {members.map((m) => (
              <option key={m.id} value={m.id}>
                Pago por {m.display_name}
              </option>
            ))}
          </Select>

          <Select
            aria-label="Filtrar por categoria"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
          >
            <option value="all">Todas categorias</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
        </div>

        <div className="flex flex-wrap items-center gap-3 pt-1">
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            {[
              { id: 'all', label: 'Todos tipos' },
              { id: 'house', label: 'Da casa' },
              { id: 'personal', label: 'Pessoais' },
            ].map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setTypeFilter(item.id)}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                  typeFilter === item.id
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            {[
              { id: 'all', label: 'Qualquer divisão' },
              { id: 'shared', label: 'Compartilhadas' },
              { id: 'unshared', label: 'Não compartilhadas' },
            ].map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setSharedFilter(item.id)}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                  sharedFilter === item.id
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>
      </Card>

      {/* Tabela de Despesas */}
      <Card className="overflow-hidden">
        {filteredExpenses.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">
            Nenhuma despesa encontrada para os filtros selecionados.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-100 bg-slate-50/70 text-xs text-slate-500">
                  <th className="text-left font-medium px-5 py-3">Descrição</th>
                  <th className="text-left font-medium px-4 py-3">Categoria</th>
                  <th className="text-left font-medium px-4 py-3">Data</th>
                  <th className="text-left font-medium px-4 py-3">Pago por</th>
                  <th className="text-left font-medium px-4 py-3">Tipo e divisão</th>
                  <th className="text-right font-medium px-4 py-3">Valor</th>
                  <th className="text-right font-medium px-5 py-3">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredExpenses.map((exp) => {
                  const cat = categories.find((c) => c.id === exp.category_id);
                  const payer = members.find((m) => m.id === exp.paid_by_member_id);
                  const owner = members.find((m) => m.id === exp.owner_member_id);

                  return (
                    <tr key={exp.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="px-5 py-3.5">
                        <div className="flex items-center gap-2">
                          <span className="font-medium text-slate-900">
                            {exp.description}
                          </span>
                          {exp.receipts && exp.receipts.length > 0 && (
                            <FileText
                              className="h-3.5 w-3.5 text-emerald-600 shrink-0"
                              aria-label="Possui comprovante anexado"
                            />
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 text-slate-600">
                        {cat?.name ?? 'Outros'}
                      </td>
                      <td className="px-4 py-3.5 font-mono-num text-slate-600 whitespace-nowrap">
                        {formatDateBR(exp.purchase_date)}
                      </td>
                      <td className="px-4 py-3.5 text-slate-700 whitespace-nowrap">
                        {payer?.display_name ?? '—'}
                      </td>
                      <td className="px-4 py-3.5 text-slate-600 whitespace-nowrap">
                        {exp.expense_type === 'personal'
                          ? `Pessoal (${owner?.display_name ?? 'Individual'})`
                          : exp.is_shared
                            ? exp.split_mode === 'equal'
                              ? 'Casa · Meio a meio'
                              : 'Casa · Personalizada'
                            : 'Casa · Sem divisão'}
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono-num font-semibold text-slate-900 whitespace-nowrap">
                        {formatCentsToBRL(exp.amount_cents)}
                      </td>
                      <td className="px-5 py-3.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleOpenDetails(exp)}
                            aria-label="Visualizar detalhes"
                            className="h-8 w-8 inline-flex items-center justify-center rounded-md text-slate-500 hover:text-slate-900 hover:bg-slate-100 cursor-pointer"
                          >
                            <Eye className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onEditExpense(exp)}
                            aria-label="Editar despesa"
                            className="h-8 w-8 inline-flex items-center justify-center rounded-md text-slate-500 hover:text-slate-900 hover:bg-slate-100 cursor-pointer"
                          >
                            <Edit2 className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(exp)}
                            aria-label="Excluir despesa"
                            className="h-8 w-8 inline-flex items-center justify-center rounded-md text-slate-500 hover:text-red-600 hover:bg-red-50 cursor-pointer"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Modal de Detalhes */}
      <Modal
        open={Boolean(detailExpense)}
        onClose={() => setDetailExpense(null)}
        title={detailExpense?.description ?? 'Detalhes da despesa'}
        subtitle={
          detailExpense
            ? `Compra realizada em ${formatDateBR(detailExpense.purchase_date)}`
            : undefined
        }
      >
        {detailExpense && (
          <div className="space-y-5 text-sm">
            <div className="grid grid-cols-2 gap-4 bg-slate-50 rounded-xl p-4 border border-slate-100">
              <div>
                <span className="text-xs text-slate-500 block">Valor total</span>
                <span className="font-mono-num text-lg font-bold text-slate-900">
                  {formatCentsToBRL(detailExpense.amount_cents)}
                </span>
              </div>
              <div>
                <span className="text-xs text-slate-500 block">Pago por</span>
                <span className="font-medium text-slate-900">
                  {members.find((m) => m.id === detailExpense.paid_by_member_id)
                    ?.display_name ?? '—'}
                </span>
              </div>
              <div>
                <span className="text-xs text-slate-500 block">Categoria</span>
                <span className="text-slate-800">
                  {categories.find((c) => c.id === detailExpense.category_id)?.name ??
                    'Outros'}
                </span>
              </div>
              <div>
                <span className="text-xs text-slate-500 block">Classificação</span>
                <span className="text-slate-800">
                  {detailExpense.expense_type === 'personal'
                    ? 'Despesa pessoal'
                    : detailExpense.is_shared
                      ? 'Casa (compartilhada)'
                      : 'Casa (não dividida)'}
                </span>
              </div>
            </div>

            {detailExpense.is_shared &&
              detailExpense.expense_splits &&
              detailExpense.expense_splits.length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-xs font-semibold text-slate-500">
                    Divisão entre integrantes
                  </h3>
                  <div className="space-y-2">
                    {detailExpense.expense_splits.map((split) => {
                      const member = members.find((m) => m.id === split.member_id);
                      return (
                        <div
                          key={split.member_id}
                          className="flex items-center justify-between rounded-lg border border-slate-200 px-3.5 py-2.5"
                        >
                          <span className="text-slate-700">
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

            {detailExpense.notes && (
              <div className="space-y-1">
                <h3 className="text-xs font-semibold text-slate-500">Observações</h3>
                <p className="text-slate-700 bg-slate-50 rounded-lg p-3 border border-slate-100">
                  {detailExpense.notes}
                </p>
              </div>
            )}

            {detailExpense.receipts && detailExpense.receipts.length > 0 && (
              <div className="space-y-3 border-t border-slate-100 pt-4">
                <h3 className="text-xs font-semibold text-slate-500">
                  Comprovante anexado (armazenamento privado)
                </h3>
                {detailExpense.receipts[0].ocr_raw_json?.merchant_cnpj && (
                  <p className="text-xs text-slate-600">
                    CNPJ:{' '}
                    <span className="font-mono-num font-medium text-slate-900">
                      {detailExpense.receipts[0].ocr_raw_json.merchant_cnpj}
                    </span>
                  </p>
                )}
                {Array.isArray(detailExpense.receipts[0].ocr_raw_json?.items) &&
                  detailExpense.receipts[0].ocr_raw_json.items.length > 0 && (
                    <div className="rounded-lg border border-slate-200 overflow-hidden">
                      <table className="w-full text-xs">
                        <thead>
                          <tr className="bg-slate-50 text-slate-500 border-b border-slate-200">
                            <th className="text-left font-medium px-3 py-2">Produto</th>
                            <th className="text-right font-medium px-2 py-2">Qtd</th>
                            <th className="text-right font-medium px-3 py-2">Unitário</th>
                            <th className="text-right font-medium px-3 py-2">Total</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {detailExpense.receipts[0].ocr_raw_json.items.map((item, i) => (
                            <tr key={i}>
                              <td className="px-3 py-1.5 text-slate-800">{item.name}</td>
                              <td className="px-2 py-1.5 text-right font-mono-num text-slate-600">
                                {item.quantity}
                                {item.unit ? ` ${item.unit}` : ''}
                              </td>
                              <td className="px-3 py-1.5 text-right font-mono-num text-slate-600">
                                {item.unit_price_cents !== null
                                  ? formatCentsToBRL(item.unit_price_cents)
                                  : '—'}
                              </td>
                              <td className="px-3 py-1.5 text-right font-mono-num font-medium text-slate-900">
                                {item.total_price_cents !== null
                                  ? formatCentsToBRL(item.total_price_cents)
                                  : '—'}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                {receiptUrlLoading && (
                  <p className="text-xs text-slate-500">Gerando acesso seguro...</p>
                )}
                {receiptPreviewError && (
                  <p className="text-xs text-red-600">{receiptPreviewError}</p>
                )}
                {receiptPreviewUrl && (
                  <div className="space-y-2">
                    {detailExpense.receipts[0].mime_type.startsWith('image/') && (
                      <img
                        src={receiptPreviewUrl}
                        alt="Comprovante da despesa"
                        referrerPolicy="no-referrer"
                        className="max-h-64 rounded-lg border border-slate-200 object-contain bg-slate-50"
                      />
                    )}
                    <a
                      href={receiptPreviewUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-700 hover:underline"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      <span>Abrir arquivo original em nova guia</span>
                    </a>
                  </div>
                )}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <Button
                variant="outline"
                onClick={() => {
                  const target = detailExpense;
                  setDetailExpense(null);
                  onEditExpense(target);
                }}
              >
                Editar lançamento
              </Button>
              <Button variant="primary" onClick={() => setDetailExpense(null)}>
                Fechar
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Diálogo de Confirmação de Exclusão */}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={confirmDelete}
        title="Excluir despesa"
        description={
          deleteTarget
            ? `Tem certeza que deseja excluir "${deleteTarget.description}" no valor de ${formatCentsToBRL(deleteTarget.amount_cents)}? Os saldos de acerto serão recalculados imediatamente.`
            : ''
        }
        confirmLabel="Excluir despesa"
        danger
        loading={deleting}
      />
    </div>
  );
}
