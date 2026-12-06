import { PGlite } from '@electric-sql/pglite'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { ACCOUNT_A, ACCOUNT_B, actAs as selectAccount, installTrainerSql, writeTrainerSql } from './trainerSqlFixtures.js'

const PASSAGE_ID = 'urban-bees'
const CORRECT_OPTIONS = { q1: 1, q2: 0, q3: 2, q4: 3, q5: 1 }
const PERSONAL_TABLES = [
  'vocab_entries',
  'reading_drafts',
  'passage_results',
  'user_view',
  'card_sessions',
  'card_session_items',
]

let db

beforeAll(async () => {
  db = await PGlite.create()
  await installTrainerSql((sql) => db.exec(sql))
}, 20_000)

beforeEach(async () => {
  await db.exec('begin')
})

afterEach(async () => {
  await db.exec('rollback')
})

afterAll(async () => {
  await db?.close()
})

function actAs(userId) {
  return selectAccount(db, userId)
}

function write(action, payload) {
  return writeTrainerSql(db, action, payload)
}

async function expectDatabaseError(run, error) {
  await db.exec('savepoint expected_error')
  try {
    await expect(run()).rejects.toMatchObject(error)
  } finally {
    await db.exec('rollback to savepoint expected_error; release savepoint expected_error')
  }
}

async function saveAnswers(answers, revision = null) {
  let draft
  for (const [question_id, option] of Object.entries(answers)) {
    draft = await write('reading.answer', { passage_id: PASSAGE_ID, revision, question_id, option })
    revision = draft.revision
  }
  return draft
}

function checkAnswers(draft) {
  return write('reading.check', { passage_id: PASSAGE_ID, revision: draft.revision })
}

async function readDraft() {
  const { rows } = await db.query(
    'select to_jsonb(draft) as value from public.reading_drafts as draft where passage_id = $1',
    [PASSAGE_ID],
  )
  return rows[0].value
}

async function readResults() {
  const { rows } = await db.query(
    'select best, total from public.passage_results where passage_id = $1',
    [PASSAGE_ID],
  )
  return rows
}

function addWord(word, translation) {
  return write('vocab.add', { word, translation, example: 'Bees visit rooftops.', passage_id: PASSAGE_ID })
}

describe('L1. Изоляция данных аккаунтов', () => {
  beforeEach(async () => {
    for (const [userId, translation] of [[ACCOUNT_A, 'крыши A'], [ACCOUNT_B, 'крыши B']]) {
      await actAs(userId)
      await addWord('rooftops', translation)
      await checkAnswers(await saveAnswers(CORRECT_OPTIONS))
      await write('view.save', { screen: 'cards', passage_id: PASSAGE_ID })
      await write('cards.start', { all_words: false })
    }
  })

  it('отказывает гостю в чтении каталога и личных таблиц и в вызове записи', async () => {
    await actAs()

    for (const table of ['passages', 'questions', ...PERSONAL_TABLES]) {
      await expectDatabaseError(() => db.query('select * from public.' + table), { code: '42501' })
    }
    await expectDatabaseError(() => write('view.save', { screen: 'list' }), { code: '42501' })
  })

  it.each([
    { account: 'A', userId: ACCOUNT_A },
    { account: 'B', userId: ACCOUNT_B },
  ])('показывает аккаунту $account общий каталог и только его строки во всех шести личных таблицах', async ({ userId }) => {
    await actAs(userId)

    const { rows: passages } = await db.query('select id from public.passages order by position')
    expect(passages.map(({ id }) => id)).toEqual(['urban-bees', 'salt-history', 'sleep-memory'])
    const { rows: questions } = await db.query('select count(*)::integer as count from public.questions')
    expect(questions).toEqual([{ count: 15 }])
    for (const table of PERSONAL_TABLES) {
      const { rows } = await db.query('select user_id from public.' + table)
      expect(rows, table).toEqual([{ user_id: userId }])
    }
  })

  it('отказывает вошедшему аккаунту в чтении закрытого ключа ответов', async () => {
    await actAs(ACCOUNT_A)

    await expectDatabaseError(() => db.query('select * from ielts_private.answer_keys'), { code: '42501' })
  })

  it('отказывает в прямом изменении даже собственного результата', async () => {
    await actAs(ACCOUNT_A)

    await expectDatabaseError(() => db.query('update public.passage_results set best = 0'), { code: '42501' })
    expect(await readResults()).toEqual([{ best: 5, total: 5 }])
  })

  it('сохраняет слово через RPC только у активного аккаунта', async () => {
    await actAs(ACCOUNT_A)
    const added = await addWord('beehives', 'ульи')
    expect(added).toMatchObject({ user_id: ACCOUNT_A, word: 'beehives', translation: 'ульи' })

    const vocabQuery = 'select word, translation from public.vocab_entries order by word'
    expect((await db.query(vocabQuery)).rows).toEqual([
      { word: 'beehives', translation: 'ульи' },
      { word: 'rooftops', translation: 'крыши A' },
    ])
    await actAs(ACCOUNT_B)
    expect((await db.query(vocabQuery)).rows).toEqual([{ word: 'rooftops', translation: 'крыши B' }])
  })
})

