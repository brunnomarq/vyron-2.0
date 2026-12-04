import { getDatabaseName } from './auth-client.js?v=9'

// Uma transação concluída confirma que a alteração já chegou ao banco.
const database = new Promise((resolve, reject) => {
  const request = indexedDB.open(getDatabaseName(), 1)
  request.onupgradeneeded = () => {
    request.result.createObjectStore('tasks', { keyPath: 'id' })
    request.result.createObjectStore('preferences')
  }
  request.onsuccess = () => {
    const connection = request.result
    connection.onversionchange = () => connection.close()
    resolve(connection)
  }
  request.onerror = () => reject(request.error)
  request.onblocked = () => reject(new Error('Abra o VYRON em uma única aba e tente de novo.'))
})

async function access(collection, mode, operation) {
  const connection = await database
  return new Promise((resolve, reject) => {
    const transaction = connection.transaction(collection, mode)
    const request = operation(transaction.objectStore(collection))
    transaction.oncomplete = () => resolve(request.result)
    transaction.onabort = () => reject(transaction.error ?? new Error('Gravação interrompida.'))
  })
}

export function listTasks() {
  return access('tasks', 'readonly', store => store.getAll())
}

export function saveTask(task) {
  return access('tasks', 'readwrite', store => store.add(task))
}

export async function updateTask(id, update) {
  const connection = await database
  return new Promise((resolve, reject) => {
    const transaction = connection.transaction('tasks', 'readwrite')
    const store = transaction.objectStore('tasks')
    const request = store.get(id)
    let updated
    request.onsuccess = () => {
      if (!request.result) return
      updated = update(request.result)
      store.put(updated)
    }
    transaction.oncomplete = () => {
      if (updated) resolve(updated)
      else reject(new Error('Tarefa excluída.'))
    }
    transaction.onabort = () => reject(transaction.error)
  })
}

export function deleteTask(id) {
  return access('tasks', 'readwrite', store => store.delete(id))
}

export function readName() {
  return access('preferences', 'readonly', store => store.get('name'))
}

export function saveName(name) {
  return access('preferences', 'readwrite', store => store.put(name, 'name'))
}

// Only the original, unsigned database may be recovered explicitly.
export function readLegacyTasks() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('vyron')
    request.onupgradeneeded = () => request.transaction.abort()
    request.onerror = () => {
      if (request.error?.name === 'AbortError') resolve([])
      else reject(request.error)
    }
    request.onblocked = () => reject(new Error('Feche as outras abas do VYRON e tente novamente.'))
    request.onsuccess = () => {
      const db = request.result
      if (!db.objectStoreNames.contains('tasks')) {
        db.close()
        resolve([])
        return
      }
      const tx = db.transaction('tasks', 'readonly')
      const records = tx.objectStore('tasks').getAll()
      tx.oncomplete = () => { db.close(); resolve(records.result) }
      tx.onabort = () => { db.close(); reject(tx.error) }
    }
  })
}
