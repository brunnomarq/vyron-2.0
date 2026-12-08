import { authConfigured, loadAuth, loginUrl, useAccountDatabase } from './auth-client.js?v=9'

const login = document.querySelector('#open-login')
const logout = document.querySelector('#sign-out')
const accessMessage = document.querySelector('#access-message')

function returnToLogin() {
  document.body.classList.add('session-pending')
  document.querySelectorAll('dialog[open]').forEach(dialog => dialog.close())
  document.querySelector('#view').replaceChildren()
  location.replace(loginUrl({ route: location.hash, reason: 'sessao' }))
}

async function openApp() {
  if (!authConfigured) {
    document.body.classList.remove('session-pending')
    await import('./app.js?v=14')
    return
  }

  const auth = await loadAuth()
  const { data: { session }, error: sessionError } = await auth.getSession()
  if (sessionError?.name === 'AuthRetryableFetchError') throw sessionError
  if (!session) {
    returnToLogin()
    return
  }
  const { data: { user }, error } = await auth.getUser()
  if (error?.name === 'AuthRetryableFetchError') throw error
  if (!user || user.id !== session.user.id) {
    returnToLogin()
    return
  }

  let leaving = false
  auth.onAuthStateChange((_event, nextSession) => {
    if (nextSession?.user.id === user.id) return
    leaving = true
    returnToLogin()
  })
  useAccountDatabase(user.id)
  document.querySelector('#task-sync-account').textContent = user.email ?? 'Conta conectada'
  await import('./app.js?v=14')
  if (leaving) return
  // Prevent the back button from restoring a rendered private page from its cache.
  window.addEventListener('pagehide', () => document.body.classList.add('session-pending'))
  window.addEventListener('pageshow', event => {
    if (event.persisted) location.reload()
  })
  login.hidden = true
  logout.hidden = false
  logout.addEventListener('click', async () => {
    logout.disabled = true
    logout.textContent = 'Saindo…'
    try {
      await Promise.race([
        import('./push.js?v=10').then(module => module.stopDevicePush()).catch(() => {}),
        new Promise(resolve => setTimeout(resolve, 1500)),
      ])
      const { error } = await auth.signOut({ scope: 'local' })
      if (error) throw error
      if (!leaving) returnToLogin()
    } catch {
      logout.disabled = false
      logout.textContent = 'Sair'
      document.querySelector('#account-status').textContent = 'Não foi possível sair. Tente novamente.'
    }
  })
  document.body.classList.remove('session-pending')
}

openApp().catch(() => {
  accessMessage.textContent = navigator.onLine
    ? 'Não foi possível abrir o VYRON. Recarregue a página para tentar novamente.'
    : 'Sem conexão. Conecte-se à internet para acessar o VYRON.'
})
