// @vitest-environment jsdom

import { act, fireEvent, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../src/App.jsx'
import { loadResult, loadTrainer, writeTrainer } from '../src/api/trainer.js'
import { completeAuthLink } from '../src/auth.js'
import { renderWithMantine } from './renderWithMantine.jsx'

const authState = vi.hoisted(() => ({
  client: null,
  callbackCode: null,
  onAuthStateChange: vi.fn(),
  signOut: vi.fn(),
}))

vi.mock('../src/api/supabase.js', () => ({
  get supabase() { return authState.client },
  get authCallbackCode() { return authState.callbackCode },
}))

vi.mock('../src/auth.js', async (importOriginal) => ({
  ...await importOriginal(),
  completeAuthLink: vi.fn(),
  isRecoverySession: (session) => Boolean(session?.recovery),
}))

vi.mock('../src/api/trainer.js', async (importOriginal) => ({
  ...await importOriginal(),
  loadResult: vi.fn(),
  loadTrainer: vi.fn(),
  writeTrainer: vi.fn(),
}))

const passage = {
  id: 'one',
  title: 'City gardens',
  topic: 'Экология',
  paragraphs: ['Bees visit rooftops.'],
  words: [],
  questions: [
    { id: 'q1', text: 'First question', options: ['Gardens', 'Sea', 'Forest', 'River'] },
    { id: 'q2', text: 'Second question', options: ['Red', 'Blue', 'Green', 'White'] },
  ],
}
const word = { id: 'rooftops-id', word: 'rooftops', translation: 'крыши', example: 'Bees visit rooftops.', status: 'learning' }
const nextWord = { id: 'garden-id', word: 'garden', translation: 'сад', example: 'There is a garden.', status: 'learning' }

function snapshot({ screen: view = 'reading', draft, ...changes } = {}) {
  return {
    passages: [passage],
    view: { screen: view, passageId: passage.id },
    drafts: draft ? { [passage.id]: draft } : {},
    results: {},
    vocab: [],
    cards: null,
    ...changes,
  }
}

function draft(answers, revision = 'r1') {
  return { answers, revision, checked: false }
}

function checkedDraft() {
  return { ...draft({ q1: 0, q2: 1 }), checked: true, score: 2, total: 2, correctOptions: { q1: 0, q2: 1 } }
}

function account(id) {
  return { user: { id } }
}

function conflict(message) {
  return Object.assign(new Error(message), { code: 'P0001' })
}

let authListener
let initialSession

beforeEach(() => {
  vi.resetAllMocks()
  localStorage.clear()
  initialSession = account('account-a')
  authState.client = { auth: { onAuthStateChange: authState.onAuthStateChange, signOut: authState.signOut } }
  authState.callbackCode = null
  authState.onAuthStateChange.mockImplementation((listener) => {
    authListener = listener
    listener('INITIAL_SESSION', initialSession)
    return { data: { subscription: { unsubscribe: vi.fn() } } }
  })
})

async function openReading(state = snapshot()) {
  loadTrainer.mockResolvedValue(state)
  const view = renderWithMantine(<App />)
  await screen.findByRole('heading', { name: passage.title })
  return view
}

function clickButton(name) {
  fireEvent.click(screen.getByRole('button', { name, exact: true }))
}

function chooseGardens() {
  fireEvent.click(screen.getByRole('radio', { name: /Gardens/ }))
}

describe('L3. Повтор записи после сбоя', () => {
  it('держит перевод до подтверждения, блокирует дубль и отправляет тот же ввод при повторе', async () => {
    const pending = Promise.withResolvers()
    writeTrainer.mockReturnValueOnce(pending.promise).mockResolvedValueOnce(word)
    await openReading()
    fireEvent.click(screen.getByText('rooftops', { exact: true }))
    const input = screen.getByRole('textbox', { name: 'Ваш перевод' })
    fireEvent.change(input, { target: { value: '  крыши  ' } })

    clickButton('В словарь')
    clickButton('В словарь')
    expect(writeTrainer).toHaveBeenCalledOnce()
    expect(screen.queryByText(/^Сохраняем/)).toBeNull()
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.getByRole('textbox', { name: 'Ваш перевод' }).value).toBe('  крыши  ')
    await act(async () => pending.reject(new Error('offline')))
    expect(screen.getByRole('textbox', { name: 'Ваш перевод' }).value).toBe('  крыши  ')
    expect(screen.getByRole('alert').textContent).toMatch(/Не удалось подтвердить сохранение/)

    fireEvent.click(await screen.findByRole('button', { name: 'Повторить', exact: true }))
    expect(await screen.findByText('✓ В словаре · учу')).toBeTruthy()
    expect(screen.queryByText(/^Сохранено/)).toBeNull()
    expect(writeTrainer.mock.calls[0]).toEqual(writeTrainer.mock.calls[1])
    expect(writeTrainer.mock.calls[1][2]).toMatchObject({ word: 'rooftops', translation: 'крыши' })
  })

  it('после успешной проверки и сбоя чтения повторяет только загрузку результата', async () => {
    writeTrainer.mockResolvedValue({
      passage_id: passage.id, answers: { q1: 0, q2: 1 }, revision: 'r2',
      checked_at: '2026-12-06', score: 2, total: 2, correct_options: { q1: 0, q2: 1 },
    })
    loadResult.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({ best: 2, total: 2 })
    await openReading(snapshot({ draft: draft({ q1: 0, q2: 1 }) }))

    clickButton('Проверить')
    expect((await screen.findByRole('alert')).textContent).toMatch(/Не удалось обновить экран/)
    expect(screen.queryByText(/^Сохранено/)).toBeNull()
    clickButton('Повторить')
    expect(await screen.findByText('Правильно 2 из 2')).toBeTruthy()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(writeTrainer).toHaveBeenCalledOnce()
    expect(loadResult.mock.calls).toEqual([['account-a', 'one'], ['account-a', 'one']])
  })
})

