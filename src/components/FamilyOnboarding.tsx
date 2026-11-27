import React, { useState } from 'react';
import { CheckCircle2, Home, LogOut, Users } from 'lucide-react';
import { createFamilyViaApiOrRpc, joinFamilyViaApiOrRpc } from '../lib/api';
import { supabase } from '../lib/supabaseClient';
import { extractErrorMessage } from '../lib/utils';
import { Button, Card, Input } from './ui/Primitives';

interface FamilyOnboardingProps {
  defaultDisplayName: string;
  userEmail: string;
  onCompleted: () => Promise<void>;
}

export function FamilyOnboarding({
  defaultDisplayName,
  userEmail,
  onCompleted,
}: FamilyOnboardingProps) {
  const [tab, setTab] = useState<'create' | 'join'>('create');
  const [familyName, setFamilyName] = useState('');
  const [inviteCode, setInviteCode] = useState('');
  const [displayName, setDisplayName] = useState(defaultDisplayName);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  async function handleCreateFamily(e: React.FormEvent) {
    e.preventDefault();
    if (!supabase) return;
    setError(null);
    setSuccessMessage(null);
    setLoading(true);

    try {
      const result = await createFamilyViaApiOrRpc({
        familyName: familyName.trim(),
        displayName: displayName.trim(),
      });
      setSuccessMessage(`Família "${result.familyName}" criada com sucesso! Carregando painel...`);
      await onCompleted();
    } catch (err) {
      setError(
        extractErrorMessage(err, 'Erro ao criar família. Verifique as permissões e tente novamente.')
      );
    } finally {
      setLoading(false);
    }
  }

  async function handleJoinFamily(e: React.FormEvent) {
    e.preventDefault();
    if (!supabase) return;
    setError(null);
    setSuccessMessage(null);
    setLoading(true);

    try {
      await joinFamilyViaApiOrRpc({
        inviteCode: inviteCode.trim().toUpperCase(),
        displayName: displayName.trim(),
      });
      setSuccessMessage('Vínculo realizado com sucesso! Carregando painel...');
      await onCompleted();
    } catch (err) {
      setError(
        extractErrorMessage(err, 'Código inválido ou família já completa.')
      );
    } finally {
      setLoading(false);
    }
  }

  async function handleSignOut() {
    if (!supabase) return;
    await supabase.auth.signOut();
  }

  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
      <div className="w-full max-w-lg space-y-5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="h-9 w-9 rounded-lg bg-slate-900 text-white flex items-center justify-center font-display font-bold">
              C
            </div>
            <div>
              <h1 className="font-display text-lg font-semibold text-slate-900">
                Configurar Família
              </h1>
              <p className="text-xs text-slate-500">{userEmail}</p>
            </div>
          </div>

          <Button variant="ghost" size="sm" onClick={handleSignOut}>
            <LogOut className="h-4 w-4" />
            <span>Sair</span>
          </Button>
        </div>

        <Card className="p-6 sm:p-8 space-y-6">
          <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-lg">
            <button
              type="button"
              onClick={() => {
                setTab('create');
                setError(null);
              }}
              className={`h-9 rounded-md text-sm font-medium transition-colors cursor-pointer ${
                tab === 'create'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Criar Nova Família
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('join');
                setError(null);
              }}
              className={`h-9 rounded-md text-sm font-medium transition-colors cursor-pointer ${
                tab === 'join'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Entrar por Convite
            </button>
          </div>

          {error && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700">
              {error}
            </div>
          )}

          {successMessage && (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-sm text-emerald-800 flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
              <span>{successMessage}</span>
            </div>
          )}

          {tab === 'create' ? (
            <form onSubmit={handleCreateFamily} className="space-y-4">
              <div className="flex items-center gap-3 pb-2">
                <div className="h-10 w-10 rounded-lg bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
                  <Home className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="text-base font-semibold text-slate-900">
                    Crie o espaço financeiro do casal
                  </h2>
                  <p className="text-xs text-slate-500">
                    Você receberá um código de convite para compartilhar com a segunda pessoa.
                  </p>
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="block text-sm font-medium text-slate-700">
                  Nome da família ou casa
                </label>
                <Input
                  type="text"
                  required
                  value={familyName}
                  onChange={(e) => setFamilyName(e.target.value)}
                  placeholder="Ex: Casa Ana e Bruno"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-sm font-medium text-slate-700">
                  Como você gostaria de aparecer nos lançamentos?
                </label>
                <Input
                  type="text"
                  required
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="Ex: Ana"
                />
              </div>

              <Button type="submit" className="w-full" size="lg" disabled={loading}>
                {loading ? 'Criando família...' : 'Criar Família e Continuar'}
              </Button>
            </form>
          ) : (
            <form onSubmit={handleJoinFamily} className="space-y-4">
              <div className="flex items-center gap-3 pb-2">
                <div className="h-10 w-10 rounded-lg bg-blue-50 text-blue-700 flex items-center justify-center shrink-0">
                  <Users className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="text-base font-semibold text-slate-900">
                    Vincular-se a uma família existente
                  </h2>
                  <p className="text-xs text-slate-500">
                    Peça o código de 8 caracteres para a pessoa que criou a família.
                  </p>
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="block text-sm font-medium text-slate-700">
                  Código de convite
                </label>
                <Input
                  type="text"
                  required
                  value={inviteCode}
                  onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
                  placeholder="Ex: A1B2C3D4"
                  className="font-mono uppercase tracking-wider"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-sm font-medium text-slate-700">
                  Seu nome nos lançamentos
                </label>
                <Input
                  type="text"
                  required
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="Ex: Bruno"
                />
              </div>

              <Button type="submit" className="w-full" size="lg" disabled={loading}>
                {loading ? 'Vinculando...' : 'Entrar na Família'}
              </Button>
            </form>
          )}
        </Card>
      </div>
    </div>
  );
}
