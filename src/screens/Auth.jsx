import { useState } from 'react'
import { Button, Card, PasswordInput, SegmentedControl, Text, TextInput, Title } from '@mantine/core'
import { EMAIL_RE, MIN_PASSWORD, login, register } from '../auth.js'
import { readAuthDraft, saveAuthDraft } from '../storage.js'

const MODES = [
  { value: 'login', label: 'Вход' },
  { value: 'register', label: 'Регистрация' },
]

const SUBMIT_ERRORS = {
  invalid_credentials: 'Неверный email или пароль',
  email_not_confirmed: 'Подтвердите email по ссылке из письма и попробуйте войти снова.',
  email_address_not_authorized: 'Отправка писем на этот адрес недоступна. Обратитесь к администратору проекта.',
  over_email_send_rate_limit: 'Слишком много писем. Попробуйте зарегистрироваться позже.',
  over_request_rate_limit: 'Слишком много попыток. Попробуйте позже.',
  signup_disabled: 'Регистрация сейчас закрыта.',
  weak_password: 'Не удалось принять этот пароль. Выберите более надёжный.',
  user_already_exists: 'Аккаунт с этим email уже есть. Войдите.',
  email_exists: 'Аккаунт с этим email уже есть. Войдите.',
}

function readConfirmationError() {
  const url = new URL(window.location.href)
  const hash = new URLSearchParams(url.hash.slice(1))
  if (url.searchParams.has('error_code') || hash.has('error_code')) {
    return 'Не удалось завершить подтверждение email. Попробуйте войти или запросите письмо при регистрации.'
  }
  return null
}

export default function Auth() {
  const [mode, setMode] = useState('login')
  const [email, setEmail] = useState(() => readAuthDraft())
  const [password, setPassword] = useState('')
  // Ошибки полей показываются после ухода из поля или нажатия кнопки.
  const [touched, setTouched] = useState({ email: false, password: false })
  const [loading, setLoading] = useState(false)
  const [submitError, setSubmitError] = useState(readConfirmationError)
  const [confirmationEmail, setConfirmationEmail] = useState(null)

  const emailError = EMAIL_RE.test(email.trim()) ? null : 'Введите email в формате name@example.com'
  const passwordError = password.length >= MIN_PASSWORD ? null : 'Пароль — не меньше 8 символов'

  function changeMode(next) {
    setMode(next)
    setSubmitError(null)
    setConfirmationEmail(null)
  }

  function changeEmail(value) {
    setEmail(value)
    setSubmitError(null)
    setConfirmationEmail(null)
    saveAuthDraft(value)
  }

  async function handleSubmit(e) {
    e.preventDefault()
    setTouched({ email: true, password: true })
    if (emailError || passwordError || loading) return
    setSubmitError(null)
    setLoading(true)
    try {
      const { data, error } = await (mode === 'login' ? login(email, password) : register(email, password))
      if (error) throw error
      if (data.session) {
        saveAuthDraft('')
      } else if (mode === 'register') {
        setConfirmationEmail(email.trim())
        setPassword('')
        setTouched({ email: false, password: false })
        setMode('login')
      }
    } catch (error) {
      setSubmitError(SUBMIT_ERRORS[error.code] ?? 'Запрос не выполнен. Проверьте соединение и попробуйте ещё раз.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <section className="auth-screen">
      <div className="toolbar">
        <Title order={1}>Вход</Title>
      </div>

      <Card className="auth-card">
        <form onSubmit={handleSubmit} noValidate>
          <SegmentedControl
            className="auth-switch"
            fullWidth
            radius="xl"
            data={MODES}
            value={mode}
            onChange={changeMode}
            disabled={loading}
          />

          <TextInput
            label="Email"
            type="email"
            autoComplete="email"
            value={email}
            onChange={(e) => changeEmail(e.currentTarget.value)}
            onBlur={() => setTouched((t) => ({ ...t, email: true }))}
            error={touched.email && emailError}
            disabled={loading}
            mt={20}
          />

          <PasswordInput
            label="Пароль"
            autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
            value={password}
            onChange={(e) => {
              setPassword(e.currentTarget.value)
              setSubmitError(null)
            }}
            onBlur={() => setTouched((t) => ({ ...t, password: true }))}
            error={touched.password && passwordError}
            description={mode === 'register' ? 'Не меньше 8 символов' : undefined}
            inputWrapperOrder={['label', 'input', 'description', 'error']}
            disabled={loading}
            rightSectionWidth={44}
            visibilityToggleButtonProps={{
              size: 44,
              'aria-label': 'Показать пароль',
              title: 'Показать пароль',
            }}
            mt={16}
          />

          {submitError && (
            <div className="form-error" role="alert">
              {submitError}
            </div>
          )}

          <Button type="submit" variant="primary" fullWidth loading={loading} mt={20}>
            {mode === 'login' ? 'Войти' : 'Создать аккаунт'}
          </Button>

          {confirmationEmail && (
            <Text size="sm" c="dimmed" mt="md" role="status" style={{ overflowWrap: 'anywhere' }}>
              Подтвердите email {confirmationEmail} по ссылке из письма. Если аккаунт у вас уже есть, попробуйте войти.
            </Text>
          )}
        </form>
      </Card>
    </section>
  )
}