describe('L4. Конфликты ревизий в клиенте', () => {
  it('распознаёт уже сохранённый ответ после конфликта и не дублирует запись', async () => {
    await openReading()
    loadTrainer.mockResolvedValueOnce(snapshot({ draft: draft({ q1: 0 }, 'r2') }))
    writeTrainer.mockRejectedValueOnce(conflict('reading_draft_changed'))

    chooseGardens()

    expect(await screen.findByText('Отвечено 1 из 2')).toBeTruthy()
    expect(screen.queryByText(/^Сохранено/)).toBeNull()
    expect(loadTrainer).toHaveBeenCalledTimes(2)
    expect(writeTrainer).toHaveBeenCalledOnce()
  })

  it('сохраняет другой выбор в форме и повторяет запись с обновлённой ревизией', async () => {
    await openReading()
    loadTrainer.mockResolvedValueOnce(snapshot({ draft: draft({ q1: 1 }, 'r2') }))
    writeTrainer.mockRejectedValueOnce(conflict('reading_draft_changed')).mockResolvedValueOnce({
      passage_id: 'one', answers: { q1: 0 }, revision: 'r3', checked_at: null,
    })

    chooseGardens()
    expect((await screen.findByRole('alert')).textContent).toMatch(/Ответы изменились в другой вкладке/)
    expect(screen.getByRole('radio', { name: /Gardens/ }).getAttribute('aria-checked')).toBe('true')
    clickButton('Повторить')
    expect(await screen.findByText('Отвечено 1 из 2')).toBeTruthy()
    expect(screen.queryByText(/^Сохранено/)).toBeNull()
    expect(writeTrainer.mock.calls[1]).toEqual(['account-a', 'reading.answer', {
      passage_id: 'one', question_id: 'q1', option: 0, revision: 'r2',
    }])
  })

  it('показывает следующую карточку после конфликта без отправки старого ответа повторно', async () => {
    loadTrainer.mockResolvedValueOnce(snapshot({
      screen: 'cards', vocab: [word, nextWord],
      cards: { revision: 'r1', queue: [word.id, nextWord.id], answered: 0, known: 0 },
    })).mockResolvedValueOnce(snapshot({
      screen: 'cards', vocab: [{ ...word, status: 'known' }, nextWord],
      cards: { revision: 'r2', queue: [nextWord.id], answered: 1, known: 1 },
    }))
    writeTrainer.mockRejectedValueOnce(conflict('card_session_changed'))
    renderWithMantine(<App />)
    expect(await screen.findByText(word.word)).toBeTruthy()

    clickButton('Знаю')
    expect(await screen.findByText(nextWord.word)).toBeTruthy()
    expect(screen.getByText('2 / 2')).toBeTruthy()
    expect(writeTrainer).toHaveBeenCalledOnce()
  })
})

