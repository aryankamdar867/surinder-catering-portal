// Local PostgreSQL (PGlite, in-memory) that imitates the parts of Supabase the migrations
// rely on: the anon / authenticated / service_role roles with Supabase's default grants,
// auth.users + auth.uid(), and stub storage tables. Every migration in supabase/migrations
// is then applied in filename order, exactly as in the SQL editor.
//
// Nothing here talks to a real Supabase project. No keys are read.
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { PGlite } from '@electric-sql/pglite'

const MIGRATIONS_DIR = fileURLToPath(new URL('../../supabase/migrations/', import.meta.url))

const SUPABASE_STUB = `
create role anon nologin noinherit;
create role authenticated nologin noinherit;
create role service_role nologin noinherit bypassrls;

create schema auth;
create table auth.users (
  id uuid primary key default gen_random_uuid(),
  email text,
  raw_user_meta_data jsonb not null default '{}'::jsonb,
  banned_until timestamptz,
  created_at timestamptz not null default now()
);
create function auth.uid() returns uuid language sql stable as $$
  select nullif(coalesce(current_setting('request.jwt.claim.sub', true),
                         (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')), '')::uuid
$$;
create function auth.role() returns text language sql stable as $$
  select nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role'
$$;
grant usage on schema auth to anon, authenticated, service_role;
grant execute on all functions in schema auth to anon, authenticated, service_role;

create schema storage;
create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint,
                              allowed_mime_types text[]);
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text);
alter table storage.objects enable row level security;

-- Supabase's defaults: the API roles can use public, and new tables, functions and sequences
-- are granted to them automatically. Migrations must revoke what they don't want.
grant usage on schema public to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
create publication supabase_realtime;
`

export function migrationFiles() {
  return readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith('.sql')).sort()
}

/** A fresh database with every migration applied (optionally only those before `until`). */
export async function createDatabase({ until } = {}) {
  const db = new PGlite()
  await db.exec(SUPABASE_STUB)
  for (const file of migrationFiles()) {
    if (until && file >= until) break
    try {
      await db.exec(readFileSync(join(MIGRATIONS_DIR, file), 'utf8'))
    } catch (err) {
      throw new Error(`Migration ${file} failed: ${err.message}`, { cause: err })
    }
  }
  return db
}

/** Creates an auth user (the trigger makes the profile). Returns its id. */
export async function createUser(db, email, { fullName = email.split('@')[0], role = null, phone = null } = {}) {
  const meta = { full_name: fullName, ...(phone ? { phone } : {}) }
  const { rows } = await db.query('insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning id', [email, meta])
  const id = rows[0].id
  if (role) await db.query('update public.profiles set role = $1 where id = $2', [role, id])
  return id
}

/**
 * Runs `fn(tx)` inside a transaction as an API caller, the way PostgREST does:
 * `set local role` plus the JWT claims. `who` is a user id, 'anon' or 'service_role'.
 * The transaction is committed unless fn throws (then it rolls back and rethrows).
 * Statements refused inside fn are rolled back individually (see isolate()).
 */
export async function as(db, who, fn) {
  return db.transaction(async (tx) => {
    if (who === 'anon') {
      await tx.exec(`set local role anon; select set_config('request.jwt.claims', '{"role":"anon"}', true);`)
    } else if (who === 'service_role') {
      await tx.exec(`set local role service_role; select set_config('request.jwt.claims', '{"role":"service_role"}', true);`)
    } else {
      await tx.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: who, role: 'authenticated' })])
      await tx.exec('set local role authenticated')
    }
    return fn(isolate(tx))
  })
}

// Each statement runs in its own savepoint, like one PostgREST request: a refused
// statement is rolled back on its own and the test can carry on in the same session.
let savepoints = 0
function isolate(tx) {
  const wrap = (method) => async (...args) => {
    const name = `sp_${++savepoints}`
    await tx.exec(`savepoint ${name}`)
    try {
      const result = await tx[method](...args)
      await tx.exec(`release savepoint ${name}`)
      return result
    } catch (err) {
      await tx.exec(`rollback to savepoint ${name}`)
      throw err
    }
  }
  return { query: wrap('query'), exec: wrap('exec') }
}

/** Expects `promise` to fail; returns the error. Optionally checks its SQLSTATE. */
export async function rejects(promise, code) {
  try {
    await promise
  } catch (err) {
    if (code && err.code !== code) throw new Error(`Expected SQLSTATE ${code}, got ${err.code}: ${err.message}`, { cause: err })
    return err
  }
  throw new Error('Expected the statement to be refused, but it succeeded')
}
