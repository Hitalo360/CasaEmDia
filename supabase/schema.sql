-- =============================================================================
-- CasaEmDia — Schema Relacional Completo, Índices, RPCs e Políticas RLS (Supabase)
-- =============================================================================
-- Execute este script completo no SQL Editor do seu projeto Supabase.
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- -----------------------------------------------------------------------------
-- 1. TABELAS PRINCIPAIS
-- -----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name TEXT NOT NULL,
  email TEXT NOT NULL,
  avatar_color TEXT NOT NULL DEFAULT '#1E3A8A',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.families (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL CHECK (char_length(trim(name)) >= 2),
  invite_code TEXT NOT NULL UNIQUE,
  created_by UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.family_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  family_id UUID NOT NULL REFERENCES public.families(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  display_name TEXT NOT NULL CHECK (char_length(trim(display_name)) >= 1),
  role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('admin', 'member')),
  joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (family_id, user_id),
  UNIQUE (user_id) -- Cada usuário pertence a uma família ativa no modelo de casal
);

CREATE TABLE IF NOT EXISTS public.categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  family_id UUID REFERENCES public.families(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  slug TEXT NOT NULL,
  icon TEXT NOT NULL DEFAULT 'tag',
  color TEXT NOT NULL DEFAULT '#1E3A8A',
  is_default BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS categories_default_slug_idx
  ON public.categories (slug)
  WHERE family_id IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS categories_family_slug_idx
  ON public.categories (family_id, slug)
  WHERE family_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.expenses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  family_id UUID NOT NULL REFERENCES public.families(id) ON DELETE CASCADE,
  created_by UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  paid_by_member_id UUID NOT NULL REFERENCES public.family_members(id) ON DELETE RESTRICT,
  owner_member_id UUID REFERENCES public.family_members(id) ON DELETE RESTRICT,
  category_id UUID REFERENCES public.categories(id) ON DELETE SET NULL,
  description TEXT NOT NULL CHECK (char_length(trim(description)) >= 1),
  amount_cents BIGINT NOT NULL CHECK (amount_cents > 0),
  purchase_date DATE NOT NULL,
  expense_type TEXT NOT NULL CHECK (expense_type IN ('house', 'personal')),
  is_shared BOOLEAN NOT NULL DEFAULT FALSE,
  split_mode TEXT NOT NULL DEFAULT 'none' CHECK (split_mode IN ('none', 'equal', 'custom')),
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT expenses_type_consistency CHECK (
    (expense_type = 'personal' AND owner_member_id IS NOT NULL AND is_shared = FALSE AND split_mode = 'none')
    OR
    (expense_type = 'house' AND (
      (is_shared = FALSE AND split_mode = 'none')
      OR
      (is_shared = TRUE AND split_mode IN ('equal', 'custom'))
    ))
  )
);

CREATE TABLE IF NOT EXISTS public.expense_splits (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  expense_id UUID NOT NULL REFERENCES public.expenses(id) ON DELETE CASCADE,
  family_id UUID NOT NULL REFERENCES public.families(id) ON DELETE CASCADE,
  member_id UUID NOT NULL REFERENCES public.family_members(id) ON DELETE CASCADE,
  percentage NUMERIC(5, 2) NOT NULL CHECK (percentage >= 0 AND percentage <= 100),
  amount_cents BIGINT NOT NULL CHECK (amount_cents >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (expense_id, member_id)
);

CREATE TABLE IF NOT EXISTS public.receipts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  family_id UUID NOT NULL REFERENCES public.families(id) ON DELETE CASCADE,
  expense_id UUID REFERENCES public.expenses(id) ON DELETE CASCADE,
  uploaded_by UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  storage_path TEXT NOT NULL,
  file_name TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  file_size_bytes BIGINT,
  file_hash TEXT NOT NULL,
  merchant_name TEXT,
  receipt_date DATE,
  subtotal_cents BIGINT,
  discount_cents BIGINT,
  total_cents BIGINT,
  amount_paid_cents BIGINT,
  change_cents BIGINT,
  suggested_category TEXT,
  ocr_confidence NUMERIC(4, 3),
  ocr_raw_json JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.settlements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  family_id UUID NOT NULL REFERENCES public.families(id) ON DELETE CASCADE,
  reference_year INTEGER NOT NULL CHECK (reference_year BETWEEN 2000 AND 2100),
  reference_month INTEGER NOT NULL CHECK (reference_month BETWEEN 1 AND 12),
  from_member_id UUID NOT NULL REFERENCES public.family_members(id) ON DELETE RESTRICT,
  to_member_id UUID NOT NULL REFERENCES public.family_members(id) ON DELETE RESTRICT,
  amount_cents BIGINT NOT NULL CHECK (amount_cents >= 0),
  status TEXT NOT NULL DEFAULT 'settled' CHECK (status IN ('pending', 'settled')),
  notes TEXT,
  settled_at TIMESTAMPTZ DEFAULT NOW(),
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT settlements_distinct_members CHECK (from_member_id <> to_member_id)
);

