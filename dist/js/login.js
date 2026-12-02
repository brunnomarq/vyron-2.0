import { authConfigured, dashboardUrl, loadAuth, loginUrl } from './auth-client.js?v=5'

const screens = {
  entrar: ['Entrar no VYRON', 'Use seu e-mail e sua senha para abrir seu espaço.', 'Entrar'],
  cadastro: ['Criar conta', 'Use seu e-mail e escolha uma senha de pelo menos 8 caracteres.', 'Criar conta'],
  recuperar: ['Recuperar senha', 'Informe o e-mail usado na sua conta.', 'Enviar link de recuperação'],
  'nova-senha': ['Definir nova senha', 'Escolha uma senha de pelo menos 8 caracteres.', 'Salvar nova senha'],
}

const query = new URLSearchParams(location.search)
const requestedMode = query.get('modo')
const mode = Object.hasOwn(screens, requestedMode) ? requestedMode : 'entrar'
const route = query.get('voltar')
const form = document.querySelector('#login-form')
const fieldset = form.querySelector('fieldset')
const submit = form.querySelector('[type=submit]')
const email = form.elements.email
const password = form.elements.password
const visibility = document.querySelector('#password-visibility')
const status = document.querySelector('#login-status')
const errorBox = document.querySelector('#login-error')
const back = document.querySelector('#login-back')
const signUp = document.querySelector('#login-sign-up')
const reset = document.querySelector('#login-reset')
const localBack = document.querySelector('#local-back')

const [title, description, action] = screens[mode]
document.title = `${title} · VYRON`
document.querySelector('#login-title').textContent = title
document.querySelector('#login-description').textContent = description
submit.textContent = action

const needsEmail = mode !== 'nova-senha'
document.querySelector('#email-field').hidden = !needsEmail
email.disabled = !needsEmail
email.required = needsEmail
email.autocomplete = mode === 'entrar' ? 'username' : 'email'
const needsPassword = mode !== 'recuperar'
document.querySelector('#password-field').hidden = !needsPassword
password.disabled = !needsPassword
password.required = needsPassword
if (mode === 'cadastro' || mode === 'nova-senha') {
  password.minLength = 8
  password.autocomplete = 'new-password'
}

back.href = loginUrl({ route })
back.hidden = mode === 'entrar'
signUp.href = loginUrl({ mode: 'cadastro', route })
signUp.hidden = mode !== 'entrar'
reset.href = loginUrl({ mode: 'recuperar', route })
reset.hidden = !['entrar', 'nova-senha'].includes(mode)

visibility.addEventListener('click', () => {
  const show = password.type === 'password'
  password.type = show ? 'text' : 'password'
  visibility.textContent = show ? 'Ocultar' : 'Mostrar'
  visibility.setAttribute('aria-pressed', String(show))
})

function showMessage(message = '', isError = false) {
  status.textContent = isError ? '' : message
  status.hidden = isError || !message
  errorBox.textContent = isError ? message : ''
  errorBox.hidden = !isError
}

function setBusy(busy, label = 'Aguarde…') {
  fieldset.disabled = busy
  form.setAttribute('aria-busy', String(busy))
  submit.textContent = busy ? label : action
}

function explainError(error) {
  const messages = {
    invalid_credentials: 'E-mail ou senha incorretos.',
    email_not_confirmed: 'Confirme seu e-mail antes de entrar.',
    weak_password: 'Escolha uma senha mais forte.',
    same_password: 'Escolha uma senha diferente da atual.',
    over_email_send_rate_limit: 'Aguarde alguns minutos antes de solicitar outro e-mail.',
    over_request_rate_limit: 'Muitas tentativas. Aguarde alguns minutos e tente novamente.',
    email_address_invalid: 'Informe um endereço de e-mail válido.',
    signup_disabled: 'O cadastro está indisponível no momento.',
    otp_expired: 'Este link expirou. Solicite um novo e-mail.',
  }
  return Object.hasOwn(messages, error?.code)
    ? messages[error.code]
    : 'Não foi possível concluir. Verifique a conexão e tente novamente.'
}

function clearCallback() {
  const url = loginUrl({ mode: mode === 'entrar' ? undefined : mode, route })
  history.replaceState(null, '', url)
}

async function start() {
  if (!authConfigured) {
    form.setAttribute('aria-busy', 'false')
    showMessage('O login por e-mail aguarda a configuração do serviço de contas.')
    localBack.hidden = false
    return
  }

  const auth = await loadAuth()
  const code = query.get('code')
  const callbackError = query.has('error') || query.has('error_code')
  if (code || callbackError) clearCallback()

  if (callbackError) {
    showMessage('O link expirou ou já foi usado. Você pode solicitar um novo.', true)
  } else if (mode === 'nova-senha' || code) {
    const flowId = query.get('sb_flow_id')
    const result = code ? await auth.exchangeCodeForSession(code, flowId ? { flowId } : undefined) : null
    if (!result?.data?.session || result.error) {
      showMessage('O link não pôde ser validado. Abra-o no navegador em que fez o pedido ou solicite outro.', true)
    } else if (mode === 'nova-senha' && result.data.redirectType === 'recovery') {
      showMessage()
      setBusy(false)
      form.addEventListener('submit', event => handleSubmit(event, auth))
      return
    } else if (mode !== 'nova-senha') {
      location.replace(dashboardUrl(route))
      return
    } else {
      showMessage('Solicite um novo link de recuperação para alterar sua senha.', true)
    }
  } else {
    showMessage(query.get('motivo') === 'sessao' ? 'Entre para acessar seu espaço.' : '')
    if (mode === 'entrar') {
      const { data } = await auth.getSession()
      if (data.session) {
        const { data: verified } = await auth.getUser()
        if (verified.user?.id === data.session.user.id) {
          location.replace(dashboardUrl(route))
          return
        }
      }
    }
  }

  if (mode === 'nova-senha') {
    form.setAttribute('aria-busy', 'false')
    return
  }
  setBusy(false)
  form.addEventListener('submit', event => handleSubmit(event, auth))
}

async function handleSubmit(event, auth) {
  event.preventDefault()
  if (fieldset.disabled || !form.reportValidity()) return
  const address = email.value.trim()
  const secret = password.value
  setBusy(true)
  showMessage()
  let navigating = false

  try {
    if (mode === 'entrar') {
      const { error } = await auth.signInWithPassword({ email: address, password: secret })
      if (error) throw error
    } else if (mode === 'cadastro') {
      const { data, error } = await auth.signUp({
        email: address,
        password: secret,
        options: { emailRedirectTo: loginUrl().href },
      })
      if (error) throw error
      password.value = ''
      if (!data.session) {
        showMessage('Se o cadastro foi aceito, enviaremos um link de confirmação para o e-mail informado.')
        return
      }
    } else if (mode === 'recuperar') {
      const { error } = await auth.resetPasswordForEmail(address, {
        redirectTo: loginUrl({ mode: 'nova-senha' }).href,
      })
      if (error) throw error
      showMessage('Se houver uma conta com esse e-mail, você receberá um link. Abra-o neste navegador.')
      return
    } else {
      const { error } = await auth.updateUser({ password: secret })
      if (error) throw error
    }
    password.value = ''
    navigating = true
    location.replace(dashboardUrl(route))
  } catch (error) {
    showMessage(explainError(error), true)
  } finally {
    if (!navigating) setBusy(false)
  }
}

start().catch(() => {
  form.setAttribute('aria-busy', 'false')
  showMessage('O serviço de login está indisponível. Recarregue a página para tentar novamente.', true)
})
