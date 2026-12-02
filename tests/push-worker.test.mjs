import { readFile } from 'node:fs/promises'
import { runInNewContext } from 'node:vm'
import assert from 'node:assert/strict'
import { test } from 'node:test'

const source = await readFile(new URL('../dist/sw.js', import.meta.url), 'utf8')

function worker(windows = []) {
  const handlers = new Map()
  const notifications = []
  const opens = []
  runInNewContext(source, {
    URL,
    self: {
      registration: {
        scope: 'https://example.invalid/vyron-2.0/',
        showNotification: async (title, details) => { notifications.push({ title, ...details }) },
      },
      clients: { matchAll: async () => windows, openWindow: async target => { opens.push(target) } },
      addEventListener: (name, callback) => handlers.set(name, callback),
    },
  })
  async function dispatch(event, data) {
    let completed
    handlers.get(event)({ ...data, waitUntil: promise => { completed = promise } })
    await completed
  }
  return { dispatch, notifications, opens }
}

test('o service worker mostra o lembrete ao receber um push', async () => {
  const instance = worker()
  await instance.dispatch('push', { data: { json: () => ({ body: 'Notificação de teste', tag: 'vyron-test' }) } })
  assert.equal(instance.notifications[0].title, 'VYRON')
  assert.equal(instance.notifications[0].body, 'Notificação de teste')
  assert.equal(instance.notifications[0].tag, 'vyron-test')
  await instance.dispatch('push', { data: { json: () => { throw new Error('invalid data') } } })
  assert.equal(instance.notifications[1].body, 'Você tem um lembrete no VYRON.')
})

test('um toque abre o VYRON ou foca uma janela existente do aplicativo', async () => {
  const first = worker()
  let closed = false
  await first.dispatch('notificationclick', { notification: { close: () => { closed = true } } })
  assert.equal(closed, true)
  assert.deepEqual(first.opens, ['https://example.invalid/vyron-2.0/'])

  let focused = false
  const second = worker([{ url: 'https://example.invalid/vyron-2.0/#configuracoes', focus: async () => { focused = true } }])
  await second.dispatch('notificationclick', { notification: { close() {} } })
  assert.equal(focused, true)
  assert.deepEqual(second.opens, [])
})
