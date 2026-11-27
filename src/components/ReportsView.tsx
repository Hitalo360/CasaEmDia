import { useMemo, useState } from 'react';
import { CheckCircle2, Trash2 } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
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

interface ReportsViewProps {
  expenses: Expense[];
  members: FamilyMember[];
  categories: Category[];
  settlements: Settlement[];
  selectedMonth: number;
  selectedYear: number;
  onChangeMonth: (month: number) => void;
  onChangeYear: (year: number) => void;
  onRecordSettlement: (params: {
    fromMemberId: string;
    toMemberId: string;
    amountCents: number;
  }) => Promise<void>;
  onDeleteSettlement: (settlementId: string) => Promise<void>;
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

export function ReportsView({
  expenses,
  members,
  categories,
  settlements,
  selectedMonth,
  selectedYear,
  onChangeMonth,
  onChangeYear,
  onRecordSettlement,
  onDeleteSettlement,
}: ReportsViewProps) {
  const [comparisonWindow, setComparisonWindow] = useState<6 | 12>(6);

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

  const monthExpenses = useMemo(
    () =>
      expenses.filter((e) => {
        const ym = getYearMonthFromDate(e.purchase_date);
        return ym !== null && ym.year === selectedYear && ym.month === selectedMonth;
      }),
    [expenses, selectedYear, selectedMonth]
  );

  const categoryRows = useMemo(() => {
    const map = new Map<string, { name: string; color: string; cents: number; count: number }>();
    for (const exp of monthExpenses) {
      const cat = categories.find((c) => c.id === exp.category_id);
      const id = cat?.id ?? 'outros';
      const entry = map.get(id) ?? {
        name: cat?.name ?? 'Outros',
        color: cat?.color ?? '#64748B',
        cents: 0,
        count: 0,
      };
      entry.cents += exp.amount_cents;
      entry.count += 1;
      map.set(id, entry);
    }
    return Array.from(map.values()).sort((a, b) => b.cents - a.cents);
  }, [monthExpenses, categories]);

  const monthComparisonData = useMemo(() => {
    const rows: {
      mes: string;
      total: number;
      casa: number;
      pessoal: number;
    }[] = [];

    for (let i = comparisonWindow - 1; i >= 0; i--) {
      const d = new Date(selectedYear, selectedMonth - 1 - i, 1);
      const y = d.getFullYear();
      const m = d.getMonth() + 1;
      const calc = calculateMonthlySummaryAndSettlement(expenses, members, y, m);
      rows.push({
        mes: `${MONTH_NAMES[m - 1].slice(0, 3)}/${String(y).slice(2)}`,
        total: Number((calc.totalMonthCents / 100).toFixed(2)),
        casa: Number((calc.totalHouseCents / 100).toFixed(2)),
        pessoal: Number((calc.totalPersonalCents / 100).toFixed(2)),
      });
    }
    return rows;
  }, [expenses, members, selectedYear, selectedMonth, comparisonWindow]);

  const memberComparisonData = useMemo(
    () =>
      summary.memberSummaries.map((m) => ({
        pessoa: m.displayName,
        pagoCompartilhado: Number((m.sharedPaidCents / 100).toFixed(2)),
        responsabilidade: Number((m.sharedResponsibilityCents / 100).toFixed(2)),
        pessoal: Number((m.personalExpensesCents / 100).toFixed(2)),
      })),
    [summary]
  );

  const yearOptions = useMemo(() => {
    const current = new Date().getFullYear();
    const set = new Set<number>([current - 1, current, current + 1, selectedYear]);
    for (const exp of expenses) {
      const ym = getYearMonthFromDate(exp.purchase_date);
      if (ym) set.add(ym.year);
    }
    return Array.from(set).sort((a, b) => b - a);
  }, [expenses, selectedYear]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            Relatórios Mensais
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Análise detalhada de {MONTH_NAMES[selectedMonth - 1]} de {selectedYear} e comparativo histórico
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="w-36">
            <Select
              aria-label="Mês do relatório"
              value={selectedMonth}
              onChange={(e) => onChangeMonth(Number(e.target.value))}
            >
              {MONTH_NAMES.map((name, i) => (
                <option key={name} value={i + 1}>
                  {name}
                </option>
              ))}
            </Select>
          </div>
          <div className="w-28">
            <Select
              aria-label="Ano do relatório"
              value={selectedYear}
              onChange={(e) => onChangeYear(Number(e.target.value))}
            >
              {yearOptions.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </Select>
          </div>
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            <button
              type="button"
              onClick={() => setComparisonWindow(6)}
              className={`px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer ${
                comparisonWindow === 6
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600'
              }`}
            >
              6 meses
            </button>
            <button
              type="button"
              onClick={() => setComparisonWindow(12)}
              className={`px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer ${
                comparisonWindow === 12
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600'
              }`}
            >
              12 meses
            </button>
          </div>
        </div>
      </div>

      {/* Síntese do Mês */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Card className="p-5">
          <span className="text-xs font-medium text-slate-500">Total de gastos no mês</span>
          <p className="text-2xl font-bold text-slate-900 font-mono-num mt-1">
            {formatCentsToBRL(summary.totalMonthCents)}
          </p>
        </Card>
        <Card className="p-5">
          <span className="text-xs font-medium text-slate-500">Total de despesas da casa</span>
          <p className="text-2xl font-bold text-blue-800 font-mono-num mt-1">
            {formatCentsToBRL(summary.totalHouseCents)}
          </p>
        </Card>
        <Card className="p-5">
          <span className="text-xs font-medium text-slate-500">Total de despesas pessoais</span>
          <p className="text-2xl font-bold text-emerald-700 font-mono-num mt-1">
            {formatCentsToBRL(summary.totalPersonalCents)}
          </p>
        </Card>
      </div>

      {/* Comparação entre Meses e Gastos por Pessoa */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card className="p-6 space-y-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Comparação entre meses ({comparisonWindow} meses)
            </h2>
            <p className="text-xs text-slate-500">
              Despesas da casa versus despesas pessoais por competência
            </p>
          </div>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={monthComparisonData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis dataKey="mes" tick={{ fontSize: 11, fill: '#475569' }} />
                <YAxis tickFormatter={(v) => `R$ ${v}`} tick={{ fontSize: 11, fill: '#64748B' }} />
                <Tooltip
                  formatter={(val: any, name: any) => [
                    formatCentsToBRL(Math.round(Number(val) * 100)),
                    name === 'casa' ? 'Casa' : 'Pessoal',
                  ]}
                />
                <Legend
                  formatter={(value) => (value === 'casa' ? 'Casa' : 'Pessoal')}
                />
                <Bar dataKey="casa" fill="#1E3A8A" radius={[4, 4, 0, 0]} />
                <Bar dataKey="pessoal" fill="#16A34A" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card className="p-6 space-y-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Gastos e pagamentos por pessoa
            </h2>
            <p className="text-xs text-slate-500">
              Valores pagos na casa compartilhada, responsabilidade e gastos pessoais
            </p>
          </div>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={memberComparisonData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis dataKey="pessoa" tick={{ fontSize: 12, fill: '#0F172A' }} />
                <YAxis tickFormatter={(v) => `R$ ${v}`} tick={{ fontSize: 11, fill: '#64748B' }} />
                <Tooltip
                  formatter={(val: any, name: any) => [
                    formatCentsToBRL(Math.round(Number(val) * 100)),
                    name === 'pagoCompartilhado'
                      ? 'Pagou (casa)'
                      : name === 'responsabilidade'
                        ? 'Responsabilidade'
                        : 'Pessoal',
                  ]}
                />
                <Legend
                  formatter={(v) =>
                    v === 'pagoCompartilhado'
                      ? 'Pagou (casa)'
                      : v === 'responsabilidade'
                        ? 'Responsabilidade'
                        : 'Pessoal'
                  }
                />
                <Bar dataKey="pagoCompartilhado" fill="#0F172A" radius={[4, 4, 0, 0]} />
                <Bar dataKey="responsabilidade" fill="#2563EB" radius={[4, 4, 0, 0]} />
                <Bar dataKey="pessoal" fill="#16A34A" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
      </div>

      {/* Gastos por Categoria */}
      <Card className="overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-100">
          <h2 className="text-base font-semibold text-slate-900">
            Detalhamento por categoria ({MONTH_NAMES[selectedMonth - 1]})
          </h2>
        </div>
        {categoryRows.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            Sem despesas cadastradas neste período.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-100 bg-slate-50/70 text-xs text-slate-500">
                  <th className="text-left font-medium px-6 py-3">Categoria</th>
                  <th className="text-right font-medium px-4 py-3">Qtd.</th>
                  <th className="text-right font-medium px-4 py-3">% do mês</th>
                  <th className="text-right font-medium px-6 py-3">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {categoryRows.map((row) => {
                  const pct =
                    summary.totalMonthCents > 0
                      ? ((row.cents / summary.totalMonthCents) * 100).toFixed(1)
                      : '0.0';
                  return (
                    <tr key={row.name}>
                      <td className="px-6 py-3 font-medium text-slate-900">
                        {row.name}
                      </td>
                      <td className="px-4 py-3 text-right font-mono-num text-slate-600">
                        {row.count}
                      </td>
                      <td className="px-4 py-3 text-right font-mono-num text-slate-600">
                        {pct}%
                      </td>
                      <td className="px-6 py-3 text-right font-mono-num font-semibold text-slate-900">
                        {formatCentsToBRL(row.cents)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Histórico de Acertos */}
      <Card className="overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Histórico de acertos entre integrantes
            </h2>
            <p className="text-xs text-slate-500">
              Registros de quitação das diferenças mensais
            </p>
          </div>

          {summary.transfer && (
            <Button
              variant="secondary"
              size="sm"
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
              <span>
                Registrar acerto de {MONTH_NAMES[selectedMonth - 1]} ({formatCentsToBRL(summary.transfer.amountCents)})
              </span>
            </Button>
          )}
        </div>

        {settlements.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            Nenhum acerto quitado registrado até o momento.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-100 bg-slate-50/70 text-xs text-slate-500">
                  <th className="text-left font-medium px-6 py-3">Competência</th>
                  <th className="text-left font-medium px-4 py-3">Transferência</th>
                  <th className="text-left font-medium px-4 py-3">Data do registro</th>
                  <th className="text-right font-medium px-4 py-3">Valor</th>
                  <th className="text-right font-medium px-6 py-3">Ação</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {settlements.map((st) => {
                  const from = members.find((m) => m.id === st.from_member_id);
                  const to = members.find((m) => m.id === st.to_member_id);
                  return (
                    <tr key={st.id}>
                      <td className="px-6 py-3 font-medium text-slate-900">
                        {MONTH_NAMES[st.reference_month - 1]} / {st.reference_year}
                      </td>
                      <td className="px-4 py-3 text-slate-700">
                        {from?.display_name ?? 'Integrante'} → {to?.display_name ?? 'Integrante'}
                      </td>
                      <td className="px-4 py-3 font-mono-num text-slate-500">
                        {st.settled_at ? formatDateBR(st.settled_at.slice(0, 10)) : '—'}
                      </td>
                      <td className="px-4 py-3 text-right font-mono-num font-semibold text-emerald-700">
                        {formatCentsToBRL(st.amount_cents)}
                      </td>
                      <td className="px-6 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => onDeleteSettlement(st.id)}
                          aria-label="Remover registro de acerto"
                          className="h-8 w-8 inline-flex items-center justify-center rounded-md text-slate-400 hover:text-red-600 hover:bg-red-50 cursor-pointer"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
