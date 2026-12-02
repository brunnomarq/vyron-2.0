import { getSupabaseClient } from './auth-client.js?v=6'
import { supabaseUrl, supabasePublishableKey } from './auth-config.js?v=4'

export const bucketName = 'vyron-files'
export const categories = ['Documentos', 'Estudos', 'Trabalho', 'Imagens', 'Planilhas', 'Apresentações', 'Financeiro', 'Pessoal', 'Outros']
export const formats = {
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  txt: 'text/plain',
  png: 'image/png',
  jpg: 'image/jpeg',
  webp: 'image/webp',
}
export const accepts = '.pdf,.docx,.xlsx,.pptx,.txt,.png,.jpg,.jpeg,.webp'

export function checked({ data, error }) {
  if (error) throw error
  return data
}

export async function rows(query) {
  const records = []
  const pageSize = 500
  for (let offset = 0; ; offset += pageSize) {
    const page = checked(await query().range(offset, offset + pageSize - 1))
    records.push(...page)
    if (page.length < pageSize) return records
  }
}

export async function getFileLimits(client) {
  const [limits] = checked(await client.rpc('vyron_file_limits'))
  if (!limits || !Number(limits.max_bytes) || !Array.isArray(limits.mime_types)) throw new Error('Os limites da Biblioteca ainda precisam ser configurados.')
  return limits
}

export function sizeLabel(size) {
  if (size < 1024) return size + ' B'
  const divisor = size < 1048576 ? 1024 : 1048576
  const unit = size < 1048576 ? ' KiB' : ' MiB'
  return new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 }).format(size / divisor) + unit
}

export async function inspectFile(file, limits) {
  const suffix = file.name.split('.').length > 1 ? file.name.split('.').at(-1).toLowerCase() : ''
  const ext = suffix === 'jpeg' ? 'jpg' : suffix
  if (!Object.hasOwn(formats, ext) || !limits.mime_types.includes(formats[ext])) throw new Error('Formato não permitido.')
  if (file.size === 0 || file.size > limits.max_bytes) throw new Error('Use um arquivo de até ' + sizeLabel(limits.max_bytes) + ', com conteúdo.')
  if (file.name.length > 240) throw new Error('O nome do arquivo excede 240 caracteres.')

  const buffer = await file.arrayBuffer()
  const bytes = new Uint8Array(buffer)
  const start = new TextDecoder().decode(bytes.slice(0, 12))
  const magic = (...prefix) => prefix.every((value, index) => bytes[index] === value)
  let valid
  if (ext === 'pdf') valid = start.startsWith('%PDF-')
  else if (ext === 'png') valid = magic(137, 80, 78, 71, 13, 10, 26, 10)
  else if (ext === 'jpg') valid = magic(255, 216, 255)
  else if (ext === 'webp') valid = start.startsWith('RIFF') && start.slice(8, 12) === 'WEBP'
  else if (ext === 'txt') valid = !bytes.includes(0)
  else {
    const folder = { docx: 'word/', xlsx: 'xl/', pptx: 'ppt/' }[ext]
    const names = new TextDecoder().decode(bytes)
    valid = magic(80, 75, 3, 4) && names.includes('[Content_Types].xml') && names.includes(folder)
  }
  if (!valid) throw new Error('O conteúdo não corresponde ao formato informado.')
  const hash = await crypto.subtle.digest('SHA-256', buffer)
  return { ext, fingerprint: Array.from(new Uint8Array(hash), n => n.toString(16).padStart(2, '0')).join('') }
}

function sendFile(file, entry, accessToken, progress, signal) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    const path = entry.file_path.split('/').map(encodeURIComponent).join('/')
    xhr.open('POST', new URL('/storage/v1/object/' + bucketName + '/' + path, supabaseUrl))
    xhr.setRequestHeader('apikey', supabasePublishableKey)
    xhr.setRequestHeader('Authorization', 'Bearer ' + accessToken)
    xhr.setRequestHeader('Content-Type', entry.file_type)
    xhr.setRequestHeader('Cache-Control', 'no-store')
    xhr.setRequestHeader('x-upsert', 'false')
    xhr.timeout = 180000
    const abort = () => xhr.abort()
    const fail = () => reject(new Error('Não foi possível concluir o envio ao armazenamento.'))
    if (signal?.aborted) return reject(new DOMException('Envio cancelado.', 'AbortError'))
    signal?.addEventListener('abort', abort, { once: true })
    xhr.addEventListener('loadend', () => signal?.removeEventListener('abort', abort))
    xhr.upload.addEventListener('progress', event => { if (event.lengthComputable) progress(Math.round(event.loaded / event.total * 90)) })
    xhr.addEventListener('load', () => xhr.status >= 200 && xhr.status < 300 ? resolve() : fail())
    xhr.addEventListener('error', fail)
    xhr.addEventListener('timeout', fail)
    xhr.addEventListener('abort', () => reject(new DOMException('Envio cancelado.', 'AbortError')))
    xhr.send(file)
  })
}

function unwrap(result) {
  return Array.isArray(result) ? result[0] : result
}

export async function uploadUserFile(client, file, category, limits, progress = () => {}, signal) {
  const { ext, fingerprint } = await inspectFile(file, limits)
  const entry = unwrap(checked(await client.rpc('vyron_reserve_file', {
    original: file.name, ext, bytes: file.size, fingerprint, file_category: category,
  })))
  if (entry.state === 'ready') return { file: entry, duplicate: true }
  if (entry.state !== 'pending') throw new Error('Conclua a exclusão anterior antes de reenviar este arquivo.')
  const session = checked(await client.auth.getSession()).session
  if (!session) throw new Error('Entre novamente para enviar arquivos.')
  const finish = async () => unwrap(checked(await client.rpc('vyron_finish_file', { entry_id: entry.id })))
  try {
    await sendFile(file, entry, session.access_token, progress, signal)
  } catch (error) {
    if (signal?.aborted) throw error
    try {
      return { file: await finish(), duplicate: false }
    } catch {
      throw error
    }
  }
  const saved = await finish()
  progress(100)
  return { file: saved, duplicate: false }
}

export async function deleteUserFile(client, id) {
  const entryId = { entry_id: id }
  const path = checked(await client.rpc('vyron_begin_file_delete', entryId))
  if (!path) return
  checked(await client.storage.from(bucketName).remove([path]))
  checked(await client.rpc('vyron_finish_file_delete', entryId))
}

export async function signedFile(client, file, download = false) {
  if (file.state !== 'ready') throw new Error('O envio deste arquivo precisa ser concluído.')
  const name = file.file_name
  const downloadName = name.includes('.') ? name : name + '.' + file.extension
  const result = checked(await client.storage.from(bucketName).createSignedUrl(file.file_path, 60, download ? { download: downloadName } : {}))
  return result.signedUrl
}

export function clickDownload(url) {
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.rel = 'noopener noreferrer'
  document.body.append(anchor)
  anchor.click()
  anchor.remove()
}

export async function removeLocalTaskLinks(id) {
  const client = await getSupabaseClient()
  if (client) checked(await client.from('file_attachments').delete().eq('kind', 'task').eq('target_id', id))
}
