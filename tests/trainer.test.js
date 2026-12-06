import { beforeEach, describe, expect, it, vi } from 'vitest'
import { supabase } from '../src/api/supabase.js'
import { writeTrainer } from '../src/api/trainer.js'

vi.mock('../src/api/supabase.js', () => ({
  supabase: {
    auth: { getSession: vi.fn() },
    rpc: vi.fn(),
  },
}))

const userId = 'account-a'
const action = 'reading.answer'
const payload = { passage_id: 'text-1', question_id: 'q1', option: 0, revision: null }

describe('A1. Запись от имени активного аккаунта', () => {
  beforeEach(() => {
    vi.resetAllMocks()
  })

  it('передаёт ответ и токен текущей сессии в ielts_write', async () => {
    const data = { answers: { q1: 0 } }
    const setHeader = vi.fn().mockResolvedValue({ data, error: null })
    supabase.auth.getSession.mockResolvedValue({
      data: { session: { user: { id: userId }, access_token: 'test-token-a' } },
      error: null,
    })
    supabase.rpc.mockReturnValue({ setHeader })

    await expect(writeTrainer(userId, action, payload)).resolves.toEqual(data)
    expect(supabase.rpc).toHaveBeenCalledTimes(1)
    expect(supabase.rpc).toHaveBeenCalledWith('ielts_write', { p_action: action, p_data: payload })
    expect(setHeader).toHaveBeenCalledWith('Authorization', 'Bearer test-token-a')
  })

  it.each([
    { situation: 'сессия завершилась', session: null },
    { situation: 'аккаунт сменился', session: { user: { id: 'account-b' }, access_token: 'test-token-b' } },
  ])('отклоняет запись с session_changed, когда $situation', async ({ session }) => {
    supabase.auth.getSession.mockResolvedValue({ data: { session }, error: null })

    await expect(writeTrainer(userId, action, payload)).rejects.toThrow('session_changed')
    expect(supabase.rpc).not.toHaveBeenCalled()
  })
})
