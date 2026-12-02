import { getSupabaseClient } from './auth-client.js?v=9'
import { supabasePublishableKey, supabaseUrl } from './auth-config.js?v=4'

const vapidPublicKey = 'BOM_ju2lQivj7s7K7x649yxh1T0Q_gl3KC9WjHKk0rkCaV7cNY5hlY0N4C1F9qjbjMxAA897fbC9q2C37Klhsa4'
const table = 'vyron_push_subscriptions'
const supported = () => 'Notification' in window && 'PushManager' in window && 'serviceWorker' in navigator

function decodeKey(value) {
  const base64 = value.replaceAll('-', '+').replaceAll('_', '/').padEnd(Math.ceil(value.length / 4) * 4, '=')
  return Uint8Array.from(atob(base64), character => character.charCodeAt(0))
}

function isAppleMobile() {
  return /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
}

function result({ data, error }) {
  if (error) throw error
  return data
}

async function deviceSubscription() {
  return (await navigator.serviceWorker.ready).pushManager.getSubscription()
}

export async function stopDevicePush() {
  if (!supported()) return
  const registration = await navigator.serviceWorker.getRegistration()
  const subscription = await registration?.pushManager.getSubscription()
  if (!subscription) return
  const client = await getSupabaseClient()
  await Promise.allSettled([
    subscription.unsubscribe(),
    client?.from(table).delete().eq('endpoint', subscription.endpoint),
  ])
}

async function sendTest(client, id) {
  const session = result(await client.auth.getSession()).session
  if (!session) throw new Error('Entre novamente no VYRON.')
  const response = await fetch(supabaseUrl + '/functions/v1/vyron-push', {
    method: 'POST',
    headers: { apikey: supabasePublishableKey, Authorization: 'Bearer ' + session.access_token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'test', device_id: id }),
  })
  const data = await response.json()
  if (!response.ok || data.sent !== true) throw new Error(data.error || 'Não foi possível enviar a notificação de teste.')
}

export function mountPushSettings(view) {
  const page = view.querySelector('.theme-settings')
  const panel = document.createElement('section')
  panel.className = 'module-panel theme-panel'
  panel.setAttribute('aria-labelledby', 'push-heading')
  panel.innerHTML = `<h2 id="push-heading">Notificações</h2>
    <p class="theme-hint">Ative um lembrete diário no horário deste dispositivo.</p>
    <div class="module-form"><label>Horário do lembrete <input type="time" value="19:00" required></label></div>
    <div class="module-actions">
      <button class="primary" type="button" data-enable disabled>Ativar neste dispositivo</button>
      <button class="primary" type="button" data-save hidden>Salvar horário</button>
      <button class="secondary" type="button" data-test hidden>Enviar notificação de teste</button>
      <button class="secondary" type="button" data-disable hidden>Desativar</button>
    </div>
    <p role="status" aria-live="polite">Verificando as notificações deste dispositivo…</p>`
  page.append(panel)
  const time = panel.querySelector('input')
  const status = panel.querySelector('[role="status"]')
  const enable = panel.querySelector('[data-enable]')
  const save = panel.querySelector('[data-save]')
  const test = panel.querySelector('[data-test]')
  const disable = panel.querySelector('[data-disable]')
  const controls = [enable, save, test, disable]
  let client
  let device

  function update(message) {
    const active = Boolean(device)
    enable.hidden = active
    save.hidden = test.hidden = disable.hidden = !active
    enable.disabled = !client || Notification.permission === 'denied'
    status.textContent = message ?? (active ? 'Lembrete ativo neste dispositivo.' :
      (Notification.permission === 'denied' ? 'Permita notificações nos ajustes do navegador ou do celular.' : 'Lembrete desativado neste dispositivo.'))
  }

  const config = () => ({ reminder_time: time.value, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC' })

  async function readCurrent(subscription) {
    if (!subscription) return null
    return result(await client.from(table).select('id,reminder_time').eq('endpoint', subscription.endpoint).maybeSingle())
  }

  function run(action, validateTime = false) {
    return async () => {
      if (validateTime && !time.reportValidity()) return
      controls.forEach(button => { button.disabled = true })
      status.textContent = 'Aguarde…'
      try { update(await action()) }
      catch (error) { update(error instanceof Error ? error.message : 'Não foi possível concluir. Confira a conexão e tente novamente.') }
      finally {
        save.disabled = test.disabled = disable.disabled = false
      }
    }
  }

  if (!supported()) {
    time.disabled = true
    status.textContent = isAppleMobile()
      ? 'No iPhone, adicione o VYRON à Tela de Início pelo Safari e abra pelo ícone para ativar as notificações.'
      : 'Este navegador não oferece notificações do VYRON. Abra o aplicativo em um navegador compatível.'
    return
  }

  enable.addEventListener('click', run(async () => {
    if (await Notification.requestPermission() !== 'granted') return 'As notificações precisam da permissão deste dispositivo.'
    const registration = await navigator.serviceWorker.ready
    let subscription = await registration.pushManager.getSubscription()
    if (subscription) {
      device = await readCurrent(subscription)
      if (device) return 'Lembrete já ativo neste dispositivo.'
      await subscription.unsubscribe()
    }
    subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: decodeKey(vapidPublicKey),
    })
    const { endpoint, keys } = subscription.toJSON()
    try {
      device = result(await client.from(table).upsert({
        endpoint, p256dh: keys.p256dh, auth_key: keys.auth, ...config(),
      }, { onConflict: 'endpoint', defaultToNull: false }).select('id,reminder_time').single())
    } catch (error) {
      await subscription.unsubscribe().catch(() => {})
      throw error
    }
    return 'Lembrete diário ativado neste dispositivo.'
  }, true))

  save.addEventListener('click', run(async () => {
    device = result(await client.from(table).update(config()).eq('id', device.id).select('id,reminder_time').single())
    return 'Horário do lembrete salvo.'
  }, true))
  test.addEventListener('click', run(async () => {
    try {
      await sendTest(client, device.id)
      return 'Notificação de teste enviada. Confira a central de notificações do dispositivo.'
    } catch (error) {
      device = await readCurrent(await deviceSubscription()).catch(() => device)
      throw error
    }
  }))
  disable.addEventListener('click', run(async () => {
    result(await client.from(table).delete().eq('id', device.id))
    device = null
    const subscription = await deviceSubscription()
    if (subscription) await subscription.unsubscribe().catch(() => {})
    return 'Lembrete desativado neste dispositivo.'
  }))

  void (async () => {
    try {
      client = await getSupabaseClient()
      if (!client) return update('Entre com sua conta para configurar os lembretes.')
      const registration = await Promise.race([
        navigator.serviceWorker.ready,
        new Promise(resolve => setTimeout(() => resolve(null), 4000)),
      ])
      if (!registration?.active) {
        client = null
        return update('Recarregue o VYRON para ativar o serviço de notificações.')
      }
      device = await readCurrent(await registration.pushManager.getSubscription())
      if (device) time.value = device.reminder_time.slice(0, 5)
      update()
    } catch {
      client = null
      update('Não foi possível consultar as notificações. Recarregue e tente novamente.')
    }
  })()
}