describe('L5. Восстановление сессии, смена аккаунта и выход', () => {
  it('показывает состояние B и игнорирует запоздавшую загрузку A', async () => {
    const previousLoad = Promise.withResolvers()
    loadTrainer.mockReturnValueOnce(previousLoad.promise).mockResolvedValueOnce(snapshot({
      screen: 'list', passages: [{ ...passage, title: 'Каталог B' }],
    }))
    renderWithMantine(<App />)
    const oldSignal = loadTrainer.mock.calls[0][1]

    act(() => authListener('SIGNED_IN', account('account-b')))
    expect(await screen.findByText('Каталог B')).toBeTruthy()
    await act(async () => previousLoad.resolve(snapshot({
      screen: 'list', passages: [{ ...passage, title: 'Каталог A' }],
    })))
    expect(oldSignal.aborted).toBe(true)
    expect(screen.queryByText('Каталог A')).toBeNull()
    expect(loadTrainer.mock.calls.map(([id]) => id)).toEqual(['account-a', 'account-b'])
  })

  it('оставляет вход активным при сбое выхода и открывает форму после повтора', async () => {
    authState.signOut.mockRejectedValueOnce(new Error('offline')).mockImplementationOnce(async () => {
      authListener('SIGNED_OUT', null)
      return { error: null }
    })
    await openReading()

    clickButton('Выйти')
    expect((await screen.findByRole('alert')).textContent).toMatch(/Не удалось выйти/)
    clickButton('Выйти')
    expect(await screen.findByRole('heading', { name: 'Вход', exact: true })).toBeTruthy()
    expect(authState.signOut.mock.calls).toEqual([[{ scope: 'local' }], [{ scope: 'local' }]])
  })
})

describe('L6. Экраны после обработки ссылки', () => {
  beforeEach(() => {
    initialSession = null
    authState.callbackCode = 'test-code'
  })

  it('открывает тренажёр после подтверждения регистрации', async () => {
    completeAuthLink.mockResolvedValue(account('account-a'))
    loadTrainer.mockResolvedValue(snapshot({ screen: 'list' }))
    renderWithMantine(<App />)

    expect(await screen.findByText(passage.title)).toBeTruthy()
    expect(completeAuthLink).toHaveBeenCalledOnce()
  })

  it('открывает форму нового пароля для сессии восстановления', async () => {
    completeAuthLink.mockResolvedValue({ ...account('account-a'), recovery: true })
    renderWithMantine(<App />)
    expect(await screen.findByRole('heading', { name: 'Новый пароль' })).toBeTruthy()
    expect(loadTrainer).not.toHaveBeenCalled()
  })

  it('при просроченной ссылке возвращает ко входу с сообщением', async () => {
    completeAuthLink.mockRejectedValue(new Error('expired'))
    renderWithMantine(<App />)
    expect((await screen.findByRole('alert')).textContent).toMatch(/Ссылка из письма недействительна/)
    expect(screen.getByRole('heading', { name: 'Вход', exact: true })).toBeTruthy()
    expect(loadTrainer).not.toHaveBeenCalled()
  })
})