-- -----------------------------------------------------------------------------
-- 2. ÍNDICES DE PERFORMANCE
-- -----------------------------------------------------------------------------

CREATE INDEX IF NOT EXISTS idx_family_members_family_id ON public.family_members (family_id);
CREATE INDEX IF NOT EXISTS idx_family_members_user_id ON public.family_members (user_id);
CREATE INDEX IF NOT EXISTS idx_expenses_family_date ON public.expenses (family_id, purchase_date DESC);
CREATE INDEX IF NOT EXISTS idx_expenses_family_category ON public.expenses (family_id, category_id);
CREATE INDEX IF NOT EXISTS idx_expense_splits_expense_id ON public.expense_splits (expense_id);
CREATE INDEX IF NOT EXISTS idx_expense_splits_family_id ON public.expense_splits (family_id);
CREATE INDEX IF NOT EXISTS idx_receipts_family_hash ON public.receipts (family_id, file_hash);
CREATE INDEX IF NOT EXISTS idx_receipts_expense_id ON public.receipts (expense_id);
CREATE INDEX IF NOT EXISTS idx_settlements_family_period ON public.settlements (family_id, reference_year DESC, reference_month DESC);

-- -----------------------------------------------------------------------------
-- 3. FUNÇÕES AUXILIARES E TRIGGERS
-- -----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_profiles_updated_at ON public.profiles;
CREATE TRIGGER trg_profiles_updated_at BEFORE UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_families_updated_at ON public.families;
CREATE TRIGGER trg_families_updated_at BEFORE UPDATE ON public.families FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_family_members_updated_at ON public.family_members;
CREATE TRIGGER trg_family_members_updated_at BEFORE UPDATE ON public.family_members FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_categories_updated_at ON public.categories;
CREATE TRIGGER trg_categories_updated_at BEFORE UPDATE ON public.categories FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_expenses_updated_at ON public.expenses;
CREATE TRIGGER trg_expenses_updated_at BEFORE UPDATE ON public.expenses FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_expense_splits_updated_at ON public.expense_splits;
CREATE TRIGGER trg_expense_splits_updated_at BEFORE UPDATE ON public.expense_splits FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_receipts_updated_at ON public.receipts;
CREATE TRIGGER trg_receipts_updated_at BEFORE UPDATE ON public.receipts FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_settlements_updated_at ON public.settlements;
CREATE TRIGGER trg_settlements_updated_at BEFORE UPDATE ON public.settlements FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Trigger para limitar cada família a no máximo 2 integrantes
CREATE OR REPLACE FUNCTION public.enforce_max_two_family_members()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  member_count INTEGER;
BEGIN
  SELECT COUNT(*) INTO member_count
  FROM public.family_members
  WHERE family_id = NEW.family_id;

  IF member_count >= 2 THEN
    RAISE EXCEPTION 'Esta família já atingiu o limite máximo de 2 integrantes.';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_max_two_family_members ON public.family_members;
CREATE TRIGGER trg_max_two_family_members
  BEFORE INSERT ON public.family_members
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_max_two_family_members();

-- Trigger automático para criar perfil quando um usuário se cadastra no Supabase Auth
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (id, full_name, email)
  VALUES (
    NEW.id,
    COALESCE(NULLIF(trim(NEW.raw_user_meta_data ->> 'full_name'), ''), split_part(NEW.email, '@', 1)),
    COALESCE(NEW.email, '')
  )
  ON CONFLICT (id) DO UPDATE
    SET email = EXCLUDED.email,
        full_name = COALESCE(NULLIF(EXCLUDED.full_name, ''), public.profiles.full_name);

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_new_user();

