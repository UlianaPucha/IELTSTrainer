import { useEffect, useRef, useState } from 'react'
import { Affix, Button, Text } from '@mantine/core'
import { authCallbackCode, supabase } from './api/supabase.js'
import { EMPTY_DRAFT, asDraft, asView, asWord, loadCards, loadResult, loadTrainer, writeTrainer } from './api/trainer.js'
import { completeAuthLink, isRecoverySession, logout, rememberRecovery } from './auth.js'
import SaveFeedback from './components/SaveFeedback.jsx'
import Auth, { RecoveryPassword } from './screens/Auth.jsx'
import PassageList from './screens/PassageList.jsx'
import Reading from './screens/Reading.jsx'
import Vocabulary from './screens/Vocabulary.jsx'
import Flashcards from './screens/Flashcards.jsx'

const SAVE_POSITION = {
  left: 'var(--mantine-spacing-md)',
  right: 'var(--mantine-spacing-md)',
  bottom: 'calc(var(--bottom-bar-height) + var(--mantine-spacing-sm))',
}

const CONFLICTS = new Set(['reading_draft_changed', 'card_session_changed', 'learning_words_available'])

function TopBar({ children }) {
  return (
    <header className={children ? 'topbar has-nav' : 'topbar'}>
      <span className="brand">IELTS Reading</span>
      {children}
    </header>
  )
}

export default function App() {
  const [session, setSession] = useState(undefined)
  const [emailLink, setEmailLink] = useState(authCallbackCode ? 'checking' : 'ready')

  useEffect(() => {
    if (!supabase) return
    let active = true
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, next) => {
      if (event === 'PASSWORD_RECOVERY') rememberRecovery(next)
      setSession(next ?? null)
    })
    if (authCallbackCode) {
      completeAuthLink().then(
        (next) => {
          if (!active) return
          setSession(next)
          setEmailLink('ready')
        },
        () => { if (active) setEmailLink('invalid') },
      )
    }
    return () => {
      active = false
      subscription.unsubscribe()
    }
  }, [])

  const recovering = isRecoverySession(session)
  if (session?.user && emailLink === 'ready' && !recovering) {
    return <Trainer key={session.user.id} userId={session.user.id} />
  }

  return (
    <div className="app">
      <TopBar />
      <main>
        {!supabase ? (
          <p className="form-error" role="alert">Проверьте URL и публичный ключ Supabase в настройках приложения.</p>
        ) : session === undefined || emailLink === 'checking' ? (
          <Text role="status">Проверяем вход…</Text>
        ) : recovering && emailLink === 'ready' ? (
          <RecoveryPassword key={session.user.id} session={session} />
        ) : (
          <Auth invalidLink={emailLink === 'invalid'} onSignedIn={() => setEmailLink('ready')} />
        )}
      </main>
    </div>
  )
}

function loadErrorMessage(error) {
  if (error.message === 'catalog_missing') return 'Учебные тексты ещё не загружены в Supabase.'
  if (['PGRST205', '42P01', '42501'].includes(error.code)) {
    return 'Не удалось открыть данные. Проверьте таблицы и правила доступа в Supabase.'
  }
  return 'Не удалось загрузить данные. Проверьте соединение и повторите попытку.'
}

