import { getSupabaseClient } from './auth-client.js?v=9'
import * as local from './db.js?v=9'
import { checked, rows } from './library-data.js?v=9'

const taskTable = 'vyron_tasks'
const preferenceTable = 'vyron_preferences'
const taskConflict = { onConflict: 'user_id,id', ignoreDuplicates: true, defaultToNull: false }
const preferenceConflict = { onConflict: 'user_id,key' }
const fields = {
  id: 'id', title: 'title', description: 'description', category: 'category',
  due: 'due', priority: 'priority', createdAt: 'created_at_ms', completedAt: 'completed_at_ms',
}
let migration

function toRow(task) {
  return Object.fromEntries(Object.entries(fields)
    .filter(([key]) => Object.hasOwn(task, key))
    .map(([key, column]) => [column, key === 'due' ? task[key] || null : task[key]]))
}

function fromRow(row) {
  return Object.fromEntries(Object.entries(fields)
    .map(([key, column]) => [key, key === 'due' ? row[column] ?? '' : row[column]]))
}

async function migrateLocal(client) {
  const snapshot = await Promise.all([
    local.listTasks(), local.readName(), local.readTasksImported(),
  ]).catch(() => null)
  // The account still works in browsers that deny access to IndexedDB.
  if (!snapshot) return
  const [tasks, name, imported] = snapshot
  if (imported) return
  for (let start = 0; start < tasks.length; start += 100) {
    checked(await client.from(taskTable).upsert(tasks.slice(start, start + 100).map(toRow), taskConflict))
  }
  if (name) {
    checked(await client.from(preferenceTable).upsert({ key: 'name', value: name },
      { ...preferenceConflict, ignoreDuplicates: true }))
  }
  await local.markTasksImported().catch(() => {})
}

async function accountClient() {
  const client = await getSupabaseClient()
  if (client) {
    migration ??= migrateLocal(client).catch(error => {
      migration = undefined
      throw error
    })
    await migration
  }
  return client
}

export async function listTasks() {
  const client = await accountClient()
  if (!client) return local.listTasks()
  return (await rows(() => client.from(taskTable).select().eq('deleted', false).order('id'))).map(fromRow)
}

export async function saveTask(task) {
  const client = await accountClient()
  if (!client) return local.saveTask(task)
  checked(await client.from(taskTable).upsert(toRow(task), taskConflict))
}

export async function updateTask(id, patch) {
  const client = await accountClient()
  if (!client) return local.updateTask(id, task => ({ ...task, ...patch }))
  const row = checked(await client.from(taskTable).update(toRow(patch))
    .eq('id', id).eq('deleted', false).select().single())
  return fromRow(row)
}

export async function deleteTask(id) {
  const client = await accountClient()
  if (!client) return local.deleteTask(id)
  checked(await client.from(taskTable).update({ deleted: true }).eq('id', id).eq('deleted', false))
}

export async function listPreferences() {
  const client = await accountClient()
  if (!client) return { name: await local.readName() }
  const preferences = checked(await client.from(preferenceTable).select('key,value'))
  return Object.fromEntries(preferences.map(({ key, value }) => [key, value]))
}

export async function savePreference(key, value, { legacy = false } = {}) {
  const client = await accountClient()
  if (!client) {
    if (key === 'name') await local.saveName(value)
    return
  }
  checked(await client.from(preferenceTable).upsert({ key, value },
    { ...preferenceConflict, ignoreDuplicates: legacy }))
}
