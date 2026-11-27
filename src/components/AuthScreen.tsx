import React, { useState } from 'react';
import { ArrowRight, Check, Lock, Mail, User } from 'lucide-react';
import { supabase } from '../lib/supabaseClient';
import { Button, Card, Input } from './ui/Primitives';

type AuthMode = 'login' | 'signup' | 'forgot';

export function AuthScreen() {
  const [mode, setMode] = useState<AuthMode>('login');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!supabase) return;

    setErrorMessage(null);
    setSuccessMessage(null);
    setLoading(true);

    try {
      if (mode === 'login') {
        const { error } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        });
        if (error) throw error;
      } else if (mode === 'signup') {
        if (fullName.trim().length < 2) {
          throw new Error('Informe seu nome completo para criar a conta.');
        }
        if (password.length < 6) {
          throw new Error('A senha deve possuir no mínimo 6 caracteres.');
        }

        const { data, error } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: {
            data: {
              full_name: fullName.trim(),
            },
          },
        });
        if (error) throw error;

        if (!data.session) {
          setSuccessMessage(
            'Conta criada com sucesso! Verifique seu e-mail para confirmar o cadastro antes de entrar.'
          );
          setMode('login');
        }
      } else {
        const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
          redirectTo: window.location.origin,
        });
        if (error) throw error;
        setSuccessMessage(
          'Enviamos as instruções de recuperação de senha para o seu e-mail.'
        );
      }
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Não foi possível concluir a autenticação.';
      if (msg.toLowerCase().includes('invalid login credentials')) {
        setErrorMessage('E-mail ou senha incorretos.');
      } else {
        setErrorMessage(msg);
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 grid lg:grid-cols-2">
      {/* Lado Esquerdo: Proposta de Valor */}
      <div className="hidden lg:flex flex-col justify-between bg-slate-900 text-white p-12">
        <div className="flex items-center gap-3">
          <div className="h-9 w-9 rounded-lg bg-emerald-500 text-slate-950 flex items-center justify-center font-display font-bold">
            C
          </div>
          <span className="font-display text-lg font-semibold tracking-tight">
            CasaEmDia
          </span>
        </div>

        <div className="max-w-md space-y-6">
          <h1 className="text-4xl font-semibold leading-tight text-balance">
            Finanças do casal com clareza, divisão justa e zero planilhas.
          </h1>
          <p className="text-slate-300 text-base leading-relaxed">
            Separe gastos da casa e despesas pessoais, envie fotos de cupons fiscais para leitura automática por IA e descubra exatamente quem deve repassar para quem ao final do mês.
          </p>

          <ul className="space-y-3 pt-2 text-sm text-slate-200">
            <li className="flex items-center gap-3">
              <Check className="h-4 w-4 text-emerald-400 shrink-0" />
              <span>Cálculos em centavos exatos, sem erros de arredondamento</span>
            </li>
            <li className="flex items-center gap-3">
              <Check className="h-4 w-4 text-emerald-400 shrink-0" />
              <span>Leitura inteligente de notas fiscais e detecção de duplicidades</span>
            </li>
            <li className="flex items-center gap-3">
              <Check className="h-4 w-4 text-emerald-400 shrink-0" />
              <span>Dados isolados por família com segurança no Supabase</span>
            </li>
          </ul>
        </div>

        <p className="text-xs text-slate-400">
          CasaEmDia — Gestão Financeira Familiar
        </p>
      </div>

      {/* Lado Direito: Formulário de Autenticação */}
      <div className="flex items-center justify-center p-6 sm:p-10">
        <div className="w-full max-w-md space-y-6">
          <div className="flex lg:hidden items-center gap-2.5">
            <div className="h-9 w-9 rounded-lg bg-slate-900 text-white flex items-center justify-center font-display font-bold">
              C
            </div>
            <span className="font-display text-lg font-semibold text-slate-900">
              CasaEmDia
            </span>
          </div>

          <Card className="p-7 sm:p-8">
            <div className="space-y-1.5 mb-6">
              <h2 className="text-2xl font-semibold text-slate-900">
                {mode === 'login' && 'Entrar na sua conta'}
                {mode === 'signup' && 'Criar conta familiar'}
                {mode === 'forgot' && 'Recuperar senha'}
              </h2>
              <p className="text-sm text-slate-500">
                {mode === 'login' &&
                  'Acesse o painel financeiro compartilhado da sua família.'}
                {mode === 'signup' &&
                  'Cadastre-se para criar sua família ou entrar via convite.'}
                {mode === 'forgot' &&
                  'Informe seu e-mail para receber o link de redefinição.'}
              </p>
            </div>

            {errorMessage && (
              <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700">
                {errorMessage}
              </div>
            )}

            {successMessage && (
              <div className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-sm text-emerald-800">
                {successMessage}
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              {mode === 'signup' && (
                <div className="space-y-1.5">
                  <label className="block text-sm font-medium text-slate-700">
                    Nome completo
                  </label>
                  <div className="relative">
                    <User className="h-4 w-4 text-slate-400 absolute left-3 top-3" />
                    <Input
                      type="text"
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="Ex: Ana Paula Silva"
                      className="pl-9"
                    />
                  </div>
                </div>
              )}

              <div className="space-y-1.5">
                <label className="block text-sm font-medium text-slate-700">
                  E-mail
                </label>
                <div className="relative">
                  <Mail className="h-4 w-4 text-slate-400 absolute left-3 top-3" />
                  <Input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="voce@exemplo.com"
                    className="pl-9"
                  />
                </div>
              </div>

              {mode !== 'forgot' && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label className="block text-sm font-medium text-slate-700">
                      Senha
                    </label>
                    {mode === 'login' && (
                      <button
                        type="button"
                        onClick={() => {
                          setMode('forgot');
                          setErrorMessage(null);
                          setSuccessMessage(null);
                        }}
                        className="text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                      >
                        Esqueceu a senha?
                      </button>
                    )}
                  </div>
                  <div className="relative">
                    <Lock className="h-4 w-4 text-slate-400 absolute left-3 top-3" />
                    <Input
                      type="password"
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="••••••••"
                      className="pl-9"
                    />
                  </div>
                </div>
              )}

              <Button type="submit" className="w-full" size="lg" disabled={loading}>
                <span>
                  {loading
                    ? 'Aguarde...'
                    : mode === 'login'
                      ? 'Entrar'
                      : mode === 'signup'
                        ? 'Criar conta'
                        : 'Enviar e-mail de recuperação'}
                </span>
                {!loading && <ArrowRight className="h-4 w-4" />}
              </Button>
            </form>

            <div className="mt-6 pt-5 border-t border-slate-100 text-center text-sm text-slate-600">
              {mode === 'login' ? (
                <span>
                  Ainda não tem conta?{' '}
                  <button
                    type="button"
                    onClick={() => {
                      setMode('signup');
                      setErrorMessage(null);
                      setSuccessMessage(null);
                    }}
                    className="font-semibold text-slate-900 hover:underline cursor-pointer"
                  >
                    Cadastre-se gratuitamente
                  </button>
                </span>
              ) : (
                <span>
                  Já possui uma conta?{' '}
                  <button
                    type="button"
                    onClick={() => {
                      setMode('login');
                      setErrorMessage(null);
                      setSuccessMessage(null);
                    }}
                    className="font-semibold text-slate-900 hover:underline cursor-pointer"
                  >
                    Fazer login
                  </button>
                </span>
              )}
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
