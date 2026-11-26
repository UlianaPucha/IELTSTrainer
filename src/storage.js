// У новой формы свой ключ. Ключи демо-версии остаются в браузере.
const AUTH_DRAFT_KEY = 'ielts.supabase.authDraft'

export function readAuthDraft() {
  try {
    return localStorage.getItem(AUTH_DRAFT_KEY) ?? ''
  } catch {
    return ''
  }
}

export function saveAuthDraft(email) {
  try {
    if (email) localStorage.setItem(AUTH_DRAFT_KEY, email)
    else localStorage.removeItem(AUTH_DRAFT_KEY)
  } catch {
    // Введённый email остаётся в состоянии формы до перезагрузки.
  }
}
