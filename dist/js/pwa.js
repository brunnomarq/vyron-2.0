export const appVersion = '2.1.0'
const state = new EventTarget()
const standalone = matchMedia('(display-mode: standalone)')
let installPrompt
let installedHere = false
let registration
let reloadOnActivate = false
let registrationFailed = false

function changed() {
  state.dispatchEvent(new Event('change'))
}

window.addEventListener('beforeinstallprompt', event => {
  event.preventDefault()
  installPrompt = event
  changed()
})

window.addEventListener('appinstalled', () => {
  installedHere = true
  installPrompt = null
  changed()
})

window.addEventListener('online', changed)
window.addEventListener('offline', changed)
standalone.addEventListener?.('change', changed)

export function pwaStatus() {
  return {
    installed: standalone.matches || navigator.standalone === true || installedHere,
    canInstall: Boolean(installPrompt),
    ios: /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1),
    online: navigator.onLine,
    waiting: Boolean(registration?.waiting),
    supported: 'serviceWorker' in navigator,
    active: Boolean(registration?.active),
    registrationFailed,
  }
}

export async function promptInstall() {
  if (!installPrompt) return false
  const prompt = installPrompt
  installPrompt = null
  try {
    await prompt.prompt()
    const { outcome } = await prompt.userChoice
    if (outcome === 'accepted') installedHere = true
    return installedHere
  } finally {
    changed()
  }
}

export function observePwa(callback, signal) {
  state.addEventListener('change', callback, { signal })
}

export async function checkAppUpdate() {
  if (!registration) throw new Error('O modo instalável ainda não está disponível.')
  await registration.update()
  const worker = registration.installing
  if (worker) await new Promise(resolve => {
    if (['installed', 'activated', 'redundant'].includes(worker.state)) return resolve()
    worker.addEventListener('statechange', () => {
      if (['installed', 'activated', 'redundant'].includes(worker.state)) resolve()
    })
  })
  return Boolean(registration.waiting)
}

export function applyAppUpdate() {
  if (registration?.waiting) {
    reloadOnActivate = true
    registration.waiting.postMessage({ type: 'VYRON_ACTIVATE' })
  }
}

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (reloadOnActivate) location.reload()
    else changed()
  })
  navigator.serviceWorker.register(new URL('../sw.js', import.meta.url), { updateViaCache: 'none' })
    .then(workerRegistration => {
      registration = workerRegistration
      registration.addEventListener('updatefound', () => registration.installing?.addEventListener('statechange', changed))
      changed()
    }).catch(() => {
      registrationFailed = true
      changed()
    })
}

function installUi() {
  const button = document.querySelector('#install-vyron')
  const dialog = document.querySelector('#install-dialog')
  const status = document.querySelector('#connection-banner')
  const instructions = document.querySelector('#install-instructions')
  if (!button || !dialog) return
  const update = () => {
    const { installed, online } = pwaStatus()
    button.hidden = installed
    status.hidden = online
  }
  observePwa(update)
  update()
  button.addEventListener('click', async () => {
    try {
      if (pwaStatus().canInstall) {
        await promptInstall()
        return
      }
    } catch {
      // The instructions remain available when the native prompt fails.
    }
    instructions.textContent = pwaStatus().ios
      ? 'Abra o VYRON no Safari. Toque em Compartilhar, selecione Adicionar à Tela de Início e confirme em Adicionar.'
      : 'No Chrome ou Edge, procure Instalar VYRON na barra de endereço ou no menu do navegador. No Safari do macOS, procure Adicionar ao Dock no menu Arquivo. Se a opção estiver ausente, abra o site em um navegador compatível.'
    dialog.showModal()
  })
  dialog.querySelector('button').addEventListener('click', () => dialog.close())
}

installUi();
