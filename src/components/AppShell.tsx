import React, { useState } from 'react';
import {
  BarChart3,
  Camera,
  Check,
  Copy,
  LayoutDashboard,
  ListOrdered,
  LogOut,
  PlusCircle,
  Users,
} from 'lucide-react';
import type { Family, FamilyMember } from '../types/domain';
import { cn } from '../lib/utils';

export type AppSection = 'dashboard' | 'new-expense' | 'scanner' | 'expenses' | 'reports';

interface AppShellProps {
  activeSection: AppSection;
  onSelectSection: (section: AppSection) => void;
  family: Family;
  members: FamilyMember[];
  currentUserEmail: string;
  onSignOut: () => Promise<void>;
  children: React.ReactNode;
}

const NAV_ITEMS: { id: AppSection; label: string; shortLabel: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'dashboard', label: 'Visão Geral', shortLabel: 'Início', icon: LayoutDashboard },
  { id: 'new-expense', label: 'Nova Despesa', shortLabel: 'Nova', icon: PlusCircle },
  { id: 'scanner', label: 'Ler Comprovante', shortLabel: 'Foto/IA', icon: Camera },
  { id: 'expenses', label: 'Lançamentos', shortLabel: 'Extrato', icon: ListOrdered },
  { id: 'reports', label: 'Relatórios', shortLabel: 'Relatórios', icon: BarChart3 },
];

export function AppShell({
  activeSection,
  onSelectSection,
  family,
  members,
  currentUserEmail,
  onSignOut,
  children,
}: AppShellProps) {
  const [copiedCode, setCopiedCode] = useState(false);

  async function handleCopyInvite() {
    try {
      await navigator.clipboard.writeText(family.invite_code);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 2000);
    } catch {
      // Silencioso caso clipboard não esteja disponível
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 flex">
      {/* Sidebar Desktop (256px) */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 bg-slate-900 text-slate-100 border-r border-slate-800">
        <div className="h-16 px-5 flex items-center gap-3 border-b border-slate-800">
          <div className="h-8 w-8 rounded-lg bg-emerald-500 text-slate-950 flex items-center justify-center font-display font-bold text-sm shrink-0">
            C
          </div>
          <span className="font-display text-base font-semibold tracking-tight text-white truncate">
            CasaEmDia
          </span>
        </div>

        <nav className="flex-1 px-3 py-5 space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectSection(item.id)}
                className={cn(
                  'w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer whitespace-nowrap',
                  active
                    ? 'bg-slate-800 text-white'
                    : 'text-slate-300 hover:bg-slate-800/60 hover:text-white'
                )}
              >
                <Icon className={cn('h-4 w-4 shrink-0', active ? 'text-emerald-400' : 'text-slate-400')} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Bloco da Família e Convite */}
        <div className="p-4 border-t border-slate-800 space-y-3">
          <div className="rounded-lg bg-slate-800/70 p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-300 truncate">
                {family.name}
              </span>
              <Users className="h-3.5 w-3.5 text-slate-400 shrink-0" />
            </div>

            <div className="text-xs text-slate-400 space-y-0.5">
              {members.map((m) => (
                <div key={m.id} className="truncate text-slate-200">
                  {m.display_name}
                </div>
              ))}
            </div>

            {members.length < 2 && (
              <div className="pt-2 border-t border-slate-700/80 space-y-1">
                <span className="text-[11px] text-amber-300 block">
                  Aguardando 2ª pessoa (código):
                </span>
                <button
                  type="button"
                  onClick={handleCopyInvite}
                  className="w-full flex items-center justify-between rounded bg-slate-900 px-2.5 py-1.5 text-xs font-mono text-emerald-400 hover:bg-slate-950 cursor-pointer"
                >
                  <span>{family.invite_code}</span>
                  {copiedCode ? (
                    <Check className="h-3.5 w-3.5" />
                  ) : (
                    <Copy className="h-3.5 w-3.5 text-slate-400" />
                  )}
                </button>
              </div>
            )}
          </div>

          <div className="flex items-center justify-between gap-2 px-1">
            <span className="text-xs text-slate-400 truncate" title={currentUserEmail}>
              {currentUserEmail}
            </span>
            <button
              type="button"
              onClick={onSignOut}
              aria-label="Sair da conta"
              className="h-8 w-8 inline-flex items-center justify-center rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer shrink-0"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Área Principal */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        {/* Topbar Mobile */}
        <header className="lg:hidden sticky top-0 z-30 h-14 bg-white border-b border-slate-200 px-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <div className="h-7 w-7 rounded-md bg-slate-900 text-white flex items-center justify-center font-display font-bold text-xs shrink-0">
              C
            </div>
            <span className="font-display font-semibold text-sm text-slate-900 truncate">
              {family.name}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {members.length < 2 && (
              <button
                type="button"
                onClick={handleCopyInvite}
                className="px-2.5 py-1 rounded bg-slate-100 text-xs font-mono text-slate-800"
              >
                {copiedCode ? 'Copiado!' : `Convite: ${family.invite_code}`}
              </button>
            )}
            <button
              type="button"
              onClick={onSignOut}
              aria-label="Sair"
              className="h-9 w-9 inline-flex items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 pb-24 lg:pb-10 max-w-7xl w-full mx-auto">
          {children}
        </main>

        {/* Navegação Inferior Mobile */}
        <nav className="lg:hidden fixed bottom-0 inset-x-0 z-30 h-16 bg-white border-t border-slate-200 grid grid-cols-5">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectSection(item.id)}
                className={cn(
                  'flex flex-col items-center justify-center gap-1 text-[11px] font-medium cursor-pointer',
                  active ? 'text-slate-900' : 'text-slate-500'
                )}
              >
                <Icon className={cn('h-5 w-5', active ? 'text-emerald-600' : 'text-slate-400')} />
                <span className="truncate max-w-full px-1">{item.shortLabel}</span>
              </button>
            );
          })}
        </nav>
      </div>
    </div>
  );
}
