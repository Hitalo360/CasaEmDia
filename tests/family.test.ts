import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  createFamilyAuthoritative,
  FamilyServiceError,
  joinFamilyAuthoritative,
} from '../src/server/familyService';
import { authenticateRequest, isTrueServiceRoleKey } from '../src/server/supabaseServer';

interface InMemoryDb {
  profiles: Map<string, any>;
  families: Map<string, any>;
  family_members: Map<string, any>;
}

function createMockSupabaseAdmin(db: InMemoryDb, opts?: { failMemberInsert?: boolean }) {
  return {
    from(table: 'profiles' | 'families' | 'family_members') {
      let filters: { col: string; val: any; op: 'eq' | 'ilike' }[] = [];
      let pendingInsert: any = null;
      let pendingUpsert: any = null;
      let isDelete = false;
      let isHeadCount = false;

      const execSelect = () => {
        const rows = Array.from(db[table].values()).filter((row) =>
          filters.every((f) => {
            if (f.op === 'ilike') {
              return String(row[f.col] ?? '').toLowerCase() === String(f.val ?? '').toLowerCase();
            }
            return row[f.col] === f.val;
          })
        );
        return rows;
      };

      const chain: any = {
        select(_cols?: string, selectOpts?: { count?: string; head?: boolean }) {
          if (selectOpts?.head) isHeadCount = true;
          return chain;
        },
        upsert(payload: any, upsertOpts?: { onConflict?: string; ignoreDuplicates?: boolean }) {
          pendingUpsert = { payload, upsertOpts };
          return chain;
        },
        insert(payload: any) {
          pendingInsert = payload;
          return chain;
        },
        delete() {
          isDelete = true;
          return chain;
        },
        eq(col: string, val: any) {
          filters.push({ col, val, op: 'eq' });
          if (isDelete) {
            for (const [k, row] of db[table].entries()) {
              if (row[col] === val) db[table].delete(k);
            }
            return Promise.resolve({ error: null });
          }
          return chain;
        },
        ilike(col: string, val: any) {
          filters.push({ col, val, op: 'ilike' });
          return chain;
        },
        async maybeSingle() {
          const rows = execSelect();
          return { data: rows[0] ?? null, error: null };
        },
        async single() {
          if (pendingInsert) {
            if (table === 'family_members' && opts?.failMemberInsert) {
              return {
                data: null,
                error: { code: '23503', message: 'Simulated member insert failure' },
              };
            }
            const id = pendingInsert.id || `${table}-${db[table].size + 1}`;
            const row = { id, ...pendingInsert };
            db[table].set(id, row);
            return { data: row, error: null };
          }
          const rows = execSelect();
          return { data: rows[0] ?? null, error: null };
        },
        then(resolve: (value: any) => void) {
          if (pendingUpsert) {
            const id = pendingUpsert.payload.id;
            if (!db[table].has(id) || !pendingUpsert.upsertOpts?.ignoreDuplicates) {
              db[table].set(id, { ...pendingUpsert.payload });
            }
            return resolve({ error: null });
          }
          if (isHeadCount) {
            const rows = execSelect();
            return resolve({ count: rows.length, error: null });
          }
          const rows = execSelect();
          return resolve({ data: rows, error: null });
        },
      };

      return chain;
    },
  } as any;
}

test('Família 1 — Criar família com usuário autenticado cria families + family_members', async () => {
  const db: InMemoryDb = {
    profiles: new Map(),
    families: new Map(),
    family_members: new Map(),
  };
  const admin = createMockSupabaseAdmin(db);

  const result = await createFamilyAuthoritative(admin, {
    userId: 'user-ana',
    email: 'ana@exemplo.com',
    fullName: 'Ana Silva',
    familyName: 'Casa Ana e Bruno',
    displayName: 'Ana',
  });

  assert.equal(result.family.name, 'Casa Ana e Bruno');
  assert.equal(result.family.created_by, 'user-ana');
  assert.ok(result.family.invite_code && result.family.invite_code.length === 8);
  assert.equal(result.member.family_id, result.family.id);
  assert.equal(result.member.user_id, 'user-ana');
  assert.equal(result.member.role, 'admin');
  assert.equal(db.profiles.size, 1);
  assert.equal(db.families.size, 1);
  assert.equal(db.family_members.size, 1);
});

test('Família 2 — Falha parcial ao vincular membro executa rollback e não deixa família órfã', async () => {
  const db: InMemoryDb = {
    profiles: new Map(),
    families: new Map(),
    family_members: new Map(),
  };
  const admin = createMockSupabaseAdmin(db, { failMemberInsert: true });

  await assert.rejects(
    () =>
      createFamilyAuthoritative(admin, {
        userId: 'user-ana',
        email: 'ana@exemplo.com',
        fullName: 'Ana Silva',
        familyName: 'Família Teste Rollback',
        displayName: 'Ana',
      }),
    (err: any) => err instanceof FamilyServiceError && err.message.includes('Nenhuma alteração parcial')
  );

  // Nenhuma família incompleta deve permanecer no banco
  assert.equal(db.families.size, 0);
  assert.equal(db.family_members.size, 0);
});