-- Função segura (SECURITY DEFINER) para checar pertencimento à família sem recursão RLS
CREATE OR REPLACE FUNCTION public.is_family_member(target_family_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT auth.uid() IS NOT NULL AND EXISTS (
    SELECT 1
    FROM public.family_members fm
    WHERE fm.family_id = target_family_id
      AND fm.user_id = auth.uid()
  );
$$;

-- RPC atômica para criar família + primeiro integrante
CREATE OR REPLACE FUNCTION public.create_family_with_member(
  p_family_name TEXT,
  p_display_name TEXT
)
RETURNS TABLE (
  family_id UUID,
  family_name TEXT,
  invite_code TEXT,
  member_id UUID
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_user_email TEXT;
  v_user_name TEXT;
  v_family_id UUID;
  v_member_id UUID;
  v_code TEXT;
  v_clean_family TEXT := trim(p_family_name);
  v_clean_member TEXT := trim(p_display_name);
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Usuário não autenticado.';
  END IF;

  IF char_length(v_clean_family) < 2 THEN
    RAISE EXCEPTION 'Informe um nome válido para a família.';
  END IF;

  IF char_length(v_clean_member) < 1 THEN
    RAISE EXCEPTION 'Informe seu nome de exibição na família.';
  END IF;

  -- Garante que exista registro em public.profiles mesmo para contas criadas antes do trigger
  SELECT u.email, COALESCE(NULLIF(trim(u.raw_user_meta_data ->> 'full_name'), ''), split_part(u.email, '@', 1))
  INTO v_user_email, v_user_name
  FROM auth.users u
  WHERE u.id = v_user_id;

  INSERT INTO public.profiles (id, full_name, email)
  VALUES (
    v_user_id,
    COALESCE(NULLIF(v_user_name, ''), v_clean_member),
    COALESCE(v_user_email, '')
  )
  ON CONFLICT (id) DO NOTHING;

  IF EXISTS (SELECT 1 FROM public.family_members WHERE user_id = v_user_id) THEN
    RAISE EXCEPTION 'Você já está vinculado a uma família.';
  END IF;

  v_code := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));

  INSERT INTO public.families (name, invite_code, created_by)
  VALUES (v_clean_family, v_code, v_user_id)
  RETURNING id INTO v_family_id;

  INSERT INTO public.family_members (family_id, user_id, display_name, role)
  VALUES (v_family_id, v_user_id, v_clean_member, 'admin')
  RETURNING id INTO v_member_id;

  RETURN QUERY
  SELECT v_family_id, v_clean_family, v_code, v_member_id;
END;
$$;

