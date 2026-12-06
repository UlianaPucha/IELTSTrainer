import { randomUUID } from 'node:crypto'
import { mkdtemp } from 'node:fs/promises'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import EmbeddedPostgres from 'embedded-postgres'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import { ACCOUNT_A, actAs, installTrainerSql, writeTrainerSql } from './trainerSqlFixtures.js'

const HOST = '127.0.0.1'
const clients = []
let cluster
let started = false
let observer
let first
let second

function freePort() {
  const server = createServer()
  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, HOST, () => {
      const { port } = server.address()
      server.close((error) => error ? reject(error) : resolve(port))
    })
  })
}

async function connect() {
  const client = cluster.getPgClient('postgres', HOST)
  await client.connect()
  clients.push(client)
  return client
}

beforeAll(async () => {
  const port = await freePort()
  const databaseDir = await mkdtemp(join(tmpdir(), 'ielts-test-postgres-'))
  // Windows initdb can reject a non-ASCII binary path in UTF-8 mode. This test
  // uses numeric answers and ASCII IDs; the catalog and text tests run in UTF-8.
  const encoding = process.platform === 'win32' ? 'SQL_ASCII' : 'UTF8'
  cluster = new EmbeddedPostgres({
    databaseDir,
    port,
    password: randomUUID(),
    persistent: false,
    autoRehydrateSymlinks: true,
    initdbFlags: ['--no-sync', '--locale=C', '--lc-messages=C', '--encoding=' + encoding],
    postgresFlags: ['-h', HOST, '-c', 'statement_timeout=6000'],
    onLog: () => {},
  })
  await cluster.initialise()
  await cluster.start()
  started = true
  observer = await connect()
  await installTrainerSql((sql) => observer.query(sql))
  first = await connect()
  second = await connect()
}, 40_000)

afterAll(async () => {
  try {
    await Promise.all(clients.map((client) => client.end()))
  } finally {
    if (started) await cluster.stop()
  }
}, 10_000)

it('L4. Из двух параллельных записей с одной ревизией применяет только первую', async () => {
  await first.query('begin')
  await second.query('begin')
  await actAs(first, ACCOUNT_A)
  await actAs(second, ACCOUNT_A)
  const command = { passage_id: 'urban-bees', question_id: 'q1', revision: null }
  const saved = await writeTrainerSql(first, 'reading.answer', { ...command, option: 0 })
  const { rows: [{ pid }] } = await second.query('select pg_backend_pid() as pid')
  const competing = writeTrainerSql(second, 'reading.answer', { ...command, option: 1 })
    .then((result) => ({ result }), (error) => ({ error }))

  try {
    // Both connections are live while the second transaction waits for the account lock.
    await vi.waitFor(async () => {
      const { rows } = await observer.query(
        "select granted from pg_locks where pid = $1 and locktype = 'advisory'",
        [pid],
      )
      expect(rows).toEqual([{ granted: false }])
    }, { timeout: 3000 })
  } finally {
    await first.query('commit')
  }

  expect(await competing).toMatchObject({ error: { code: 'P0001', message: 'reading_draft_changed' } })
  await second.query('rollback')
  const { rows } = await observer.query('select answers, revision from public.reading_drafts where user_id = $1', [ACCOUNT_A])
  expect(rows).toEqual([{ answers: { q1: 0 }, revision: saved.revision }])
}, 12_000)