test('Família 3 — Impedir criação duplicada para usuário já vinculado e limitar 2 integrantes', async () => {
  const db: InMemoryDb = {
    profiles: new Map(),
    families: new Map(),
    family_members: new Map(),
  };
  const admin = createMockSupabaseAdmin(db);

  const created = await createFamilyAuthoritative(admin, {
    userId: 'user-ana',
    email: 'ana@exemplo.com',
    fullName: 'Ana',
    familyName: 'Nossa Casa',
    displayName: 'Ana',
  });

  await assert.rejects(
    () =>
      createFamilyAuthoritative(admin, {
        userId: 'user-ana',
        email: 'ana@exemplo.com',
        fullName: 'Ana',
        familyName: 'Outra Casa',
        displayName: 'Ana',
      }),
    (err: any) => err instanceof FamilyServiceError && err.statusCode === 409
  );

  // Segundo integrante entra pelo código de convite
  const joined = await joinFamilyAuthoritative(admin, {
    userId: 'user-bruno',
    email: 'bruno@exemplo.com',
    fullName: 'Bruno',
    inviteCode: created.family.invite_code,
    displayName: 'Bruno',
  });
  assert.equal(joined.family.id, created.family.id);

  // Terceiro integrante é bloqueado
  await assert.rejects(
    () =>
      joinFamilyAuthoritative(admin, {
        userId: 'user-terceiro',
        email: 'terceiro@exemplo.com',
        fullName: 'Terceiro',
        inviteCode: created.family.invite_code,
        displayName: 'Terceiro',
      }),
    (err: any) => err instanceof FamilyServiceError && err.statusCode === 409
  );
});

test('Família 4 — Bloquear criação/vínculo sem autenticação válida', async () => {
  const missingAuth = await authenticateRequest(undefined);
  if (missingAuth.status !== 503) {
    assert.equal(missingAuth.status, 401);
  }
  assert.equal(missingAuth.context, null);
});

test('Família 5 — Verificar SQL seguro (SECURITY DEFINER, search_path, GRANT authenticated, RLS ativo)', () => {
  const fixSql = fs.readFileSync(
    path.resolve(process.cwd(), 'supabase/fix_create_family.sql'),
    'utf-8'
  );
  const fullSql = fs.readFileSync(
    path.resolve(process.cwd(), 'supabase/schema.sql'),
    'utf-8'
  );

  for (const sql of [fixSql, fullSql]) {
    assert.ok(sql.includes('SECURITY DEFINER'));
    assert.ok(sql.includes('SET search_path = public, extensions'));
    assert.ok(sql.includes('gen_random_uuid()'));
    assert.ok(!sql.includes('gen_random_bytes('), 'Não deve depender de gen_random_bytes sem qualificação');
    assert.ok(sql.includes('GRANT EXECUTE ON FUNCTION public.create_family_with_member(TEXT, TEXT) TO authenticated'));
    assert.ok(sql.includes('GRANT EXECUTE ON FUNCTION public.join_family_by_code(TEXT, TEXT) TO authenticated'));
  }

  assert.ok(fullSql.includes('ALTER TABLE public.families ENABLE ROW LEVEL SECURITY'));
  assert.ok(fullSql.includes('ALTER TABLE public.family_members ENABLE ROW LEVEL SECURITY'));
});

test('Família 6 — Detectar chave anon/publishable vs service_role e verificar GRANT/REVOKE no SQL', () => {
  const anonJwt = `eyJhbGciOiJIUzI1NiJ9.${Buffer.from(JSON.stringify({ role: 'anon' })).toString('base64url')}.sig`;
  const serviceJwt = `eyJhbGciOiJIUzI1NiJ9.${Buffer.from(JSON.stringify({ role: 'service_role' })).toString('base64url')}.sig`;

  assert.equal(isTrueServiceRoleKey(anonJwt), false);
  assert.equal(isTrueServiceRoleKey('sb_publishable_12345'), false);
  assert.equal(isTrueServiceRoleKey(''), false);
  assert.equal(isTrueServiceRoleKey(serviceJwt), true);
  assert.equal(isTrueServiceRoleKey('sb_secret_12345'), true);

  const permSql = fs.readFileSync(
    path.resolve(process.cwd(), 'supabase/fix_permissions.sql'),
    'utf-8'
  );
  const fullSql = fs.readFileSync(
    path.resolve(process.cwd(), 'supabase/schema.sql'),
    'utf-8'
  );

  for (const sql of [permSql, fullSql]) {
    assert.ok(sql.includes('GRANT USAGE ON SCHEMA public TO authenticated, service_role'));
    assert.ok(sql.includes('GRANT SELECT, INSERT, UPDATE ON TABLE public.family_members TO authenticated'));
    assert.ok(sql.includes('FROM anon'));
    assert.ok(sql.includes('GRANT EXECUTE ON FUNCTION public.is_family_member(UUID) TO authenticated, service_role'));
  }
});

test('Família 7 — Criação em modo authenticated (isServiceRole=false) aciona RPC transacional com RLS', async () => {
  const db: InMemoryDb = {
    profiles: new Map(),
    families: new Map(),
    family_members: new Map(),
  };
  const mockClient = createMockSupabaseAdmin(db);
  mockClient.rpc = async (fnName: string, params: Record<string, string>) => {
    assert.equal(fnName, 'create_family_with_member');
    db.families.set('fam-rpc-1', {
      id: 'fam-rpc-1',
      name: params.p_family_name,
      invite_code: 'ABCD1234',
      created_by: 'user-ana',
    });
    db.family_members.set('mem-rpc-1', {
      id: 'mem-rpc-1',
      family_id: 'fam-rpc-1',
      user_id: 'user-ana',
      display_name: params.p_display_name,
      role: 'admin',
    });
    return {
      data: [{ family_id: 'fam-rpc-1', member_id: 'mem-rpc-1' }],
      error: null,
    };
  };

  const res = await createFamilyAuthoritative(mockClient, {
    userId: 'user-ana',
    email: 'ana@exemplo.com',
    fullName: 'Ana',
    familyName: 'Casa RPC',
    displayName: 'Ana',
    isServiceRole: false,
  });

  assert.equal(res.family.id, 'fam-rpc-1');
  assert.equal(res.member.id, 'mem-rpc-1');
});