REVOKE ALL ON FUNCTION public.create_family_with_member(TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_family_with_member(TEXT, TEXT) TO authenticated;

-- RPC atômica para entrar em uma família pelo código de convite
CREATE OR REPLACE FUNCTION public.join_family_by_code(
  p_invite_code TEXT,
  p_display_name TEXT
)
RETURNS TABLE (
  family_id UUID,
  family_name TEXT,
  member_id UUID
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_user_email TEXT;
  v_user_name TEXT;
  v_family RECORD;
  v_member_id UUID;
  v_count INTEGER;
  v_clean_member TEXT := trim(p_display_name);
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Usuário não autenticado.';
  END IF;

  IF char_length(v_clean_member) < 1 THEN
    RAISE EXCEPTION 'Informe seu nome de exibição na família.';
  END IF;

  -- Garante que exista registro em public.profiles
  SELECT u.email, COALESCE(NULLIF(trim(u.raw_user_meta_data ->> 'full_name'), ''), split_part(u.email, '@', 1))
  INTO v_user_email, v_user_name
  FROM auth.users u
  WHERE u.id = v_user_id;

  INSERT INTO public.profiles (id, full_name, email)
  VALUES (
    v_user_id,
    COALESCE(NULLIF(v_user_name, ''), v_clean_member),
    COALESCE(v_user_email, '')
  )
  ON CONFLICT (id) DO NOTHING;

  IF EXISTS (SELECT 1 FROM public.family_members WHERE user_id = v_user_id) THEN
    RAISE EXCEPTION 'Você já está vinculado a uma família.';
  END IF;

  SELECT f.id, f.name INTO v_family
  FROM public.families f
  WHERE upper(f.invite_code) = upper(trim(p_invite_code))
  FOR UPDATE;

  IF v_family.id IS NULL THEN
    RAISE EXCEPTION 'Código de convite inválido ou não encontrado.';
  END IF;

  SELECT COUNT(*) INTO v_count
  FROM public.family_members fm
  WHERE fm.family_id = v_family.id;

  IF v_count >= 2 THEN
    RAISE EXCEPTION 'Esta família já possui 2 integrantes cadastrados.';
  END IF;

  INSERT INTO public.family_members (family_id, user_id, display_name, role)
  VALUES (v_family.id, v_user_id, v_clean_member, 'member')
  RETURNING id INTO v_member_id;

  RETURN QUERY
  SELECT v_family.id, v_family.name, v_member_id;
END;
$$;

REVOKE ALL ON FUNCTION public.join_family_by_code(TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.join_family_by_code(TEXT, TEXT) TO authenticated;

-- -----------------------------------------------------------------------------
-- 4. CATEGORIAS INICIAIS OBRIGATÓRIAS
-- -----------------------------------------------------------------------------

INSERT INTO public.categories (family_id, name, slug, icon, color, is_default)
VALUES
  (NULL, 'Supermercado', 'supermercado', 'shopping-cart', '#16A34A', TRUE),
  (NULL, 'Moradia', 'moradia', 'home', '#1E3A8A', TRUE),
  (NULL, 'Água', 'agua', 'droplets', '#0284C7', TRUE),
  (NULL, 'Energia', 'energia', 'zap', '#D97706', TRUE),
  (NULL, 'Internet', 'internet', 'wifi', '#2563EB', TRUE),
  (NULL, 'Transporte', 'transporte', 'car', '#4F46E5', TRUE),
  (NULL, 'Saúde', 'saude', 'heart-pulse', '#DC2626', TRUE),
  (NULL, 'Educação', 'educacao', 'graduation-cap', '#0D9488', TRUE),
  (NULL, 'Lazer', 'lazer', 'ticket', '#7C3AED', TRUE),
  (NULL, 'Alimentação', 'alimentacao', 'utensils', '#EA580C', TRUE),
  (NULL, 'Compras', 'compras', 'shopping-bag', '#0891B2', TRUE),
  (NULL, 'Outros', 'outros', 'layers', '#64748B', TRUE)
ON CONFLICT DO NOTHING;

-- -----------------------------------------------------------------------------
-- 5. ROW LEVEL SECURITY (RLS) — ISOLAMENTO TOTAL POR FAMÍLIA
-- -----------------------------------------------------------------------------

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.families ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.family_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.expenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.expense_splits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.settlements ENABLE ROW LEVEL SECURITY;

-- PROFILES: próprio perfil ou colega da mesma família
DROP POLICY IF EXISTS profiles_select_policy ON public.profiles;
CREATE POLICY profiles_select_policy ON public.profiles
  FOR SELECT USING (
    id = auth.uid()
    OR EXISTS (
      SELECT 1
      FROM public.family_members fm_me
      JOIN public.family_members fm_other ON fm_me.family_id = fm_other.family_id
      WHERE fm_me.user_id = auth.uid()
        AND fm_other.user_id = profiles.id
    )
  );

DROP POLICY IF EXISTS profiles_insert_own_policy ON public.profiles;
CREATE POLICY profiles_insert_own_policy ON public.profiles
  FOR INSERT WITH CHECK (id = auth.uid());

DROP POLICY IF EXISTS profiles_update_own_policy ON public.profiles;
CREATE POLICY profiles_update_own_policy ON public.profiles
  FOR UPDATE USING (id = auth.uid())
  WITH CHECK (id = auth.uid());

-- FAMILIES: somente integrantes da família (criação exige created_by = auth.uid())
DROP POLICY IF EXISTS families_select_policy ON public.families;
CREATE POLICY families_select_policy ON public.families
  FOR SELECT USING (
    created_by = auth.uid() OR public.is_family_member(id)
  );

DROP POLICY IF EXISTS families_insert_policy ON public.families;
CREATE POLICY families_insert_policy ON public.families
  FOR INSERT WITH CHECK (
    auth.uid() IS NOT NULL AND created_by = auth.uid()
  );

DROP POLICY IF EXISTS families_update_policy ON public.families;
CREATE POLICY families_update_policy ON public.families
  FOR UPDATE USING (public.is_family_member(id))
  WITH CHECK (public.is_family_member(id));

-- FAMILY_MEMBERS: leitura apenas dos integrantes da mesma família; inserção restrita ao próprio usuário criador
DROP POLICY IF EXISTS family_members_select_policy ON public.family_members;
CREATE POLICY family_members_select_policy ON public.family_members
  FOR SELECT USING (
    user_id = auth.uid() OR public.is_family_member(family_id)
  );

DROP POLICY IF EXISTS family_members_insert_own_policy ON public.family_members;
CREATE POLICY family_members_insert_own_policy ON public.family_members
  FOR INSERT WITH CHECK (
    auth.uid() IS NOT NULL
    AND user_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.families f
      WHERE f.id = family_id AND f.created_by = auth.uid()
    )
  );

DROP POLICY IF EXISTS family_members_update_own_policy ON public.family_members;
CREATE POLICY family_members_update_own_policy ON public.family_members
  FOR UPDATE USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

-- CATEGORIES: leitura das categorias padrão + da própria família
DROP POLICY IF EXISTS categories_select_policy ON public.categories;
CREATE POLICY categories_select_policy ON public.categories
  FOR SELECT USING (
    family_id IS NULL
    OR public.is_family_member(family_id)
  );

DROP POLICY IF EXISTS categories_insert_policy ON public.categories;
CREATE POLICY categories_insert_policy ON public.categories
  FOR INSERT WITH CHECK (
    family_id IS NOT NULL
    AND public.is_family_member(family_id)
  );

DROP POLICY IF EXISTS categories_update_policy ON public.categories;
CREATE POLICY categories_update_policy ON public.categories
  FOR UPDATE USING (
    family_id IS NOT NULL
    AND public.is_family_member(family_id)
  )
  WITH CHECK (
    family_id IS NOT NULL
    AND public.is_family_member(family_id)
  );

DROP POLICY IF EXISTS categories_delete_policy ON public.categories;
CREATE POLICY categories_delete_policy ON public.categories
  FOR DELETE USING (
    family_id IS NOT NULL
    AND public.is_family_member(family_id)
  );

-- EXPENSES: isolamento estrito por family_id
DROP POLICY IF EXISTS expenses_select_policy ON public.expenses;
CREATE POLICY expenses_select_policy ON public.expenses
  FOR SELECT USING (public.is_family_member(family_id));

DROP POLICY IF EXISTS expenses_insert_policy ON public.expenses;
CREATE POLICY expenses_insert_policy ON public.expenses
  FOR INSERT WITH CHECK (
    public.is_family_member(family_id)
    AND created_by = auth.uid()
  );

DROP POLICY IF EXISTS expenses_update_policy ON public.expenses;
CREATE POLICY expenses_update_policy ON public.expenses
  FOR UPDATE USING (public.is_family_member(family_id))
  WITH CHECK (public.is_family_member(family_id));

DROP POLICY IF EXISTS expenses_delete_policy ON public.expenses;
CREATE POLICY expenses_delete_policy ON public.expenses
  FOR DELETE USING (public.is_family_member(family_id));

-- EXPENSE_SPLITS: isolamento estrito por family_id
DROP POLICY IF EXISTS expense_splits_select_policy ON public.expense_splits;
CREATE POLICY expense_splits_select_policy ON public.expense_splits
  FOR SELECT USING (public.is_family_member(family_id));

DROP POLICY IF EXISTS expense_splits_insert_policy ON public.expense_splits;
CREATE POLICY expense_splits_insert_policy ON public.expense_splits
  FOR INSERT WITH CHECK (public.is_family_member(family_id));

DROP POLICY IF EXISTS expense_splits_update_policy ON public.expense_splits;
CREATE POLICY expense_splits_update_policy ON public.expense_splits
  FOR UPDATE USING (public.is_family_member(family_id))
  WITH CHECK (public.is_family_member(family_id));

DROP POLICY IF EXISTS expense_splits_delete_policy ON public.expense_splits;
CREATE POLICY expense_splits_delete_policy ON public.expense_splits
  FOR DELETE USING (public.is_family_member(family_id));

-- RECEIPTS: isolamento estrito por family_id
DROP POLICY IF EXISTS receipts_select_policy ON public.receipts;
CREATE POLICY receipts_select_policy ON public.receipts
  FOR SELECT USING (public.is_family_member(family_id));

DROP POLICY IF EXISTS receipts_insert_policy ON public.receipts;
CREATE POLICY receipts_insert_policy ON public.receipts
  FOR INSERT WITH CHECK (
    public.is_family_member(family_id)
    AND uploaded_by = auth.uid()
  );

DROP POLICY IF EXISTS receipts_update_policy ON public.receipts;
CREATE POLICY receipts_update_policy ON public.receipts
  FOR UPDATE USING (public.is_family_member(family_id))
  WITH CHECK (public.is_family_member(family_id));

DROP POLICY IF EXISTS receipts_delete_policy ON public.receipts;
CREATE POLICY receipts_delete_policy ON public.receipts
  FOR DELETE USING (public.is_family_member(family_id));

-- SETTLEMENTS: isolamento estrito por family_id
DROP POLICY IF EXISTS settlements_select_policy ON public.settlements;
CREATE POLICY settlements_select_policy ON public.settlements
  FOR SELECT USING (public.is_family_member(family_id));

DROP POLICY IF EXISTS settlements_insert_policy ON public.settlements;
CREATE POLICY settlements_insert_policy ON public.settlements
  FOR INSERT WITH CHECK (public.is_family_member(family_id));

DROP POLICY IF EXISTS settlements_update_policy ON public.settlements;
CREATE POLICY settlements_update_policy ON public.settlements
  FOR UPDATE USING (public.is_family_member(family_id))
  WITH CHECK (public.is_family_member(family_id));

DROP POLICY IF EXISTS settlements_delete_policy ON public.settlements;
CREATE POLICY settlements_delete_policy ON public.settlements
  FOR DELETE USING (public.is_family_member(family_id));

-- -----------------------------------------------------------------------------
-- 6. SUPABASE STORAGE (BUCKET PRIVADO PARA COMPROVANTES)
-- -----------------------------------------------------------------------------

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'receipts',
  'receipts',
  FALSE,
  10485760,
  ARRAY['image/jpeg', 'image/png', 'image/webp', 'application/pdf']
)
ON CONFLICT (id) DO UPDATE
  SET public = FALSE,
      file_size_limit = 10485760,
      allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];

