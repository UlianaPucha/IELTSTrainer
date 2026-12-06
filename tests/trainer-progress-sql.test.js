import { PGlite } from '@electric-sql/pglite'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { ACCOUNT_A, actAs, installTrainerSql, writeTrainerSql } from './trainerSqlFixtures.js'

let db
beforeAll(async () => {
  db = await PGlite.create()
  await installTrainerSql((sql) => db.exec(sql))
}, 20_000)

beforeEach(async () => {
  await db.exec('begin')
  await actAs(db, ACCOUNT_A)
})
afterEach(async () => db.exec('rollback'))
afterAll(async () => db?.close())

function write(action, payload) {
  return writeTrainerSql(db, action, payload)
}

function addWord(word, translation = 'перевод') {
  return write('vocab.add', { word, translation, example: 'An example.', passage_id: 'urban-bees' })
}

function answer({ revision }, wordId, isKnown) {
  return write('cards.answer', { revision, word_id: wordId, is_known: isKnown })
}

async function expectRejected(pending, expected) {
  await db.exec('savepoint expected_rejection')
  try {
    await expect(pending()).rejects.toMatchObject(expected)
  } finally {
    await db.exec('rollback to savepoint expected_rejection; release savepoint expected_rejection')
  }
}

async function actualCardState() {
  const { rows } = await db.query(`
    select revision, answered, known, array(
      select word_id from public.card_session_items order by position
    ) as queue from public.card_sessions
  `)
  return rows[0]
}

async function wordStatuses() {
  const { rows } = await db.query('select id, status from public.vocab_entries')
  return Object.fromEntries(rows.map(({ id, status }) => [id, status]))
}

describe('L4. Устаревшие ревизии в базе', () => {
  it('отвергает повтор старой команды карточки и сохраняет следующий элемент очереди и счёт', async () => {
    await addWord('bee')
    await addWord('garden')
    const started = await write('cards.start', { all_words: false })
    const [first, second] = started.queue
    const advanced = await answer(started, first, true)

    await expectRejected(() => answer(started, first, false), { code: 'P0001', message: 'card_session_changed' })

    expect(await actualCardState()).toEqual({ revision: advanced.revision, answered: 1, known: 1, queue: [second] })
    expect(await wordStatuses()).toEqual({ [first]: 'known', [second]: 'learning' })
  })
})

describe('L7. Атомарный ответ и следующая сессия', () => {
  it('двигает очередь, счёт и статус слова одновременно и возвращает неизвестное слово в следующую сессию', async () => {
    await addWord('bee')
    await addWord('garden')
    const started = await write('cards.start', { all_words: false })
    const [first, second] = started.queue
    const one = await answer(started, first, true)

    expect(one.revision).not.toBe(started.revision)
    expect(await actualCardState()).toEqual({ revision: one.revision, answered: 1, known: 1, queue: [second] })
    expect(await wordStatuses()).toEqual({ [first]: 'known', [second]: 'learning' })

    const two = await answer(one, second, false)
    expect(two.revision).not.toBe(one.revision)
    expect(await actualCardState()).toEqual({ revision: two.revision, answered: 2, known: 1, queue: [] })
    expect(await wordStatuses()).toEqual({ [first]: 'known', [second]: 'learning' })
    await write('cards.finish', { revision: two.revision })
    expect((await write('cards.start', { all_words: false })).queue).toEqual([second])
  })

  it('возвращает выученное слово в «учу» после ответа «Не знаю» в режиме всех слов', async () => {
    const word = await addWord('bee')
    const started = await write('cards.start', {})
    const first = await answer(started, word.id, true)
    await write('cards.finish', { revision: first.revision })

    expect(await write('cards.start', {})).toBeNull()
    const repeat = await write('cards.start', { all_words: true })
    const missed = await answer(repeat, word.id, false)

    expect(await actualCardState()).toEqual({ revision: missed.revision, answered: 1, known: 0, queue: [] })
    expect(await wordStatuses()).toEqual({ [word.id]: 'learning' })
  })
})

describe('L9. Дубликат и удаление слова', () => {
  it('нормализует слово и сохраняет исходный перевод при повторном добавлении', async () => {
    const first = await addWord('  Bee  ', 'пчела')
    const duplicate = await addWord('BEE', 'другой перевод')

    expect(first).toMatchObject({ word: 'bee', translation: 'пчела' })
    expect(duplicate).toEqual(first)
    expect((await db.query('select word, translation from public.vocab_entries')).rows)
      .toEqual([{ word: 'bee', translation: 'пчела' }])
  })

  it('отклоняет пробельный перевод и не добавляет слово', async () => {
    await expectRejected(() => addWord('bee', '   '), { code: '23514' })
    expect(await wordStatuses()).toEqual({})
  })

  it('убирает удалённую карточку из очереди, а повтор удаления не меняет сессию', async () => {
    await addWord('bee')
    await addWord('garden')
    const started = await write('cards.start', {})
    const [removed, remaining] = started.queue

    await write('vocab.delete', { id: removed })
    const afterDelete = await actualCardState()
    expect(afterDelete).toMatchObject({ queue: [remaining], answered: 0, known: 0 })
    expect(afterDelete.revision).not.toBe(started.revision)
    expect(await wordStatuses()).toEqual({ [remaining]: 'learning' })

    await write('vocab.delete', { id: removed })
    expect(await actualCardState()).toEqual(afterDelete)
  })
})

describe('L11. Границы SQL-сессии карточек', () => {
  it('при пустом словаре возвращает null без пустой сессии', async () => {
    expect(await write('cards.start', {})).toBeNull()
    expect(await actualCardState()).toBeUndefined()
  })

  it('разрешает завершить сессию и перейти в словарь только после последнего ответа', async () => {
    const word = await addWord('bee')
    await write('view.save', { screen: 'cards', passage_id: 'urban-bees' })
    const started = await write('cards.start', {})
    await expectRejected(() => write('cards.finish', { revision: started.revision }), {
      code: 'P0001', message: 'card_session_incomplete',
    })
    expect(await actualCardState()).toMatchObject({ queue: [word.id], answered: 0, known: 0 })
    expect((await db.query('select screen from public.user_view')).rows).toEqual([{ screen: 'cards' }])

    const completed = await answer(started, word.id, true)
    expect(await write('cards.finish', { revision: completed.revision })).toBeNull()
    expect(await actualCardState()).toBeUndefined()
    expect((await db.query('select screen, passage_id from public.user_view')).rows)
      .toEqual([{ screen: 'vocab', passage_id: 'urban-bees' }])
  })
})
