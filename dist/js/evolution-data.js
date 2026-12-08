import { getSupabaseClient, loginUrl } from './auth-client.js?v=9'
import { checked, rows } from './library-data.js?v=9'

const tableName = 'vyron_personal_items'

async function requireClient() {
  const client = await getSupabaseClient()
  if (!client) throw new Error('Entre na sua conta para usar esta área.')
  return client
}

export async function readItems({ kinds, trash = false } = {}) {
  const client = await requireClient()
  return rows(() => {
    let query = client.from(tableName).select().order('id')
    if (kinds?.length) query = query.in('kind', kinds)
    return trash ? query.not('deleted_at', 'is', null) : query.is('deleted_at', null)
  })
}

export async function saveItem(item, changes) {
  const client = await requireClient()
  const table = client.from(tableName)
  const query = item.id ? table.update(changes).eq('id', item.id).is('deleted_at', null)
    : table.insert({ id: changes.id, kind: item.kind, title: changes.title, category: changes.category, due: changes.due, detail: changes.detail })
  const guarded = item.updated_at ? query.eq('updated_at', item.updated_at) : query
  const saved = checked(await guarded.select().maybeSingle())
  if (!saved) throw new Error('Este item mudou em outro aparelho. Atualize a lista e tente novamente.')
  return saved
}

export async function trashItem(item, restore = false) {
  const client = await requireClient()
  const table = client.from(tableName)
  const query = restore ? table.update({ deleted_at: null }).not('deleted_at','is',null)
    : table.update({ deleted_at: new Date().toISOString() }).is('deleted_at',null)
  const changed = checked(await query.eq('id', item.id).eq('updated_at', item.updated_at).select('id').maybeSingle())
  if (!changed) throw new Error('O item foi atualizado. Abra a lista novamente.')
}

export async function purgeItem(item) {
  const client = await requireClient()
  return checked(await client.from(tableName).delete().eq('id', item.id).not('deleted_at','is',null).select('id').single())
}

export async function readActivity() {
  const client = await requireClient()
  return checked(await client.from('vyron_activity').select('item_kind, item_id, action, happened_at')
    .order('happened_at', { ascending: false }).order('id', { ascending: false }).limit(100))
}

export async function readRecordTrash() {
  const client = await requireClient()
  return rows(()=>client.from('vyron_record_trash').select('kind,id,title,deleted_at').order('id'))
}

export async function manageRecordTrash(item,restore) {
  const client = await requireClient()
  if (!checked(await client.rpc('vyron_manage_record_trash',{target:item.id,category:item.kind,restore_item:restore}))) {
    throw new Error('Registro da lixeira indisponível.')
  }
}

export async function backupWorkspace() {
  const client = await requireClient()
  return checked(await client.rpc('vyron_backup_workspace'))
}

export async function readBackups() {
  const client = await requireClient()
  return checked(await client.from('vyron_workspace_backups').select('id,created_at').order('created_at', {ascending:false}).limit(14))
}

export async function restoreWorkspace(id) {
  const client = await requireClient()
  return checked(await client.rpc('vyron_restore_workspace',{backup:id}))
}

export function accountLink(route) {
  return loginUrl({ route: '#' + route }).href
}
