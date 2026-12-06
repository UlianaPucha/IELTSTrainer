import { readFile } from 'node:fs/promises'

export const ACCOUNT_A = '00000000-0000-4000-8000-000000000001'
export const ACCOUNT_B = '00000000-0000-4000-8000-000000000002'
export const CATALOG = '02_ielts_catalog.sql'
export const REMOVE_IMPORTS = '03_remove_data_imports.sql'

const authFixtures = `
  create role anon;
  create role authenticated;
  create schema auth;
  create table auth.users (id uuid primary key);
  create function auth.uid() returns uuid language sql stable as $$
    select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
  $$;
  insert into auth.users (id) values ('${ACCOUNT_A}'), ('${ACCOUNT_B}');
`

export function readTrainerSql(file) {
  return readFile(new URL('../supabase/drafts/' + file, import.meta.url), 'utf8')
}

export async function installTrainerSql(execute, { removeImports = true } = {}) {
  await execute(authFixtures)
  await execute(await readTrainerSql('01_ielts_schema.sql'))
  await execute(await readTrainerSql(CATALOG))
  if (removeImports) await execute(await readTrainerSql(REMOVE_IMPORTS))
}

export async function actAs(db, userId = null) {
  await db.query(userId ? 'set local role authenticated' : 'set local role anon')
  await db.query("select set_config('request.jwt.claim.sub', $1, true)", [userId ?? ''])
}

export async function writeTrainerSql(db, action, payload) {
  const { rows } = await db.query('select public.ielts_write($1, $2::jsonb) as value', [action, payload])
  return rows[0].value
}
