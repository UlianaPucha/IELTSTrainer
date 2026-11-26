import { supabase } from './api/supabase.js'

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
export const MIN_PASSWORD = 8

export function login(email, password) {
  return supabase.auth.signInWithPassword({ email: email.trim(), password })
}

export function register(email, password) {
  return supabase.auth.signUp({
    email: email.trim(),
    password,
    options: { emailRedirectTo: window.location.origin + window.location.pathname },
  })
}

export function logout() {
  return supabase.auth.signOut({ scope: 'local' })
}
