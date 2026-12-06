import { beforeEach, describe, expect, it, vi } from 'vitest'
import { supabase } from '../src/api/supabase.js'
import { loadResult, loadTrainer } from '../src/api/trainer.js'

vi.mock('../src/api/supabase.js', () => ({ supabase: { from: vi.fn() } }))

const passageRow = { id: 'one', questions: [{ question_id: 'q1', question_text: 'Question', options: ['A', 'B', 'C', 'D'] }] }

function queryFor(data) {
  const query = {
    select: vi.fn(() => query),
    eq: vi.fn(() => query),
    order: vi.fn(() => query),
    single: vi.fn(() => query),
    maybeSingle: vi.fn(() => query),
    then: (resolve) => Promise.resolve({ data, error: null }).then(resolve),
  }
  return query
}

function mockCatalog(catalog, vocabulary = []) {
  const vocabularyQuery = queryFor(null)
  vocabularyQuery.range = vi.fn((start, end) => Promise.resolve({ data: vocabulary.slice(start, end + 1), error: null }))
  const tables = {
    passages: queryFor(catalog),
    user_view: queryFor(null),
    reading_drafts: queryFor([]),
    vocab_entries: vocabularyQuery,
    passage_results: queryFor([]),
    card_sessions: queryFor(null),
  }
  supabase.from.mockImplementation((table) => tables[table])
  return vocabularyQuery
}

beforeEach(() => vi.resetAllMocks())

describe('L10. Доступность каталога', () => {
  it.each([
    { situation: 'нет текстов', catalog: [] },
    { situation: 'нет вопросов у текста', catalog: [{ ...passageRow, questions: [] }] },
  ])('останавливает загрузку с catalog_missing, если $situation', async ({ catalog }) => {
    mockCatalog(catalog)
    await expect(loadTrainer('account-a')).rejects.toThrow('catalog_missing')
  })
})

describe('L14. Страницы словаря', () => {
  it.each([299, 300, 301])('возвращает %i записей в порядке выборки без пропусков и дублей', async (size) => {
    const records = Array.from({ length: size }, (_, i) => ({
      id: 'word-' + i,
      word: 'word' + i,
      translation: 'перевод',
      example: 'An example.',
      status: 'learning',
    }))
    const query = mockCatalog([passageRow], records)

    const { vocab } = await loadTrainer('account-a')
    expect(vocab).toEqual(records)
    expect(query.eq).toHaveBeenCalledWith('user_id', 'account-a')
    expect(query.order.mock.calls).toEqual([['added_at'], ['id'], ...(size >= 300 ? [['added_at'], ['id']] : [])])
    expect(query.range.mock.calls).toEqual(size < 300 ? [[0, 299]] : [[0, 299], [300, 599]])
  })
})

describe('L16. Исторический и обычный рекорд', () => {
  it.each([
    { best: null, legacy: 3, score: 3, imported: true },
    { best: 2, legacy: 4, score: 4, imported: true },
    { best: 4, legacy: 4, score: 4, imported: false },
    { best: 5, legacy: 3, score: 5, imported: false },
  ])('при обычном $best и историческом $legacy отдаёт $score, пометка о переносе: $imported', async ({ best, legacy, score, imported }) => {
    supabase.from.mockReturnValue(queryFor({ best, total: 5, legacy_best: legacy }))
    await expect(loadResult('account-a', 'one')).resolves.toEqual({ best: score, total: 5, imported })
  })
})
