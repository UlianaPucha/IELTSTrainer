import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { ACCOUNT_A, CATALOG, REMOVE_IMPORTS, actAs, installTrainerSql, readTrainerSql, writeTrainerSql } from './trainerSqlFixtures.js'

let db
beforeEach(async () => {
  db = await PGlite.create()
  await installTrainerSql((sql) => db.exec(sql), { removeImports: false })
}, 20_000)
afterEach(async () => db?.close())

async function importObjects() {
  const { rows } = await db.query(`
    select to_regclass('public.data_imports') is not null as has_table,
      to_regprocedure('ielts_private.write_import(uuid,jsonb)') is not null as has_function,
      strpos(pg_get_functiondef('ielts_private.write(text,jsonb)'::regprocedure), 'data.import') > 0 as has_action
  `)
  return rows[0]
}

describe('L12. Каталог и миграция импорта', () => {
  it('повторно загружает три текста, сохраняя абзацы, слова, порядок ответов и ключи из JSON', async () => {
    await db.exec(await readTrainerSql(CATALOG))
    const source = JSON.parse(await readFile(new URL('../src/data/passages.json', import.meta.url), 'utf8'))
    const { rows } = await db.query('select id, title, topic, paragraphs, words from public.passages order by position')
    expect(source).toHaveLength(3)
    expect(rows).toEqual(source.map(({ id, title, topic, paragraphs, words }) => ({ id, title, topic, paragraphs, words })))
    for (const passage of source) {
      expect(passage.questions).toHaveLength(5)
      const { rows: questions } = await db.query(`
        select q.question_id as id, q.question_text as text, q.options, k.correct_option as answer
        from public.questions q
        join ielts_private.answer_keys k using (passage_id, question_id)
        where q.passage_id = $1 order by q.position
      `, [passage.id])
      expect(questions).toEqual(passage.questions)
      expect(questions.every(({ options }) => options.length === 4)).toBe(true)
    }
    const { rows: keys } = await db.query('select count(*)::integer as count from ielts_private.answer_keys')
    expect(keys).toEqual([{ count: 15 }])
  })

  it('дважды применяет миграцию пустого импорта и сохраняет обычную запись через RPC', async () => {
    const migration = await readTrainerSql(REMOVE_IMPORTS)
    await db.exec(migration)
    await db.exec(migration)
    expect(await importObjects()).toEqual({ has_table: false, has_function: false, has_action: false })

    await db.transaction(async (tx) => {
      await actAs(tx, ACCOUNT_A)
      await expect(writeTrainerSql(tx, 'view.save', { screen: 'list' }))
        .resolves.toMatchObject({ user_id: ACCOUNT_A, screen: 'list' })
    })
  })

  it('откатывает миграцию при наличии записи импорта и сохраняет объекты и данные', async () => {
    await db.query(`
      insert into public.data_imports (user_id, source_kind, source_id, decision)
      values ($1, 'mock', 'test-import', 'imported')
    `, [ACCOUNT_A])
    await expect(db.exec(await readTrainerSql(REMOVE_IMPORTS))).rejects.toThrow('public.data_imports contains records')
    await db.exec('rollback')

    expect(await importObjects()).toEqual({ has_table: true, has_function: true, has_action: true })
    expect((await db.query('select source_id, decision from public.data_imports')).rows)
      .toEqual([{ source_id: 'test-import', decision: 'imported' }])
  })
})
