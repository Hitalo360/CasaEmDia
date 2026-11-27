-- =============================================================================
-- CasaEmDia — Correção Definitiva de Permissões SQL, RLS e RPCs (Supabase)
-- Execute este script no SQL Editor do seu projeto Supabase.
-- =============================================================================

-- 1. Privilégios de schema e tabelas (mantendo RLS ativo e bloqueando anon)
GRANT USAGE ON SCHEMA public TO authenticated, service_role;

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

-- 2. Garante perfis para contas já existentes em auth.users
INSERT INTO public.profiles (id, full_name, email)
SELECT
  u.id,
  COALESCE(NULLIF(trim(u.raw_user_meta_data ->> 'full_name'), ''), split_part(u.email, '@', 1)),
  COALESCE(u.email, '')
FROM auth.users u
ON CONFLICT (id) DO NOTHING;

-- 3. Função segura anti-recursão para validar vínculo familiar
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

REVOKE ALL ON FUNCTION public.is_family_member(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_family_member(UUID) TO authenticated, service_role;

-- 4. RPC transacional de criação de família + primeiro membro (SECURITY DEFINER)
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

-- 5. RPC transacional para entrada em família existente via convite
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

-- 6. Mantém RLS ativado e aplica políticas seguras sem recursão
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.families ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.family_members ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS profiles_insert_own_policy ON public.profiles;
CREATE POLICY profiles_insert_own_policy ON public.profiles
  FOR INSERT WITH CHECK (id = auth.uid());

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

DROP POLICY IF EXISTS families_delete_orphan_policy ON public.families;
CREATE POLICY families_delete_orphan_policy ON public.families
  FOR DELETE USING (
    auth.uid() IS NOT NULL
    AND created_by = auth.uid()
    AND NOT EXISTS (
      SELECT 1 FROM public.family_members fm WHERE fm.family_id = families.id
    )
  );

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
