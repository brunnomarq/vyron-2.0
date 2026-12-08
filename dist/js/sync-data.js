import { getSupabaseClient } from './auth-client.js?v=9'
import * as local from './db.js?v=13'
import { checked, rows } from './library-data.js?v=9'

const taskTable = 'vyron_tasks'
const preferenceTable = 'vyron_preferences'
const taskConflict = { onConflict: 'user_id,id', ignoreDuplicates: true, defaultToNull: false }
const preferenceConflict = { onConflict: 'user_id,key' }
const fields = {
  id: 'id', title: 'title', description: 'description', category: 'category',
  due: 'due', priority: 'priority', createdAt: 'created_at_ms', completedAt: 'completed_at_ms', kanbanColumn: 'kanban_column',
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

async function importTasks(client, tasks) {
  let imported = 0
  for (let start = 0; start < tasks.length; start += 100) {
    const batch = tasks.slice(start, start + 100).map(toRow)
    const inserted = checked(await client.from(taskTable).upsert(batch, taskConflict).select('id'))
    imported += inserted.length
  }
  return { found: tasks.length, imported }
}

export async function syncLocalTasks({ retry = false, legacy = false } = {}) {
  const client = await getSupabaseClient()
  if (!client) return null
  if (legacy) return importTasks(client, await local.readLegacyTasks())
  if (retry && migration) {
    await migration.catch(() => {})
    migration = undefined
  }
  migration ??= (async () => {
    const tasks = await local.listTasks()
    const result = await importTasks(client, tasks)
    const name = await local.readName()
    if (name) {
      checked(await client.from(preferenceTable).upsert({ key: 'name', value: name },
        { ...preferenceConflict, ignoreDuplicates: true }))
    }
    return result
  })().catch(error => {
    migration = undefined
    throw error
  })
  return migration
}

export async function listTasks() {
  const client = await getSupabaseClient()
  if (!client) return local.listTasks()
  return (await rows(() => client.from(taskTable).select().eq('deleted', false).order('id'))).map(fromRow)
}

export async function saveTask(task) {
  const client = await getSupabaseClient()
  if (!client) return local.saveTask(task)
  checked(await client.from(taskTable).upsert(toRow(task), taskConflict))
}

export async function updateTask(id, patch) {
  const client = await getSupabaseClient()
  if (!client) return local.updateTask(id, task => ({ ...task, ...patch }))
  const row = checked(await client.from(taskTable).update(toRow(patch))
    .eq('id', id).eq('deleted', false).select().single())
  return fromRow(row)
}

export async function deleteTask(id) {
  const client = await getSupabaseClient()
  if (!client) return local.deleteTask(id)
  checked(await client.from(taskTable).update({ deleted: true }).eq('id', id).eq('deleted', false))
}

export async function listPreferences() {
  const client = await getSupabaseClient()
  if (!client) return { name: await local.readName() }
  const preferences = checked(await client.from(preferenceTable).select('key,value'))
  return Object.fromEntries(preferences.map(({ key, value }) => [key, value]))
}

export async function savePreference(key, value, { legacy = false } = {}) {
  const client = await getSupabaseClient()
  if (!client) {
    if (key === 'name') await local.saveName(value)
    return
  }
  checked(await client.from(preferenceTable).upsert({ key, value },
    { ...preferenceConflict, ignoreDuplicates: legacy }))
}
