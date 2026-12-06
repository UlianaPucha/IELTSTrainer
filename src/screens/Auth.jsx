import { useState } from 'react'
import { Button, Card, PasswordInput, SegmentedControl, Text, TextInput, Title } from '@mantine/core'
import { EMAIL_RE, MIN_PASSWORD, leaveRecovery, login, register, sendRecoveryEmail, updateRecoveredPassword } from '../auth.js'
import { readAuthDraft, saveAuthDraft } from '../storage.js'

const MODES = [
  { value: 'login', label: 'Вход' },
  { value: 'register', label: 'Регистрация' },
]

const SUBMIT_ERRORS = {
  invalid_credentials: 'Неверный email или пароль',
  email_not_confirmed: 'Подтвердите email по ссылке из письма и попробуйте войти снова.',
  email_address_not_authorized: 'Отправка писем на этот адрес недоступна. Обратитесь к администратору проекта.',
  over_email_send_rate_limit: 'Слишком много писем. Попробуйте позже.',
  over_request_rate_limit: 'Слишком много попыток. Попробуйте позже.',
  signup_disabled: 'Регистрация сейчас закрыта.',
  weak_password: 'Не удалось принять этот пароль. Выберите более надёжный.',
  same_password: 'Выберите пароль, который отличается от прежнего.',
  user_already_exists: 'Аккаунт с этим email уже есть. Войдите.',
  email_exists: 'Аккаунт с этим email уже есть. Войдите.',
  recovery_session_expired: 'Сессия восстановления закончилась. Запросите новую ссылку.',
  session_not_found: 'Сессия восстановления закончилась. Запросите новую ссылку.',
}

const MIN_PASSWORD_HINT = 'Не меньше 8 символов'
const PASSWORD_MISMATCH = 'Пароли не совпадают'
const REQUEST_ERROR = 'Запрос не выполнен. Проверьте соединение и попробуйте ещё раз.'
const INVALID_LINK = 'Ссылка из письма недействительна или открыта в другом профиле браузера. Запросите новую.'

function readConfirmationError() {
  const url = new URL(window.location.href)
  const hash = new URLSearchParams(url.hash.slice(1))
  if (url.searchParams.has('error_code') || hash.has('error_code')) {
    return INVALID_LINK
  }
  return null
}

function AuthCard({ title, children }) {
  return (
    <section className="auth-screen">
      <div className="toolbar"><Title order={1}>{title}</Title></div>
      <Card className="auth-card">{children}</Card>
    </section>
  )
}

function PasswordField({ repeat, ...props }) {
  const label = repeat ? 'Показать повтор пароля' : 'Показать пароль'
  return (
    <PasswordInput
      label={repeat ? 'Повторите пароль' : 'Пароль'}
      autoComplete="new-password"
      inputWrapperOrder={['label', 'input', 'description', 'error']}
      rightSectionWidth={44}
      visibilityToggleButtonProps={{ size: 44, 'aria-label': label, title: label }}
      mt="md"
      {...props}
    />
  )
}

