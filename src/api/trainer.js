import { supabase } from './supabase.js'

export const EMPTY_DRAFT = { answers: {}, revision: null, checked: false }
const DEFAULT_VIEW = { screen: 'list', passageId: null }

async function read(request, signal) {
  const { data, error } = await (signal ? request.abortSignal(signal) : request)
  if (error) throw error
  return data
}

export const asView = (row) => row ? { screen: row.screen, passageId: row.passage_id } : DEFAULT_VIEW

export const asDraft = (row) => ({
  answers: row.answers, revision: row.revision, checked: row.checked_at !== null,
  score: row.score, total: row.total, correctOptions: row.correct_options,
})

export const asWord = (row) => ({
  id: row.id, word: row.word, translation: row.translation, example: row.example, status: row.status,
})

function asResult(row) {
  const imported = row.legacy_best !== null && (row.best === null || row.legacy_best > row.best)
  return { best: imported ? row.legacy_best : row.best, total: row.total, imported }
}

export async function loadResult(userId, passageId) {
  const row = await read(supabase.from('passage_results').select('best,total,legacy_best')
    .eq('user_id', userId).eq('passage_id', passageId).single())
  return asResult(row)
}

export async function loadCards(userId, signal) {
  const row = await read(supabase.from('card_sessions')
    .select('revision,answered,known,card_session_items(position,word_id)')
    .eq('user_id', userId).order('position', { referencedTable: 'card_session_items' }).maybeSingle(), signal)
  return row && {
    revision: row.revision, answered: row.answered, known: row.known,
    queue: row.card_session_items.map((item) => item.word_id),
  }
}

async function loadWords(userId, signal) {
  const pageSize = 300
  const words = []
  for (let start = 0; ; start += pageSize) {
    const page = await read(supabase.from('vocab_entries').select('id,word,translation,example,status')
      .eq('user_id', userId).order('added_at').order('id').range(start, start + pageSize - 1), signal)
    words.push(...page.map(asWord))
    if (page.length < pageSize) return words
  }
}

export async function loadTrainer(userId, signal) {
  const [catalog, view, drafts, vocab, results, cards] = await Promise.all([
    read(supabase.from('passages').select('id,title,topic,paragraphs,words,questions(question_id,question_text,options)')
      .order('position').order('position', { referencedTable: 'questions' }), signal),
    read(supabase.from('user_view').select('screen,passage_id').eq('user_id', userId).maybeSingle(), signal),
    read(supabase.from('reading_drafts').select('passage_id,answers,revision,checked_at,score,total,correct_options')
      .eq('user_id', userId), signal),
    loadWords(userId, signal),
    read(supabase.from('passage_results').select('passage_id,best,total,legacy_best').eq('user_id', userId), signal),
    loadCards(userId, signal),
  ])

  if (catalog.length === 0 || catalog.some(({ questions }) => questions.length === 0)) {
    throw new Error('catalog_missing')
  }

  const passages = catalog.map(({ questions, ...passage }) => ({
    ...passage,
    questions: questions.map((q) => ({ id: q.question_id, text: q.question_text, options: q.options })),
  }))

  return {
    passages, view: asView(view), vocab, cards,
    drafts: Object.fromEntries(drafts.map((row) => [row.passage_id, asDraft(row)])),
    results: Object.fromEntries(results.map((row) => [row.passage_id, asResult(row)])),
  }
}

export async function writeTrainer(userId, action, payload) {
  const { data: { session }, error } = await supabase.auth.getSession()
  if (error) throw error
  if (session?.user.id !== userId) throw new Error('session_changed')

  return read(supabase.rpc('ielts_write', { p_action: action, p_data: payload })
    .setHeader('Authorization', `Bearer ${session.access_token}`))
}
