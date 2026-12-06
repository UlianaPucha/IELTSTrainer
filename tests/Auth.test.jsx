// @vitest-environment jsdom

import { fireEvent, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { supabase } from '../src/api/supabase.js'
import Auth from '../src/screens/Auth.jsx'
import { renderWithMantine } from './renderWithMantine.jsx'

vi.mock('../src/api/supabase.js', () => ({
  authCallbackCode: null,
  supabase: { auth: { signUp: vi.fn(), signInWithPassword: vi.fn(), resetPasswordForEmail: vi.fn() } },
}))

const validRegistration = { email: 'student@example.com', password: 'pass1234', repeat: 'pass1234' }

function submitRegistration({ email, password, repeat }) {
  renderWithMantine(<Auth onSignedIn={vi.fn()} />)
  fireEvent.click(screen.getByRole('radio', { name: 'Регистрация' }))
  fireEvent.change(screen.getByLabelText('Email'), { target: { value: email } })
  fireEvent.change(screen.getByLabelText('Пароль', { selector: 'input' }), { target: { value: password } })
  fireEvent.change(screen.getByLabelText('Повторите пароль'), { target: { value: repeat } })
  fireEvent.click(screen.getByRole('button', { name: 'Создать аккаунт' }))
}

beforeEach(() => {
  localStorage.clear()
  vi.resetAllMocks()
})

describe('A3. Валидация регистрации', () => {
  it.each([
    {
      situation: 'неверный формат email',
      fields: { email: 'student@' },
      message: 'Введите email в формате name@example.com',
    },
    {
      situation: 'пароль из 7 символов',
      fields: { password: 'pass123', repeat: 'pass123' },
      message: 'Пароль — не меньше 8 символов',
    },
    {
      situation: 'пароли не совпадают',
      fields: { repeat: 'pass5678' },
      message: 'Пароли не совпадают',
    },
  ])('показывает ошибку и пропускает запрос: $situation', ({ fields, message }) => {
    submitRegistration({ ...validRegistration, ...fields })

    expect(screen.getByText(message)).toBeTruthy()
    expect(supabase.auth.signUp).not.toHaveBeenCalled()
  })

  it('отправляет один запрос при корректном email и совпадающих паролях из 8 символов', async () => {
    supabase.auth.signUp.mockResolvedValue({ data: { session: null }, error: null })

    submitRegistration(validRegistration)

    expect(await screen.findByText(/Подтвердите email student@example.com/)).toBeTruthy()
    expect(supabase.auth.signUp).toHaveBeenCalledTimes(1)
    expect(supabase.auth.signUp).toHaveBeenCalledWith(expect.objectContaining({
      email: validRegistration.email,
      password: validRegistration.password,
    }))
  })
})

describe('L5. Ошибки входа', () => {
  it.each([
    { code: 'invalid_credentials', message: /Неверный email или пароль/ },
    { code: 'email_not_confirmed', message: /Подтвердите email по ссылке из письма/ },
  ])('показывает сообщение для $code и оставляет email для повтора', async ({ code, message }) => {
    supabase.auth.signInWithPassword.mockResolvedValue({ error: { code } })
    const onSignedIn = vi.fn()
    renderWithMantine(<Auth onSignedIn={onSignedIn} />)
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: validRegistration.email } })
    fireEvent.change(screen.getByLabelText('Пароль', { selector: 'input' }), { target: { value: validRegistration.password } })
    fireEvent.click(screen.getByRole('button', { name: 'Войти' }))

    expect((await screen.findByRole('alert')).textContent).toMatch(message)
    expect(screen.getByLabelText('Email').value).toBe(validRegistration.email)
    expect(onSignedIn).not.toHaveBeenCalled()
  })
})

function openRecovery() {
  renderWithMantine(<Auth onSignedIn={vi.fn()} />)
  fireEvent.click(screen.getByRole('button', { name: 'Забыли пароль?' }))
  fireEvent.change(screen.getByLabelText('Email'), { target: { value: validRegistration.email } })
}

function requestRecovery() {
  fireEvent.click(screen.getByRole('button', { name: 'Отправить ссылку' }))
}

describe('L13. Запрос письма', () => {
  const neutralMessage = 'Если аккаунт с этим адресом существует, на него придёт письмо со ссылкой. Откройте ссылку в том же профиле браузера.'

  it.each([
    { account: 'известном', error: null },
    { account: 'неизвестном', error: { code: 'user_not_found' } },
  ])('показывает одинаковое подтверждение при $account email', async ({ error }) => {
    supabase.auth.resetPasswordForEmail.mockResolvedValue({ error })
    openRecovery()
    requestRecovery()

    expect((await screen.findByRole('status')).textContent).toBe(neutralMessage)
  })

  it.each([
    { situation: 'лимит писем', error: { code: 'over_email_send_rate_limit' }, message: /Слишком много писем/ },
    { situation: 'ошибка сети', error: new Error('offline'), message: /Проверьте соединение/ },
  ])('сохраняет email и позволяет повторить запрос: $situation', async ({ error, message }) => {
    supabase.auth.resetPasswordForEmail
      .mockImplementationOnce(async () => { throw error })
      .mockResolvedValueOnce({ error: null })
    openRecovery()
    requestRecovery()

    expect((await screen.findByRole('alert')).textContent).toMatch(message)
    expect(screen.getByLabelText('Email').value).toBe(validRegistration.email)
    requestRecovery()
    expect((await screen.findByRole('status')).textContent).toBe(neutralMessage)
    expect(supabase.auth.resetPasswordForEmail).toHaveBeenCalledTimes(2)
  })
})

it('L15. Восстанавливает email, очищает черновик после входа и сохраняет старые ключи без пароля', async () => {
  localStorage.setItem('ielts.vocab', 'old-vocab')
  localStorage.setItem('ielts.results', 'old-results')
  const onSignedIn = vi.fn()
  supabase.auth.signInWithPassword.mockResolvedValue({ data: { session: {} }, error: null })
  const firstView = renderWithMantine(<Auth onSignedIn={onSignedIn} />)
  fireEvent.change(screen.getByLabelText('Email'), { target: { value: validRegistration.email } })
  fireEvent.change(screen.getByLabelText('Пароль', { selector: 'input' }), { target: { value: validRegistration.password } })
  firstView.unmount()

  renderWithMantine(<Auth onSignedIn={onSignedIn} />)
  expect(screen.getByLabelText('Email').value).toBe(validRegistration.email)
  const passwordInput = screen.getByLabelText('Пароль', { selector: 'input' })
  expect(passwordInput.value).toBe('')
  fireEvent.change(passwordInput, { target: { value: validRegistration.password } })
  fireEvent.click(screen.getByRole('button', { name: 'Войти' }))

  await vi.waitFor(() => expect(onSignedIn).toHaveBeenCalledOnce())
  expect({ ...localStorage }).toEqual({ 'ielts.vocab': 'old-vocab', 'ielts.results': 'old-results' })
})
