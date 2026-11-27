import { CheckCircle2, Database, KeyRound, ShieldCheck } from 'lucide-react';
import { Card } from './ui/Primitives';

export function SupabaseConfigGuide() {
  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
      <div className="w-full max-w-2xl space-y-6">
        <div className="flex items-center gap-3">
          <div className="h-10 w-10 rounded-xl bg-slate-900 text-white flex items-center justify-center font-display font-bold text-lg">
            C
          </div>
          <div>
            <h1 className="text-xl font-bold text-slate-900">CasaEmDia</h1>
            <p className="text-sm text-slate-500">Controle de Despesas Familiares</p>
          </div>
        </div>

        <Card className="p-8 space-y-6">
          <div className="space-y-2">
            <h2 className="text-2xl font-semibold text-slate-900 text-balance">
              Conecte seu projeto Supabase para iniciar
            </h2>
            <p className="text-sm text-slate-600 leading-relaxed">
              Esta aplicação utiliza exclusivamente o Supabase (PostgreSQL, Auth, Storage e Row Level Security) para persistência real e isolamento de dados por família. As variáveis de ambiente públicas do Supabase ainda não foram detectadas neste ambiente.
            </p>
          </div>

          <div className="space-y-4 border-t border-slate-100 pt-5">
            <div className="flex items-start gap-3">
              <Database className="h-5 w-5 text-emerald-600 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="text-sm font-medium text-slate-900">
                  1. Crie o banco e as políticas RLS
                </p>
                <p className="text-sm text-slate-600">
                  No painel do Supabase, abra o <strong>SQL Editor</strong> e execute integralmente o script <code className="font-mono text-xs bg-slate-100 px-1.5 py-0.5 rounded">supabase/schema.sql</code> para criar todas as tabelas, categorias iniciais, funções RPC e o bucket privado <code className="font-mono text-xs bg-slate-100 px-1.5 py-0.5 rounded">receipts</code>.
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3">
              <KeyRound className="h-5 w-5 text-slate-900 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="text-sm font-medium text-slate-900">
                  2. Configure as variáveis de ambiente
                </p>
                <p className="text-sm text-slate-600">
                  Adicione no arquivo <code className="font-mono text-xs bg-slate-100 px-1.5 py-0.5 rounded">.env</code> local ou no painel da Vercel / Secrets:
                </p>
                <pre className="mt-2 rounded-lg bg-slate-900 text-slate-100 p-3 text-xs font-mono overflow-x-auto leading-relaxed">
{`VITE_SUPABASE_URL="https://seu-projeto.supabase.co"
VITE_SUPABASE_ANON_KEY="sua-chave-publica-anon"
SUPABASE_URL="https://seu-projeto.supabase.co"
SUPABASE_SERVICE_ROLE_KEY="sua-service-role-key-servidor"
GEMINI_API_KEY="sua-chave-gemini-servidor"`}
                </pre>
              </div>
            </div>

            <div className="flex items-start gap-3">
              <ShieldCheck className="h-5 w-5 text-emerald-600 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="text-sm font-medium text-slate-900">
                  3. Segurança garantida
                </p>
                <p className="text-sm text-slate-600">
                  Chaves privadas (<code className="font-mono text-xs bg-slate-100 px-1.5 py-0.5 rounded">SUPABASE_SERVICE_ROLE_KEY</code> e <code className="font-mono text-xs bg-slate-100 px-1.5 py-0.5 rounded">GEMINI_API_KEY</code>) permanecem exclusivamente no servidor e nunca são expostas ao navegador.
                </p>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 text-xs text-slate-500 border-t border-slate-100 pt-4">
            <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
            <span>Consulte o arquivo README.md para o passo a passo completo de publicação na Vercel.</span>
          </div>
        </Card>
      </div>
    </div>
  );
}