function Trainer({ userId }) {
  const [data, setData] = useState(null)
  const [loadError, setLoadError] = useState('')
  const [loadAttempt, setLoadAttempt] = useState(0)
  const [save, setSave] = useState(null)
  const [notice, setNotice] = useState(null)
  const [exit, setExit] = useState(null)
  const busy = useRef(false)

  useEffect(() => {
    const controller = new AbortController()
    loadTrainer(userId, controller.signal).then(
      (snapshot) => { if (!controller.signal.aborted) setData(snapshot) },
      (error) => { if (!controller.signal.aborted) setLoadError(loadErrorMessage(error)) },
    )
    return () => controller.abort()
  }, [userId, loadAttempt])

  useEffect(() => {
    if (!notice?.saved) return
    const timer = setTimeout(() => setNotice(null), 2400)
    return () => clearTimeout(timer)
  }, [notice])

  async function leave() {
    if (busy.current) return
    busy.current = true
    setExit({ pending: true })
    try {
      const { error } = await logout()
      if (error) throw error
      setExit(null)
    } catch {
      setExit({ error: 'Не удалось выйти. Проверьте соединение и повторите попытку.' })
    } finally {
      busy.current = false
    }
  }

  async function execute(job) {
    if (busy.current) return
    busy.current = true
    setNotice(null)
    setSave({ job })
    try {
      if (!job.confirmed) {
        job.response = await writeTrainer(userId, job.action, job.payload)
        job.confirmed = true
      }
      const update = await job.apply(job.response)
      setData(update)
      setSave(null)
      setNotice({ saved: true, text: 'Сохранено.' })
    } catch (error) {
      if (!job.confirmed && error.code === 'P0001' && CONFLICTS.has(error.message)) {
        try {
          const fresh = await loadTrainer(userId)
          setData((prev) => ({ ...fresh, view: prev.view }))
          const { passage_id: passageId, question_id: questionId, option } = job.payload
          const current = fresh.drafts[passageId] ?? EMPTY_DRAFT

          if (job.action === 'reading.answer' && current.answers[questionId] === option) {
            setSave(null)
            setNotice({ saved: true, text: 'Сохранено.' })
          } else if (job.action === 'reading.answer' && !current.checked) {
            job.payload = { ...job.payload, revision: current.revision }
            setSave({ job, error: 'Ответы изменились в другой вкладке. Проверьте выбор и повторите сохранение.' })
          } else {
            setSave(null)
            setNotice({ text: 'Данные обновились в другой вкладке. Проверьте текущее состояние и повторите действие.' })
          }
          return
        } catch {
          // При сбое чтения сохраняем запрос, чтобы пользователь мог повторить его.
        }
      }
      const message = job.confirmed
        ? 'Сохранено. Не удалось обновить экран. Повторите загрузку данных.'
        : 'Не удалось подтвердить сохранение. Проверьте соединение и повторите попытку.'
      setSave({ job, error: message })
    } finally {
      busy.current = false
    }
  }

  function saveChange(action, payload, apply) {
    if (save || exit?.pending) return
    void execute({ action, payload, apply, confirmed: false })
  }

  function navigate(screen, passageId = data.view.passageId) {
    if (screen === data.view.screen && passageId === data.view.passageId) return
    saveChange('view.save', { screen, passage_id: passageId }, (row) => (prev) => ({ ...prev, view: asView(row) }))
  }

  function changeReading(action, options) {
    saveChange(action, { passage_id: passage.id, revision: draft.revision, ...options }, async (row) => {
      const result = action === 'reading.check' ? await loadResult(userId, row.passage_id) : null
      return (prev) => ({
        ...prev,
        drafts: { ...prev.drafts, [row.passage_id]: asDraft(row) },
        results: result ? { ...prev.results, [row.passage_id]: result } : prev.results,
      })
    })
  }

  function addWord({ word, translation, example, passageId }) {
    saveChange('vocab.add', { word, translation, example, passage_id: passageId }, (row) => (prev) => ({
      ...prev,
      vocab: prev.vocab.some(({ id }) => id === row.id) ? prev.vocab : [...prev.vocab, asWord(row)],
    }))
  }

  function deleteWord(id) {
    saveChange('vocab.delete', { id }, async () => {
      const cards = await loadCards(userId)
      return (prev) => ({ ...prev, cards, vocab: prev.vocab.filter((word) => word.id !== id) })
    })
  }

  function startCards(allWords) {
    saveChange('cards.start', { all_words: allWords }, (cards) => (prev) => ({ ...prev, cards }))
  }

  function answerCard(wordId, isKnown) {
    saveChange('cards.answer', { revision: data.cards.revision, word_id: wordId, is_known: isKnown },
      (cards) => (prev) => ({
        ...prev, cards,
        vocab: prev.vocab.map((word) => word.id === wordId
          ? { ...word, status: isKnown ? 'known' : 'learning' }
          : word),
      }))
  }

  function finishCards() {
    saveChange('cards.finish', { revision: data.cards.revision }, () => (prev) => ({
      ...prev, cards: null, view: { ...prev.view, screen: 'vocab' },
    }))
  }

  const screen = data?.view.screen
  const passage = data?.passages.find((item) => item.id === data.view.passageId)
  const draft = data?.drafts[passage?.id] ?? EMPTY_DRAFT
  const locked = Boolean(save || exit?.pending)
  const reading = screen === 'reading' && passage
  const pendingAnswer = save?.job.action === 'reading.answer' && save.job.payload.passage_id === passage?.id
    ? save.job.payload
    : null
  const savingWord = save?.job.action === 'vocab.add' && reading
  const isListActive = screen === 'list' || screen === 'reading'
  const isVocabActive = screen === 'vocab' || screen === 'cards'
  const feedback = save ? (
    <SaveFeedback
      pending={!save.error}
      error={save.error}
      onRetry={() => void execute(save.job)}
      onDismiss={save.job.confirmed ? undefined : () => setSave(null)}
    />
  ) : null
  const floatingFeedback = savingWord ? null : feedback

  return (
    <div className="app">
      <TopBar>
        <nav>
          <Button variant={isListActive ? 'nav-active' : 'nav'} aria-current={isListActive ? 'page' : undefined}
            disabled={!data || locked} onClick={() => navigate('list')}>
            Тексты
          </Button>
          <Button variant={isVocabActive ? 'nav-active' : 'nav'} aria-current={isVocabActive ? 'page' : undefined}
            disabled={!data || locked} onClick={() => navigate('vocab')}>
            Словарь
          </Button>
          <Button variant="nav" loading={exit?.pending} disabled={Boolean(save && !save.error)} onClick={leave}>
            Выйти
          </Button>
        </nav>
      </TopBar>

      <main>
        {exit?.error && <p className="form-error" role="alert">{exit.error}</p>}
        {!data && (loadError ? (
          <SaveFeedback error={loadError} onRetry={() => {
            setLoadError('')
            setLoadAttempt((value) => value + 1)
          }} />
        ) : <Text role="status">Загружаем данные…</Text>)}
        {data && (screen === 'list' || (screen === 'reading' && !passage)) && (
          <PassageList passages={data.passages} results={data.results} disabled={locked}
            onOpen={(id) => navigate('reading', id)} />
        )}
        {reading && (
          <Reading
            key={passage.id}
            passage={passage}
            draft={draft}
            pendingAnswer={pendingAnswer}
            disabled={locked}
            wordFeedback={savingWord ? feedback : null}
            onAnswer={(questionId, option) => changeReading('reading.answer', { question_id: questionId, option })}
            onCheck={() => changeReading('reading.check')}
            onRetry={() => changeReading('reading.reset')}
            vocab={data.vocab}
            onAddWord={addWord}
            onBack={() => navigate('list')}
            onToVocab={() => navigate('vocab')}
          />
        )}
        {screen === 'vocab' && (
          <Vocabulary vocab={data.vocab} disabled={locked} onDelete={deleteWord}
            onReview={() => navigate('cards')} onToTexts={() => navigate('list')} />
        )}
        {screen === 'cards' && (
          <Flashcards vocab={data.vocab} session={data.cards} disabled={locked} onStart={startCards}
            onAnswer={answerCard} onFinish={finishCards} onToTexts={() => navigate('list')} />
        )}
      </main>

      {(floatingFeedback || notice) && (
        <Affix position={SAVE_POSITION} className="save-affix">
          {floatingFeedback ?? (
            <SaveFeedback message={notice.text} onDismiss={notice.saved ? undefined : () => setNotice(null)} />
          )}
        </Affix>
      )}
    </div>
  )
}