-- Função segura para converter prefixo da pasta em UUID sem erro
CREATE OR REPLACE FUNCTION public.try_cast_uuid(val TEXT)
RETURNS UUID
LANGUAGE plpgsql
IMMUTABLE
AS $$
BEGIN
  RETURN val::UUID;
EXCEPTION WHEN OTHERS THEN
  RETURN NULL;
END;
$$;

DROP POLICY IF EXISTS receipts_storage_select ON storage.objects;
CREATE POLICY receipts_storage_select ON storage.objects
  FOR SELECT USING (
    bucket_id = 'receipts'
    AND public.is_family_member(public.try_cast_uuid((storage.foldername(name))[1]))
  );

DROP POLICY IF EXISTS receipts_storage_insert ON storage.objects;
CREATE POLICY receipts_storage_insert ON storage.objects
  FOR INSERT WITH CHECK (
    bucket_id = 'receipts'
    AND public.is_family_member(public.try_cast_uuid((storage.foldername(name))[1]))
  );

DROP POLICY IF EXISTS receipts_storage_delete ON storage.objects;
CREATE POLICY receipts_storage_delete ON storage.objects
  FOR DELETE USING (
    bucket_id = 'receipts'
    AND public.is_family_member(public.try_cast_uuid((storage.foldername(name))[1]))
  );

