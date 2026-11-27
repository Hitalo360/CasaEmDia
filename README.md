# CasaEmDia — Controle de Despesas Familiares

Aplicação web completa para controle financeiro de casais, com separação entre despesas da casa e pessoais, divisão determinística em centavos, cálculo automático de acerto mensal, leitura de comprovantes com OCR + IA (Gemini) no servidor, persistência no Supabase (PostgreSQL + Auth + Storage + RLS) e deploy pronto para a Vercel.

---

## Tecnologias Utilizadas

- **Frontend:** React 19, TypeScript, Vite, Tailwind CSS, Lucide React, Recharts.
- **Backend e Banco de Dados:** Supabase (PostgreSQL, Auth, Storage privado, Row Level Security) + Rotas Server-Side (Express em desenvolvimento local e Serverless Functions `/api/*` na Vercel).
- **OCR e Inteligência Artificial:** Google Gemini API (`@google/genai` com modelo `gemini-4-hydrogen`) executado exclusivamente no servidor.
- **Hospedagem:** Vercel.

---

## 1. Configuração do Supabase

1. Crie um novo projeto no [Supabase](https://supabase.com/).
2. No menu lateral do Supabase, acesse **SQL Editor**.
3. Copie e execute todo o conteúdo do arquivo [`supabase/schema.sql`](supabase/schema.sql).
   - O script cria todas as tabelas (`profiles`, `families`, `family_members`, `categories`, `expenses`, `expense_splits`, `receipts`, `settlements`), índices, categorias iniciais, funções RPC (`create_family_with_member`, `join_family_by_code`), políticas **RLS** de isolamento por família e o bucket privado **`receipts`** no Storage.
4. No menu **Authentication → Providers**, certifique-se de que **Email** esteja habilitado.
5. Em **Project Settings → API**, copie:
   - `Project URL`
   - `anon public` key
   - `service_role` key (mantenha **exclusivamente** no servidor; nunca exponha no frontend).

---

## 2. Variáveis de Ambiente

Crie um arquivo `.env` na raiz do projeto a partir de `.env.example`:

```env
# Chave da API Gemini (exclusiva do servidor para OCR de comprovantes)
GEMINI_API_KEY="sua-chave-gemini"

# URL pública da aplicação
APP_URL="http://localhost:3000"

# Supabase (Público no Frontend)
VITE_SUPABASE_URL="https://seu-projeto.supabase.co"
VITE_SUPABASE_ANON_KEY="sua-chave-anon"

# Supabase (Exclusivo do Servidor - NUNCA usar prefixo VITE_)
SUPABASE_URL="https://seu-projeto.supabase.co"
SUPABASE_SERVICE_ROLE_KEY="sua-service-role-key"
```

---

## 3. Instalação e Execução Local

```bash
# Instalar dependências
npm install

# Executar testes obrigatórios (divisão em centavos, acerto, OCR, duplicidade, retroativo, RLS)
npm test

# Validar tipagem TypeScript
npm run lint

# Iniciar aplicação full-stack localmente (http://localhost:3000)
npm run dev
```

---

## 4. Publicação na Vercel

1. Envie o repositório para o GitHub (`main` com o `package.json` na raiz).
2. Importe o projeto na [Vercel](https://vercel.com/) e confira em **Settings → Build and Deployment**:
   - **Framework Preset:** `Vite`
   - **Root Directory:** `.` (ou vazio — raiz do repositório)
   - **Install Command:** `npm install`
   - **Build Command:** `npm run build`
   - **Output Directory:** `dist`
3. O arquivo `vercel.json` já configura o build (`npm run build`), instalação (`npm install`), saída (`dist`), headers de segurança, roteamento SPA e funções serverless em `/api/*`.
4. Em **Settings → Environment Variables** da Vercel, cadastre todas as variáveis (`GEMINI_API_KEY`, `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, além de `APP_URL` com seu domínio final da Vercel).
5. No painel do Supabase em **Authentication → URL Configuration**, adicione a URL da Vercel em **Site URL** e **Redirect URLs**.
6. Faça um **Redeploy** (recomendado marcar *Clear Build Cache* caso o primeiro deploy tenha ocorrido antes do envio completo dos arquivos).

---

## 5. Regras Financeiras Implementadas

- **Centavos inteiros (`BIGINT`)**: Todo cálculo e armazenamento ocorre em centavos para eliminar erros de ponto flutuante.
- **Arredondamento determinístico**: Exemplo: `R$ 99,99` dividido meio a meio gera `R$ 50,00` + `R$ 49,99`, garantindo soma idêntica ao valor original.
- **Competência mensal**: Cada lançamento pertence ao mês e ano da `data da compra` (`purchase_date`).
- **Comprovantes**: Leitura via IA com revisão obrigatória antes de salvar, proteção contra leitura equivocada de troco/valor pago em dinheiro e detecção de duplicidade por hash SHA-256 + data/valor/estabelecimento.
