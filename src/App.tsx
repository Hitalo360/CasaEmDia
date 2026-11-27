import { useCallback, useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { isSupabaseConfigured, supabase } from './lib/supabaseClient';
import { extractErrorMessage } from './lib/utils';
import type {
  Category,
  Expense,
  Family,
  FamilyMember,
  ReceiptRecord,
  Settlement,
} from './types/domain';
import { SupabaseConfigGuide } from './components/SupabaseConfigGuide';
import { AuthScreen } from './components/AuthScreen';
import { FamilyOnboarding } from './components/FamilyOnboarding';
import { AppShell, type AppSection } from './components/AppShell';
import { DashboardView } from './components/DashboardView';
import { ExpenseForm } from './components/ExpenseForm';
import { ReceiptScannerView } from './components/ReceiptScannerView';
import { ExpensesListView } from './components/ExpensesListView';
import { ReportsView } from './components/ReportsView';
import { Card, Modal } from './components/ui/Primitives';

export default function App() {
  const now = new Date();
  const [session, setSession] = useState<Session | null>(null);
  const [authReady, setAuthReady] = useState(false);

  const [family, setFamily] = useState<Family | null>(null);
  const [members, setMembers] = useState<FamilyMember[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [receipts, setReceipts] = useState<ReceiptRecord[]>([]);
  const [settlements, setSettlements] = useState<Settlement[]>([]);
  const [loadingData, setLoadingData] = useState(false);
  const [dataError, setDataError] = useState<string | null>(null);

  const [activeSection, setActiveSection] = useState<AppSection>('dashboard');
  const [selectedMonth, setSelectedMonth] = useState<number>(now.getMonth() + 1);
  const [selectedYear, setSelectedYear] = useState<number>(now.getFullYear());
  const [editingExpense, setEditingExpense] = useState<Expense | null>(null);

  useEffect(() => {
    if (!supabase) {
      setAuthReady(true);
      return;
    }

    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session ?? null);
      setAuthReady(true);
    });

    const { data: listener } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession ?? null);
    });

    return () => {
      listener.subscription.unsubscribe();
    };
  }, []);

  const loadFamilyWorkspace = useCallback(async () => {
    if (!supabase || !session?.user) return;
    setLoadingData(true);
    setDataError(null);

    try {
      const { data: myMembership, error: memErr } = await supabase
        .from('family_members')
        .select('*')
        .eq('user_id', session.user.id)
        .maybeSingle();

      if (memErr) throw memErr;

      if (!myMembership) {
        setFamily(null);
        setMembers([]);
        setExpenses([]);
        setReceipts([]);
        setSettlements([]);
        return;
      }

      const familyId = myMembership.family_id;

      const [
        { data: familyData, error: famErr },
        { data: membersData, error: membersErr },
        { data: catsData, error: catsErr },
        { data: expensesData, error: expErr },
        { data: receiptsData, error: recErr },
        { data: settlementsData, error: setErr },
      ] = await Promise.all([
        supabase.from('families').select('*').eq('id', familyId).single(),
        supabase
          .from('family_members')
          .select('*')
          .eq('family_id', familyId)
          .order('joined_at', { ascending: true }),
        supabase
          .from('categories')
          .select('*')
          .or(`family_id.is.null,family_id.eq.${familyId}`)
          .order('is_default', { ascending: false })
          .order('name', { ascending: true }),
        supabase
          .from('expenses')
          .select('*, expense_splits(*), receipts(*)')
          .eq('family_id', familyId)
          .order('purchase_date', { ascending: false })
          .order('created_at', { ascending: false }),
        supabase
          .from('receipts')
          .select('*')
          .eq('family_id', familyId)
          .order('created_at', { ascending: false }),
        supabase
          .from('settlements')
          .select('*')
          .eq('family_id', familyId)
          .order('reference_year', { ascending: false })
          .order('reference_month', { ascending: false }),
      ]);

      if (famErr) throw famErr;
      if (membersErr) throw membersErr;
      if (catsErr) throw catsErr;
      if (expErr) throw expErr;
      if (recErr) throw recErr;
      if (setErr) throw setErr;

      setFamily(familyData as Family);
      setMembers((membersData as FamilyMember[]) ?? []);
      setCategories((catsData as Category[]) ?? []);
      setExpenses((expensesData as Expense[]) ?? []);
      setReceipts((receiptsData as ReceiptRecord[]) ?? []);
      setSettlements((settlementsData as Settlement[]) ?? []);
    } catch (err) {
      setDataError(
        extractErrorMessage(err, 'Erro ao carregar os dados da família.')
      );
    } finally {
      setLoadingData(false);
    }
  }, [session?.user]);

  useEffect(() => {
    if (session?.user) {
      loadFamilyWorkspace();
    } else {
      setFamily(null);
      setMembers([]);
      setExpenses([]);
      setReceipts([]);
      setSettlements([]);
    }
  }, [session?.user, loadFamilyWorkspace]);

  async function handleRecordSettlement(params: {
    fromMemberId: string;
    toMemberId: string;
    amountCents: number;
  }) {
    if (!supabase || !family || !session?.user) return;
    const { error } = await supabase.from('settlements').insert({
      family_id: family.id,
      reference_year: selectedYear,
      reference_month: selectedMonth,
      from_member_id: params.fromMemberId,
      to_member_id: params.toMemberId,
      amount_cents: params.amountCents,
      status: 'settled',
      created_by: session.user.id,
      settled_at: new Date().toISOString(),
    });
    if (error) {
      setDataError(error.message);
      return;
    }
    await loadFamilyWorkspace();
  }

  async function handleDeleteSettlement(settlementId: string) {
    if (!supabase || !family) return;
    const { error } = await supabase
      .from('settlements')
      .delete()
      .eq('id', settlementId)
      .eq('family_id', family.id);
    if (error) {
      setDataError(error.message);
      return;
    }
    await loadFamilyWorkspace();
  }

  async function handleSignOut() {
    if (!supabase) return;
    await supabase.auth.signOut();
  }

  if (!isSupabaseConfigured) {
    return <SupabaseConfigGuide />;
  }

  if (!authReady) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center text-sm text-slate-500">
        Verificando sessão...
      </div>
    );
  }

  if (!session?.user) {
    return <AuthScreen />;
  }

  if (loadingData && !family) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center text-sm text-slate-500">
        Carregando ambiente financeiro da família...
      </div>
    );
  }

  if (!family) {
    const fallbackName =
      (session.user.user_metadata?.full_name as string | undefined) ||
      session.user.email?.split('@')[0] ||
      'Integrante';

    return (
      <FamilyOnboarding
        defaultDisplayName={fallbackName}
        userEmail={session.user.email || ''}
        onCompleted={loadFamilyWorkspace}
      />
    );
  }

  return (
    <AppShell
      activeSection={activeSection}
      onSelectSection={setActiveSection}
      family={family}
      members={members}
      currentUserEmail={session.user.email || ''}
      onSignOut={handleSignOut}
    >
      {dataError && (
        <div className="mb-5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {dataError}
        </div>
      )}

      {activeSection === 'dashboard' && (
        <DashboardView
          expenses={expenses}
          members={members}
          categories={categories}
          settlements={settlements}
          selectedMonth={selectedMonth}
          selectedYear={selectedYear}
          onChangeMonth={setSelectedMonth}
          onChangeYear={setSelectedYear}
          onNewExpense={() => setActiveSection('new-expense')}
          onOpenScanner={() => setActiveSection('scanner')}
          onEditExpense={setEditingExpense}
          onRecordSettlement={handleRecordSettlement}
        />
      )}

      {activeSection === 'new-expense' && (
        <div className="max-w-2xl space-y-6">
          <div>
            <h1 className="text-2xl font-bold text-slate-900">
              Nova Despesa Manual
            </h1>
            <p className="text-sm text-slate-500 mt-0.5">
              Registre despesas da casa ou pessoais mesmo sem comprovante
            </p>
          </div>
          <Card className="p-6 sm:p-8">
            <ExpenseForm
              familyId={family.id}
              userId={session.user.id}
              members={members}
              categories={categories}
              existingExpenses={expenses}
              existingReceipts={receipts}
              onSaved={async () => {
                await loadFamilyWorkspace();
                setActiveSection('dashboard');
              }}
              onCancel={() => setActiveSection('dashboard')}
            />
          </Card>
        </div>
      )}

      {activeSection === 'scanner' && (
        <ReceiptScannerView
          familyId={family.id}
          userId={session.user.id}
          members={members}
          categories={categories}
          existingExpenses={expenses}
          existingReceipts={receipts}
          onExpenseCreated={loadFamilyWorkspace}
        />
      )}

      {activeSection === 'expenses' && (
        <ExpensesListView
          familyId={family.id}
          expenses={expenses}
          members={members}
          categories={categories}
          onEditExpense={setEditingExpense}
          onRefresh={loadFamilyWorkspace}
        />
      )}

      {activeSection === 'reports' && (
        <ReportsView
          expenses={expenses}
          members={members}
          categories={categories}
          settlements={settlements}
          selectedMonth={selectedMonth}
          selectedYear={selectedYear}
          onChangeMonth={setSelectedMonth}
          onChangeYear={setSelectedYear}
          onRecordSettlement={handleRecordSettlement}
          onDeleteSettlement={handleDeleteSettlement}
        />
      )}

      <Modal
        open={Boolean(editingExpense)}
        onClose={() => setEditingExpense(null)}
        title="Editar Despesa"
        subtitle="Qualquer alteração recalcula automaticamente os saldos do mês"
      >
        {editingExpense && (
          <ExpenseForm
            key={editingExpense.id}
            familyId={family.id}
            userId={session.user.id}
            members={members}
            categories={categories}
            existingExpenses={expenses}
            existingReceipts={receipts}
            initialExpense={editingExpense}
            onSaved={async () => {
              setEditingExpense(null);
              await loadFamilyWorkspace();
            }}
            onCancel={() => setEditingExpense(null)}
          />
        )}
      </Modal>
    </AppShell>
  );
}
