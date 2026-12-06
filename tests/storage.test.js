import { afterEach, expect, it, vi } from 'vitest'
import { readAuthDraft, saveAuthDraft } from '../src/storage.js'

afterEach(() => vi.unstubAllGlobals())

it('L15. Возвращает пустой черновик и сохраняет работоспособность при недоступном хранилище', () => {
  const denied = () => { throw new Error('Storage unavailable') }
  vi.stubGlobal('localStorage', { getItem: denied, setItem: denied, removeItem: denied })

  expect(readAuthDraft()).toBe('')
  expect(() => saveAuthDraft('student@example.com')).not.toThrow()
  expect(() => saveAuthDraft('')).not.toThrow()
})