-- -----------------------------------------------------------------------------
-- 7. PRIVILÉGIOS SQL EXPLÍCITOS (AUTHENTICATED / SERVICE_ROLE / ANON RESTRITO)
-- -----------------------------------------------------------------------------

GRANT USAGE ON SCHEMA public TO authenticated, service_role;

-- Bloqueia acesso anônimo direto às tabelas privadas
REVOKE ALL ON TABLE
  public.profiles,
  public.families,
  public.family_members,
  public.categories,
  public.expenses,
  public.expense_splits,
  public.receipts,
  public.settlements
FROM anon;

-- Concede somente os privilégios necessários ao papel authenticated (filtrados por RLS)
GRANT SELECT, INSERT, UPDATE ON TABLE public.profiles TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.families TO authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.family_members TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.categories TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.expenses TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.expense_splits TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.receipts TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.settlements TO authenticated;

GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO authenticated, service_role;

GRANT ALL ON TABLE
  public.profiles,
  public.families,
  public.family_members,
  public.categories,
  public.expenses,
  public.expense_splits,
  public.receipts,
  public.settlements
TO service_role;

REVOKE ALL ON FUNCTION public.is_family_member(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_family_member(UUID) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.try_cast_uuid(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.try_cast_uuid(TEXT) TO authenticated, service_role;

-- Política segura para rollback de família órfã recém-criada sem membros
DROP POLICY IF EXISTS families_delete_orphan_policy ON public.families;
CREATE POLICY families_delete_orphan_policy ON public.families
  FOR DELETE USING (
    auth.uid() IS NOT NULL
    AND created_by = auth.uid()
    AND NOT EXISTS (
      SELECT 1 FROM public.family_members fm WHERE fm.family_id = families.id
    )
  );
