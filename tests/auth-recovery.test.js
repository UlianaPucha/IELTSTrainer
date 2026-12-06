import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const auth = vi.hoisted(() => ({
  exchangeCodeForSession: vi.fn(),
  getSession: vi.fn(),
  resetPasswordForEmail: vi.fn(),
  signOut: vi.fn(),
  signUp: vi.fn(),
  updateUser: vi.fn(),
}))

vi.mock('../src/api/supabase.js', () => ({
  authCallbackCode: 'test-verifier-code',
  supabase: { auth },
}))

const RECOVERY_KEY = 'ielts.supabase.passwordRecovery'
const ORIGIN = 'https://trainer.example.com'

function session(sessionId) {
  const claims = Buffer.from(JSON.stringify({ session_id: sessionId })).toString('base64url')
  return { access_token: `test.${claims}.signature` }
}

let storage
let location
let history

beforeEach(() => {
  vi.resetAllMocks()
  vi.resetModules()
  const values = new Map()
  storage = {
    getItem: vi.fn((key) => values.get(key) ?? null),
    setItem: vi.fn((key, value) => values.set(key, value)),
    removeItem: vi.fn((key) => values.delete(key)),
  }
  location = { origin: ORIGIN, replace: vi.fn() }
  history = { state: null, replaceState: vi.fn() }
  vi.stubGlobal('localStorage', storage)
  vi.stubGlobal('window', { location, history })
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe('L6. Сессия восстановления и адрес из письма', () => {
  it.each(['/', '/IELTSTrainer/'])('использует %s для писем, очистки кода и возврата ко входу', async (base) => {
    vi.stubEnv('BASE_URL', base)
    const recovering = session('recovery-a')
    auth.exchangeCodeForSession.mockResolvedValue({
      data: { session: recovering, redirectType: 'recovery' },
      error: null,
    })
    auth.getSession.mockResolvedValue({ data: { session: recovering }, error: null })
    auth.signOut.mockResolvedValue({ error: null })
    const { register, sendRecoveryEmail, completeAuthLink, leaveRecovery } = await import('../src/auth.js')

    register('student@example.com', 'test-password')
    sendRecoveryEmail('student@example.com')
    await completeAuthLink()
    await leaveRecovery(recovering)

    expect([
      auth.signUp.mock.calls[0][0].options.emailRedirectTo,
      auth.resetPasswordForEmail.mock.calls[0][1].redirectTo,
      history.replaceState.mock.calls[0][2],
      location.replace.mock.calls[0][0],
    ]).toEqual([ORIGIN + base, ORIGIN + base, base, base])
    expect(auth.signOut).toHaveBeenCalledWith({ scope: 'local' })
    expect(storage.getItem(RECOVERY_KEY)).toBeNull()
  })

  it('обменивает действительный код один раз и разрешает сменить пароль той же сессии после перезагрузки', async () => {
    const recovering = session('recovery-a')
    auth.exchangeCodeForSession.mockResolvedValue({
      data: { session: recovering, redirectType: 'recovery' },
      error: null,
    })
    const { completeAuthLink } = await import('../src/auth.js')

    await expect(Promise.all([completeAuthLink(), completeAuthLink()])).resolves.toEqual([recovering, recovering])
    expect(auth.exchangeCodeForSession).toHaveBeenCalledExactlyOnceWith('test-verifier-code')
    expect(storage.getItem(RECOVERY_KEY)).toBe('recovery-a')

    vi.resetModules()
    auth.getSession.mockResolvedValue({ data: { session: recovering }, error: null })
    auth.updateUser.mockResolvedValue({ error: null })
    const { updateRecoveredPassword } = await import('../src/auth.js')
    await updateRecoveredPassword('new-test-password', recovering)
    expect(auth.updateUser).toHaveBeenCalledExactlyOnceWith({ password: 'new-test-password' })
  })

  it('отказывает в смене пароля после смены сессии', async () => {
    const recovering = session('recovery-a')
    const { rememberRecovery, updateRecoveredPassword } = await import('../src/auth.js')
    rememberRecovery(recovering)
    auth.getSession.mockResolvedValue({ data: { session: session('other-session') }, error: null })

    await expect(updateRecoveredPassword('new-test-password', recovering))
      .rejects.toMatchObject({ code: 'recovery_session_expired' })
    expect(auth.updateUser).not.toHaveBeenCalled()
  })
})
