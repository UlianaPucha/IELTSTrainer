import { createClient } from '@supabase/supabase-js'

export const authCallbackCode = new URLSearchParams(window.location.search).get('code')

function configuredClient() {
  const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim() ?? ''
  if (!/^sb_publishable_[\w-]+$/.test(key)) return null

  try {
    const url = new URL(import.meta.env.VITE_SUPABASE_URL?.trim() ?? '')
    const local = url.protocol === 'http:' && url.hostname === '127.0.0.1'
    if (!local && url.protocol !== 'https:') return null
    return createClient(url.href, key, {
      auth: { flowType: 'pkce', detectSessionInUrl: !authCallbackCode },
    })
  } catch {
    return null
  }
}

export const supabase = configuredClient()