export default function Auth({ invalidLink, onSignedIn }) {
  const [mode, setMode] = useState('login')
  const [email, setEmail] = useState(readAuthDraft)
  const [password, setPassword] = useState('')
  const [repeat, setRepeat] = useState('')
  const [touched, setTouched] = useState({})
  const [loading, setLoading] = useState(false)
  const [submitError, setSubmitError] = useState(() => invalidLink ? INVALID_LINK : readConfirmationError())
  const [notice, setNotice] = useState(null)

  const requesting = mode === 'recover'
  const signingUp = mode === 'register'
  const emailError = EMAIL_RE.test(email.trim()) ? null : 'Введите email в формате name@example.com'
  const passwordError = password.length >= MIN_PASSWORD ? null : 'Пароль — не меньше 8 символов'
  const repeatError = repeat === password ? null : PASSWORD_MISMATCH

  function changeMode(next) {
    setMode(next)
    setPassword('')
    setRepeat('')
    setTouched({})
    setSubmitError(null)
    setNotice(null)
  }

  function changeEmail(value) {
    setEmail(value)
    setSubmitError(null)
    setNotice(null)
    saveAuthDraft(value)
  }

  function touch(field) {
    setTouched((prev) => ({ ...prev, [field]: true }))
  }

  async function handleSubmit(event) {
    event.preventDefault()
    if (loading) return
    setTouched({ email: true, password: !requesting, repeat: signingUp })
    if (emailError || (!requesting && passwordError) || (signingUp && repeatError)) return

    setSubmitError(null)
    setNotice(null)
    setLoading(true)
    try {
      if (requesting) {
        const { error } = await sendRecoveryEmail(email)
        if (error && error.code !== 'user_not_found') throw error
        setNotice('Если аккаунт с этим адресом существует, на него придёт письмо со ссылкой. Откройте ссылку в том же профиле браузера.')
        return
      }

      const { data, error } = await (signingUp ? register(email, password) : login(email, password))
      if (error) throw error
      if (data.session) {
        saveAuthDraft('')
        onSignedIn()
      } else if (signingUp) {
        changeMode('login')
        setNotice(`Подтвердите email ${email.trim()} по ссылке из письма. Если аккаунт у вас уже есть, попробуйте войти.`)
      }
    } catch (error) {
      setSubmitError(SUBMIT_ERRORS[error.code] ?? REQUEST_ERROR)
    } finally {
      setLoading(false)
    }
  }

  return (
    <AuthCard title={requesting ? 'Восстановление пароля' : 'Вход'}>
      <form onSubmit={handleSubmit} noValidate>
        {!requesting && (
          <SegmentedControl
            className="auth-switch"
            fullWidth
            radius="xl"
            data={MODES}
            value={mode}
            onChange={changeMode}
            disabled={loading}
          />
        )}

        <TextInput
          label="Email"
          type="email"
          autoComplete="email"
          value={email}
          onChange={(event) => changeEmail(event.currentTarget.value)}
          onBlur={() => touch('email')}
          error={touched.email && emailError}
          disabled={loading}
          mt={requesting ? undefined : 'lg'}
        />

        {!requesting && (
          <PasswordField
            autoComplete={signingUp ? 'new-password' : 'current-password'}
            value={password}
            onChange={(event) => {
              setPassword(event.currentTarget.value)
              setSubmitError(null)
            }}
            onBlur={() => touch('password')}
            error={touched.password && passwordError}
            description={signingUp ? MIN_PASSWORD_HINT : undefined}
            disabled={loading}
          />
        )}
        {signingUp && (
          <PasswordField
            repeat
            value={repeat}
            onChange={(event) => {
              setRepeat(event.currentTarget.value)
              setSubmitError(null)
            }}
            onBlur={() => touch('repeat')}
            error={touched.repeat && repeatError}
            disabled={loading}
          />
        )}

        {submitError && <div className="form-error" role="alert">{submitError}</div>}

        <Button type="submit" variant="primary" fullWidth loading={loading} mt="lg">
          {requesting ? 'Отправить ссылку' : signingUp ? 'Создать аккаунт' : 'Войти'}
        </Button>

        {notice && (
          <Text size="sm" c="dimmed" mt="md" role="status" style={{ overflowWrap: 'anywhere' }}>
            {notice}
          </Text>
        )}

        {!signingUp && (
          <Button
            type="button"
            variant="secondary-on-surface"
            fullWidth
            disabled={loading}
            mt="sm"
            onClick={() => changeMode(requesting ? 'login' : 'recover')}
          >
            {requesting ? 'Вернуться ко входу' : 'Забыли пароль?'}
          </Button>
        )}
      </form>
    </AuthCard>
  )
}

export function RecoveryPassword({ session }) {
  const [password, setPassword] = useState('')
  const [repeat, setRepeat] = useState('')
  const [submitted, setSubmitted] = useState(false)
  const [loading, setLoading] = useState(false)
  const [leaving, setLeaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState(null)

  const passwordError = password.length >= MIN_PASSWORD ? null : 'Пароль — не меньше 8 символов'
  const repeatError = password === repeat ? null : PASSWORD_MISMATCH

  async function submit(event) {
    event.preventDefault()
    if (loading || leaving || saved) return
    setSubmitted(true)
    if (passwordError || repeatError) return

    setError(null)
    setLoading(true)
    try {
      await updateRecoveredPassword(password, session)
      setPassword('')
      setRepeat('')
      setSaved(true)
    } catch (err) {
      setError(SUBMIT_ERRORS[err.code] ?? REQUEST_ERROR)
    } finally {
      setLoading(false)
    }
  }

  async function back() {
    if (loading || leaving) return
    setLeaving(true)
    setError(null)
    try {
      await leaveRecovery(session)
    } catch {
      setError('Не удалось вернуться ко входу. Проверьте соединение и повторите попытку.')
      setLeaving(false)
    }
  }

  return (
    <AuthCard title="Новый пароль">
      <form onSubmit={submit} noValidate>
        {saved ? (
          <Text role="status">Пароль обновлён. Теперь можно войти с новым паролем.</Text>
        ) : (
          <>
            <PasswordField
              label="Новый пароль"
              value={password}
              description={MIN_PASSWORD_HINT}
              error={submitted && passwordError}
              disabled={loading || leaving}
              onChange={(event) => {
                setPassword(event.currentTarget.value)
                setError(null)
              }}
            />
            <PasswordField
              repeat
              value={repeat}
              error={submitted && repeatError}
              disabled={loading || leaving}
              onChange={(event) => {
                setRepeat(event.currentTarget.value)
                setError(null)
              }}
            />
          </>
        )}

        {error && <div className="form-error" role="alert">{error}</div>}
        {!saved && (
          <Button type="submit" variant="primary" fullWidth loading={loading} disabled={leaving} mt="lg">
            Сохранить новый пароль
          </Button>
        )}

        <Button
          type="button"
          variant={saved ? 'primary' : 'secondary-on-surface'}
          fullWidth
          loading={leaving}
          disabled={loading}
          onClick={back}
          mt="sm"
        >
          Вернуться ко входу
        </Button>
      </form>
    </AuthCard>
  )
}
