import { authCallbackCode, supabase } from './api/supabase.js'

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
export const MIN_PASSWORD = 8
const RECOVERY_KEY = 'ielts.supabase.passwordRecovery'
let recoverySession = null
let emailLinkExchange
const emailReturnUrl = () => new URL(import.meta.env.BASE_URL, window.location.origin).href

export function login(email, password) {
  return supabase.auth.signInWithPassword({ email: email.trim(), password })
}

export function register(email, password) {
  return supabase.auth.signUp({
    email: email.trim(),
    password,
    options: { emailRedirectTo: emailReturnUrl() },
  })
}

export function sendRecoveryEmail(email) {
  return supabase.auth.resetPasswordForEmail(email.trim(), {
    redirectTo: emailReturnUrl(),
  })
}

function sessionId(session) {
  if (!session) return null
  try {
    const payload = session.access_token.split('.')[1].replaceAll('-', '+').replaceAll('_', '/')
    const id = JSON.parse(atob(payload)).session_id
    return typeof id === 'string' && id ? id : null
  } catch {
    return null
  }
}

export function rememberRecovery(session) {
  recoverySession = sessionId(session)
  if (!recoverySession) return
  try {
    localStorage.setItem(RECOVERY_KEY, recoverySession)
  } catch {
    // Если хранилище недоступно, сессия восстановления остаётся в памяти.
  }
}

export function isRecoverySession(session) {
  const id = sessionId(session)
  if (!id) return false
  if (id === recoverySession) return true
  try {
    return localStorage.getItem(RECOVERY_KEY) === id
  } catch {
    return false
  }
}

export function completeAuthLink() {
  // Один обмен кода на документ, в том числе при повторном запуске эффекта в StrictMode.
  emailLinkExchange ??= (async () => {
    try {
      const { data, error } = await supabase.auth.exchangeCodeForSession(authCallbackCode)
      if (error) throw error
      if (data.redirectType === 'recovery') {
        if (!sessionId(data.session)) throw new Error('invalid_recovery_link')
        rememberRecovery(data.session)
      }
      return data.session
    } finally {
      window.history.replaceState(window.history.state, '', import.meta.env.BASE_URL)
    }
  })()
  return emailLinkExchange
}

export async function updateRecoveredPassword(password, expectedSession) {
  const { data: { session }, error } = await supabase.auth.getSession()
  if (error) throw error
  if (!isRecoverySession(session) || sessionId(session) !== sessionId(expectedSession)) {
    throw Object.assign(new Error('recovery_session_expired'), { code: 'recovery_session_expired' })
  }
  const { error: updateError } = await supabase.auth.updateUser({ password })
  if (updateError) throw updateError
}

export async function leaveRecovery(session) {
  const id = sessionId(session)
  if (id && isRecoverySession(session)) {
    const { data, error: sessionError } = await supabase.auth.getSession()
    if (sessionError) throw sessionError
    if (sessionId(data.session) === id) {
      const { error } = await logout()
      if (error) throw error
    }
    if (recoverySession === id) recoverySession = null
    try {
      if (localStorage.getItem(RECOVERY_KEY) === id) localStorage.removeItem(RECOVERY_KEY)
    } catch {
      // Сессия уже завершена или сменилась, а старый идентификатор не даёт доступа.
    }
  }
  window.location.replace(import.meta.env.BASE_URL)
}

export function logout() {
  return supabase.auth.signOut({ scope: 'local' })
}