describe('L8. Восстановление подтверждённого состояния', () => {
  it('восстанавливает открытый текст и ответ, закрывая попап с недописанным переводом', async () => {
    const first = await openReading(snapshot({ draft: draft({ q1: 0 }) }))
    fireEvent.click(screen.getByText('rooftops', { exact: true }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Ваш перевод' }), { target: { value: 'черновик' } })
    first.unmount()

    await openReading(snapshot({ draft: draft({ q1: 0 }) }))
    expect(screen.getByText('Отвечено 1 из 2')).toBeTruthy()
    expect(screen.getByRole('radio', { name: /Gardens/ }).getAttribute('aria-checked')).toBe('true')
    expect(screen.queryByRole('textbox', { name: 'Ваш перевод' })).toBeNull()
    fireEvent.click(screen.getByText('rooftops', { exact: true }))
    expect(screen.getByRole('textbox', { name: 'Ваш перевод' }).value).toBe('')
  })

  it('восстанавливает разбор из подтверждённого снимка', async () => {
    await openReading(snapshot({ draft: checkedDraft() }))
    expect(screen.getByText('Правильно 2 из 2')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Пройти ещё раз' })).toBeTruthy()
  })

  it('восстанавливает словарь с сохранённым словом и статусом', async () => {
    loadTrainer.mockResolvedValue(snapshot({ screen: 'vocab', vocab: [{ ...word, status: 'known' }] }))
    renderWithMantine(<App />)
    expect(await screen.findByText(word.translation)).toBeTruthy()
    expect(screen.getByText(/выучено/)).toBeTruthy()
  })

  it('восстанавливает номер карточки, оставляя новую страницу на лицевой стороне', async () => {
    loadTrainer.mockResolvedValue(snapshot({
      screen: 'cards', vocab: [word, nextWord],
      cards: { revision: 'r2', queue: [nextWord.id], answered: 1, known: 1 },
    }))
    const first = renderWithMantine(<App />)
    const title = await screen.findByText(nextWord.word)
    fireEvent.click(title)
    expect(title.closest('.flashcard-inner').classList.contains('flipped')).toBe(true)
    first.unmount()

    renderWithMantine(<App />)
    const restored = await screen.findByText(nextWord.word)
    expect(screen.getByText('2 / 2')).toBeTruthy()
    expect(restored.closest('.flashcard-inner').classList.contains('flipped')).toBe(false)
  })
})

describe('L10. Ошибки загрузки и повтор', () => {
  it.each([
    { reason: 'нет каталога', error: new Error('catalog_missing'), message: /Учебные тексты ещё не загружены/ },
    { reason: 'нет доступа', error: { code: '42501' }, message: /Проверьте таблицы и правила доступа/ },
    { reason: 'сеть недоступна', error: new Error('offline'), message: /Не удалось загрузить данные/ },
  ])('показывает ошибку и восстанавливает каталог по кнопке «Повторить»: $reason', async ({ error, message }) => {
    loadTrainer.mockRejectedValueOnce(error).mockResolvedValueOnce(snapshot({ screen: 'list' }))
    renderWithMantine(<App />)
    expect((await screen.findByRole('alert')).textContent).toMatch(message)
    clickButton('Повторить')
    expect(await screen.findByText(passage.title)).toBeTruthy()
    expect(loadTrainer).toHaveBeenCalledTimes(2)
  })

  it('показывает сообщение о настройке без клиента Supabase', () => {
    authState.client = null
    renderWithMantine(<App />)
    expect(screen.getByRole('alert').textContent).toMatch(/Проверьте URL и публичный ключ Supabase/)
    expect(loadTrainer).not.toHaveBeenCalled()
    expect(authState.onAuthStateChange).not.toHaveBeenCalled()
  })
})

it('L11. Уход в словарь и возврат к повторению сохраняют открытую сессию', async () => {
  loadTrainer.mockResolvedValue(snapshot({
    screen: 'cards', vocab: [word, nextWord],
    cards: { revision: 'r2', queue: [nextWord.id], answered: 1, known: 0 },
  }))
  writeTrainer.mockImplementation(async (_id, _action, view) => view)
  renderWithMantine(<App />)
  expect(await screen.findByText('2 / 2')).toBeTruthy()

  clickButton('Словарь')
  expect(await screen.findByRole('heading', { name: 'Словарь' })).toBeTruthy()
  clickButton('Повторить')
  expect(await screen.findByText('2 / 2')).toBeTruthy()
  expect(screen.getByText(nextWord.word)).toBeTruthy()
  expect(writeTrainer.mock.calls.map(([, action]) => action)).toEqual(['view.save', 'view.save'])
})