describe('L2. Серверный счёт, разбор и лучший результат', () => {
  it.each([0, 4, 5])('выставляет %i из 5 и открывает верные варианты только в разборе', async (score) => {
    await actAs(ACCOUNT_A)
    const answers = Object.fromEntries(Object.entries(CORRECT_OPTIONS).map(([id, option], index) => [
      id,
      index < score ? option : (option + 1) % 4,
    ]))
    const draft = await saveAnswers(answers)
    expect(draft).toMatchObject({ checked_at: null, score: null, total: null, correct_options: null })
    expect(await readResults()).toEqual([])

    const checked = await checkAnswers(draft)

    expect(checked).toMatchObject({
      answers,
      checked_at: expect.any(String),
      score,
      total: 5,
      correct_options: CORRECT_OPTIONS,
    })
    expect(await readDraft()).toEqual(checked)
    expect(await readResults()).toEqual([{ best: score, total: 5 }])
  })

  it('отклоняет изменение уже разобранного ответа и сохраняет разбор', async () => {
    await actAs(ACCOUNT_A)
    const checked = await checkAnswers(await saveAnswers(CORRECT_OPTIONS))

    await expectDatabaseError(
      () => write('reading.answer', { passage_id: PASSAGE_ID, revision: checked.revision, question_id: 'q1', option: 0 }),
      { code: 'P0001', message: 'reading_already_checked' },
    )
    expect(await readDraft()).toEqual(checked)
    expect(await readResults()).toEqual([{ best: 5, total: 5 }])
  })

  it('сбрасывает разбор и сохраняет рекорд 5 из 5 после следующей попытки на 4 из 5', async () => {
    await actAs(ACCOUNT_A)
    const checked = await checkAnswers(await saveAnswers(CORRECT_OPTIONS))

    const reset = await write('reading.reset', { passage_id: PASSAGE_ID, revision: checked.revision })
    expect(reset).toMatchObject({ answers: {}, checked_at: null, score: null, total: null, correct_options: null })
    expect(await readDraft()).toEqual(reset)
    expect(await readResults()).toEqual([{ best: 5, total: 5 }])

    const next = await saveAnswers({ ...CORRECT_OPTIONS, q5: 0 }, reset.revision)
    expect(await checkAnswers(next)).toMatchObject({ score: 4, total: 5 })
    expect(await readResults()).toEqual([{ best: 5, total: 5 }])
  })

  it('отклоняет проверку с четырьмя ответами и сохраняет черновик без результата', async () => {
    await actAs(ACCOUNT_A)
    const draft = await saveAnswers({ q1: 1, q2: 0, q3: 2, q4: 3 })

    await expectDatabaseError(() => checkAnswers(draft), { code: '22023', message: 'answers_incomplete' })
    expect(await readDraft()).toEqual(draft)
    expect(await readResults()).toEqual([])
  })

  it.each([
    { scenario: 'вариант 4 вне A–D', questionId: 'q2', option: 4 },
    { scenario: 'вопрос из другого текста', questionId: 'salt-only', option: 0 },
  ])('отклоняет некорректный ответ и сохраняет черновик: $scenario', async ({ questionId, option }) => {
    // The catalog reuses q1–q5 for each passage, so add a question unique to the other passage.
    await db.exec(`
      insert into public.questions (passage_id, question_id, position, question_text, options)
      values ('salt-history', 'salt-only', 6, 'Other passage question', array['A', 'B', 'C', 'D'])
    `)
    await actAs(ACCOUNT_A)
    const draft = await saveAnswers({ q1: 1 })

    await expectDatabaseError(
      () => write('reading.answer', { passage_id: PASSAGE_ID, revision: draft.revision, question_id: questionId, option }),
      { code: '22023', message: 'invalid_question_or_option' },
    )
    expect(await readDraft()).toEqual(draft)
    expect(await readResults()).toEqual([])
  })
})
