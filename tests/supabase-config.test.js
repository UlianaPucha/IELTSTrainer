import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createClient } from '@supabase/supabase-js'

vi.mock('@supabase/supabase-js', () => ({ createClient: vi.fn() }))

beforeEach(() => {
  vi.resetModules()
  vi.resetAllMocks()
  vi.stubGlobal('window', { location: { search: '' } })
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

it.each([
  { config: 'пустой URL', url: '', key: 'sb_publishable_test' },
  { config: 'обычный HTTP для внешнего адреса', url: 'http://example.com', key: 'sb_publishable_test' },
  { config: 'ключ другого формата', url: 'https://example.com', key: 'not-a-publishable-key' },
])('L10. Не создаёт клиент Supabase при неверной конфигурации: $config', async ({ url, key }) => {
  vi.stubEnv('VITE_SUPABASE_URL', url)
  vi.stubEnv('VITE_SUPABASE_PUBLISHABLE_KEY', key)

  const { supabase } = await import('../src/api/supabase.js')
  expect(supabase).toBeNull()
  expect(createClient).not.toHaveBeenCalled()
})
