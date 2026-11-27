import { useMemo } from 'react';
import {
  ArrowRightLeft,
  CheckCircle2,
  Home,
  Plus,
  Receipt,
  User,
  Wallet,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  calculateMonthlySummaryAndSettlement,
  formatCentsToBRL,
  formatDateBR,
  getYearMonthFromDate,
} from '../lib/finance';
import type {
  Category,
  Expense,
  FamilyMember,
  Settlement,
} from '../types/domain';
import { Button, Card, Select } from './ui/Primitives';

interface DashboardViewProps {
  expenses: Expense[];
  members: FamilyMember[];
  categories: Category[];
  settlements: Settlement[];
  selectedMonth: number;
  selectedYear: number;
  onChangeMonth: (month: number) => void;
  onChangeYear: (year: number) => void;
  onNewExpense: () => void;
  onOpenScanner: () => void;
  onEditExpense: (expense: Expense) => void;
  onRecordSettlement: (params: {
    fromMemberId: string;
    toMemberId: string;
    amountCents: number;
  }) => Promise<void>;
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

export function DashboardView({
  expenses,
  members,
  categories,
  settlements,
  selectedMonth,
  selectedYear,
  onChangeMonth,
  onChangeYear,
  onNewExpense,
  onOpenScanner,
  onEditExpense,
  onRecordSettlement,
}: DashboardViewProps) {
  const summary = useMemo(
    () =>
      calculateMonthlySummaryAndSettlement(
        expenses,
        members,
        selectedYear,
        selectedMonth
      ),
    [expenses, members, selectedYear, selectedMonth]
  );

  const monthExpenses = useMemo(() => {
    return expenses.filter((e) => {
      const ym = getYearMonthFromDate(e.purchase_date);
      return ym !== null && ym.year === selectedYear && ym.month === selectedMonth;
    });
  }, [expenses, selectedYear, selectedMonth]);

  const categoryChartData = useMemo(() => {
    const totals = new Map<string, { name: string; color: string; cents: number }>();

    for (const exp of monthExpenses) {
      const cat = categories.find((c) => c.id === exp.category_id);
      const key = cat?.id ?? 'uncategorized';
      const current = totals.get(key) ?? {
        name: cat?.name ?? 'Outros',
        color: cat?.color ?? '#64748B',
        cents: 0,
      };
      current.cents += exp.amount_cents;
      totals.set(key, current);
    }

    return Array.from(totals.values())
      .sort((a, b) => b.cents - a.cents)
      .slice(0, 7)
      .map((item) => ({
        name: item.name,
        color: item.color,
        valor: Number((item.cents / 100).toFixed(2)),
        cents: item.cents,
      }));
  }, [monthExpenses, categories]);

  const monthlyEvolutionData = useMemo(() => {
    const points: { label: string; casa: number; pessoal: number }[] = [];
    for (let offset = 5; offset >= 0; offset--) {
      const d = new Date(selectedYear, selectedMonth - 1 - offset, 1);
      const y = d.getFullYear();
      const m = d.getMonth() + 1;
      const calc = calculateMonthlySummaryAndSettlement(expenses, members, y, m);
      points.push({
        label: `${MONTH_NAMES[m - 1].slice(0, 3)}/${String(y).slice(2)}`,
        casa: Number((calc.totalHouseCents / 100).toFixed(2)),
        pessoal: Number((calc.totalPersonalCents / 100).toFixed(2)),
      });
    }
    return points;
  }, [expenses, members, selectedYear, selectedMonth]);

  const isMonthSettled = useMemo(() => {
    if (!summary.transfer) return false;
    return settlements.some(
      (s) =>
        s.reference_year === selectedYear &&
        s.reference_month === selectedMonth &&
        s.status === 'settled' &&
        s.amount_cents === summary.transfer?.amountCents
    );
  }, [settlements, selectedYear, selectedMonth, summary.transfer]);

  const yearOptions = useMemo(() => {
    const current = new Date().getFullYear();
    const years = new Set<number>([current - 1, current, current + 1, selectedYear]);
    for (const exp of expenses) {
      const ym = getYearMonthFromDate(exp.purchase_date);
      if (ym) years.add(ym.year);
    }
    return Array.from(years).sort((a, b) => b - a);
  }, [expenses, selectedYear]);

  return (
    <div className="space-y-6">
      {/* Cabeçalho e Filtro de Competência */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            Resumo de {MONTH_NAMES[selectedMonth - 1]} de {selectedYear}
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Visão consolidada por data da compra (competência mensal)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="w-36">
            <Select
              aria-label="Mês de referência"
              value={selectedMonth}
              onChange={(e) => onChangeMonth(Number(e.target.value))}
            >
              {MONTH_NAMES.map((name, idx) => (
                <option key={name} value={idx + 1}>
                  {name}
                </option>
              ))}
            </Select>
          </div>
          <div className="w-28">
            <Select
              aria-label="Ano de referência"
              value={selectedYear}
              onChange={(e) => onChangeYear(Number(e.target.value))}
            >
              {yearOptions.map((yr) => (
                <option key={yr} value={yr}>
                  {yr}
                </option>
              ))}
            </Select>
          </div>
          <Button variant="outline" onClick={onOpenScanner}>
            <Receipt className="h-4 w-4" />
            <span>Ler comprovante</span>
          </Button>
          <Button variant="secondary" onClick={onNewExpense}>
            <Plus className="h-4 w-4" />
            <span>Nova despesa</span>
          </Button>
        </div>
      </div>

      {/* Faixa de 4 KPIs Principais */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <Card className="p-5 space-y-2">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Total do mês</span>
            <Wallet className="h-4 w-4 text-slate-400" />
          </div>
          <p className="text-2xl font-bold text-slate-900 font-mono-num">
            {formatCentsToBRL(summary.totalMonthCents)}
          </p>
          <p className="text-xs text-slate-500">
            {monthExpenses.length} {monthExpenses.length === 1 ? 'lançamento' : 'lançamentos'} no período
          </p>
        </Card>

        <Card className="p-5 space-y-2">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Despesas da casa</span>
            <Home className="h-4 w-4 text-blue-700" />
          </div>
          <p className="text-2xl font-bold text-slate-900 font-mono-num">
            {formatCentsToBRL(summary.totalHouseCents)}
          </p>
          <p className="text-xs text-slate-500 font-mono-num">
            Compartilhadas: {formatCentsToBRL(summary.sharedHouseCents)}
          </p>
        </Card>

        <Card className="p-5 space-y-2">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Despesas pessoais</span>
            <User className="h-4 w-4 text-slate-500" />
          </div>
          <p className="text-2xl font-bold text-slate-900 font-mono-num">
            {formatCentsToBRL(summary.totalPersonalCents)}
          </p>
          <p className="text-xs text-slate-500">
            Fora da divisão compartilhada
          </p>
        </Card>

        <Card className="p-5 space-y-2">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Acerto do casal</span>
            <ArrowRightLeft className="h-4 w-4 text-emerald-600" />
          </div>
          {summary.transfer ? (
            <>
              <p className="text-2xl font-bold text-emerald-700 font-mono-num">
                {formatCentsToBRL(summary.transfer.amountCents)}
              </p>
              <p className="text-xs text-slate-700 font-medium">
                {summary.transfer.fromMemberName} repassa para {summary.transfer.toMemberName}
              </p>
            </>
          ) : (
            <>
              <p className="text-2xl font-bold text-slate-900 font-mono-num">
                R$ 0,00
              </p>
              <p className="text-xs text-emerald-700 font-medium">
                Contas equilibradas neste mês
              </p>
            </>
          )}
        </Card>
      </div>

      {/* Banner de Acerto Detalhado */}
      {summary.transfer && (
        <Card className="p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 bg-slate-900 text-white border-slate-900">
          <div className="space-y-1">
            <p className="text-xs font-medium text-emerald-400">
              Acerto líquido das despesas compartilhadas
            </p>
            <p className="text-base sm:text-lg font-semibold">
              {summary.transfer.fromMemberName} deve repassar{' '}
              <span className="font-mono-num text-emerald-400">
                {formatCentsToBRL(summary.transfer.amountCents)}
              </span>{' '}
              para {summary.transfer.toMemberName}
            </p>
          </div>
          {isMonthSettled ? (
            <div className="inline-flex items-center gap-2 text-sm font-medium text-emerald-400 shrink-0">
              <CheckCircle2 className="h-4 w-4" />
              <span>Acerto registrado como quitado</span>
            </div>
          ) : (
            <Button
              variant="secondary"
              onClick={() =>
                summary.transfer &&
                onRecordSettlement({
                  fromMemberId: summary.transfer.fromMemberId,
                  toMemberId: summary.transfer.toMemberId,
                  amountCents: summary.transfer.amountCents,
                })
              }
            >
              <CheckCircle2 className="h-4 w-4" />
              <span>Registrar acerto quitado</span>
            </Button>
          )}
        </Card>
      )}

      {/* Balanço por Integrante */}
      <Card className="overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-100">
          <h2 className="text-base font-semibold text-slate-900">
            Comparativo por integrante
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Quanto cada pessoa gastou no total, pagou na casa compartilhada e deveria assumir
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-100 text-xs text-slate-500 bg-slate-50/70">
                <th className="text-left font-medium px-6 py-3">Integrante</th>
                <th className="text-right font-medium px-4 py-3">Total gasto</th>
                <th className="text-right font-medium px-4 py-3">Gastos pessoais</th>
                <th className="text-right font-medium px-4 py-3">Pagou (compartilhado)</th>
                <th className="text-right font-medium px-4 py-3">Deveria pagar</th>
                <th className="text-right font-medium px-6 py-3">Saldo de acerto</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {summary.memberSummaries.map((item) => (
                <tr key={item.memberId} className="hover:bg-slate-50/60 transition-colors">
                  <td className="px-6 py-3.5 font-medium text-slate-900">
                    {item.displayName}
                  </td>
                  <td className="px-4 py-3.5 text-right font-mono-num text-slate-700">
                    {formatCentsToBRL(item.totalSpentOverallCents)}
                  </td>
                  <td className="px-4 py-3.5 text-right font-mono-num text-slate-600">
                    {formatCentsToBRL(item.personalExpensesCents)}
                  </td>
                  <td className="px-4 py-3.5 text-right font-mono-num text-slate-900 font-medium">
                    {formatCentsToBRL(item.sharedPaidCents)}
                  </td>
                  <td className="px-4 py-3.5 text-right font-mono-num text-slate-700">
                    {formatCentsToBRL(item.sharedResponsibilityCents)}
                  </td>
                  <td className="px-6 py-3.5 text-right font-mono-num font-semibold">
                    {item.netBalanceCents > 0 ? (
                      <span className="text-emerald-700">
                        Recebe {formatCentsToBRL(item.netBalanceCents)}
                      </span>
                    ) : item.netBalanceCents < 0 ? (
                      <span className="text-red-600">
                        Paga {formatCentsToBRL(Math.abs(item.netBalanceCents))}
                      </span>
                    ) : (
                      <span className="text-slate-500">Quitado</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Gráficos Recharts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card className="p-6 space-y-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Despesas por categoria
            </h2>
            <p className="text-xs text-slate-500">
              Distribuição dos gastos em {MONTH_NAMES[selectedMonth - 1]}
            </p>
          </div>
          {categoryChartData.length === 0 ? (
            <div className="h-64 flex flex-col items-center justify-center text-center text-sm text-slate-500">
              <p>Nenhuma despesa registrada neste mês ainda.</p>
              <Button variant="outline" size="sm" className="mt-3" onClick={onNewExpense}>
                Cadastrar primeira despesa
              </Button>
            </div>
          ) : (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={categoryChartData}
                  layout="vertical"
                  margin={{ top: 4, right: 20, left: 10, bottom: 4 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" horizontal={false} />
                  <XAxis
                    type="number"
                    tickFormatter={(v) => `R$ ${v}`}
                    tick={{ fontSize: 11, fill: '#64748B' }}
                  />
                  <YAxis
                    type="category"
                    dataKey="name"
                    width={105}
                    tick={{ fontSize: 12, fill: '#0F172A' }}
                  />
                  <Tooltip
                    formatter={(val: any) => [
                      formatCentsToBRL(Math.round(Number(val) * 100)),
                      'Total',
                    ]}
                    contentStyle={{
                      borderRadius: '8px',
                      border: '1px solid #E2E8F0',
                      fontSize: '12px',
                    }}
                  />
                  <Bar dataKey="valor" radius={[0, 6, 6, 0]} barSize={20}>
                    {categoryChartData.map((entry) => (
                      <Cell key={entry.name} fill={entry.color} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </Card>

        <Card className="p-6 space-y-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Evolução mensal (últimos 6 meses)
            </h2>
            <p className="text-xs text-slate-500">
              Comparação entre despesas da casa e despesas pessoais
            </p>
          </div>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={monthlyEvolutionData}
                margin={{ top: 4, right: 16, left: 0, bottom: 4 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 12, fill: '#475569' }} />
                <YAxis
                  tickFormatter={(v) => `R$ ${v}`}
                  tick={{ fontSize: 11, fill: '#64748B' }}
                />
                <Tooltip
                  formatter={(val: any, name: any) => [
                    formatCentsToBRL(Math.round(Number(val) * 100)),
                    name === 'casa' ? 'Despesas da casa' : 'Despesas pessoais',
                  ]}
                  contentStyle={{
                    borderRadius: '8px',
                    border: '1px solid #E2E8F0',
                    fontSize: '12px',
                  }}
                />
                <Bar dataKey="casa" name="casa" fill="#1E3A8A" radius={[4, 4, 0, 0]} />
                <Bar dataKey="pessoal" name="pessoal" fill="#16A34A" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
      </div>

      {/* Últimas Despesas */}
      <Card className="overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Últimas despesas do período
            </h2>
            <p className="text-xs text-slate-500">
              Clique em um lançamento para visualizar ou editar
            </p>
          </div>
        </div>

        {monthExpenses.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            Nenhum lançamento cadastrado para {MONTH_NAMES[selectedMonth - 1]} de {selectedYear}.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {monthExpenses.slice(0, 6).map((exp) => {
              const cat = categories.find((c) => c.id === exp.category_id);
              const payer = members.find((m) => m.id === exp.paid_by_member_id);
              return (
                <button
                  key={exp.id}
                  type="button"
                  onClick={() => onEditExpense(exp)}
                  className="w-full px-6 py-3.5 flex items-center justify-between gap-4 text-left hover:bg-slate-50 transition-colors cursor-pointer"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-900 truncate">
                      {exp.description}
                    </p>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {cat?.name ?? 'Outros'} · {formatDateBR(exp.purchase_date)} · Pago por{' '}
                      {payer?.display_name ?? 'Integrante'} ·{' '}
                      {exp.expense_type === 'personal'
                        ? 'Pessoal'
                        : exp.is_shared
                          ? 'Casa (compartilhada)'
                          : 'Casa (individual)'}
                    </p>
                  </div>
                  <span className="font-mono-num text-sm font-semibold text-slate-900 shrink-0">
                    {formatCentsToBRL(exp.amount_cents)}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </Card>
    </div>
  );
}
