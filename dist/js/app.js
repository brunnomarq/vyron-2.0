import { authConfigured, getDatabaseName } from './auth-client.js?v=9'
import { deleteTask, listTasks, listPreferences, savePreference, saveTask, syncLocalTasks, updateTask } from './sync-data.js?v=14'
import { dateKey, fromKey, moveAgenda } from './dates.js'
import { mountProtectedFinance, mountPinSettings } from './finance-pin.js?v=14'
import { mountLibrary, openAttachments } from './library.js?v=14'
import { mountEntries } from './entries.js?v=14'
import { mountPushSettings } from './push.js?v=10'
import { mountThemeSettings, readLegacyTheme, useAccountTheme } from './theme.js?v=12'
import { icon } from './icons.js'
import { agenda, dashboard, priorities, taskResults, tasksView } from './views.js?v=14'
import { backupWorkspace, readItems } from './evolution-data.js?v=14'
import { mountEvolution } from './evolution.js?v=14'
import { boardColumns, kanban, taskPlacement } from './kanban.js?v=14'
import { useGlobalSearch } from './global-search.js?v=14'

const routes = { dashboard: 'Dashboard', tarefas: 'Tarefas', agenda: 'Agenda', financeiro: 'Financeiro', arquivos: 'Biblioteca de arquivos', notas: 'Notas', estudos: 'Estudos', diario: 'Diário', configuracoes: 'Configurações' }
const extraRoutes = { planejamento:'Planejamento', rapidas:'Notas rápidas', evolucao:'Evolução', conhecimento:'Estudos e conhecimento', sistema:'Central do VYRON', colunas:'Colunas do Kanban' }
Object.assign(routes, extraRoutes)
const entryKinds = { notas: 'notes', estudos: 'study', diario: 'journal' }
const taskRoutes = new Set(['dashboard', 'tarefas', 'agenda'])
const view = document.querySelector('#view')
const taskDialog = document.querySelector('#task-dialog')
const deleteDialog = document.querySelector('#delete-dialog')
const profileDialog = document.querySelector('#profile-dialog')
const taskForm = document.querySelector('#task-form')
const profileForm = document.querySelector('#profile-form')
const changes = typeof BroadcastChannel === 'function' ? new BroadcastChannel(`${getDatabaseName()}-updates`) : null

let route = 'dashboard'
let subsection
let personalItems = []
let itemRequest
let boardMode = false
let backupDate
let draggedTask
let dashboardLayout = '1111'
let tasks = []
let name = ''
let ready = false
let taskStorageFailed = false
let editingId = null
let draftId
let refreshVersion = 0
let deletingId = null
let status = 'all'
let search = ''
let period = 'week'
let selected = dateKey()
let cursor = fromKey(selected)
let toastTimeout

const evolutionContext = {
  tasks: () => tasks,
  items: () => personalItems,
  changed: () => { changes?.postMessage('items'); refreshPersonal().catch(()=>{}) },
  refresh: () => refreshPersonal(),
}
const openGlobalSearch = useGlobalSearch(document.querySelector('#search-dialog'),evolutionContext)
document.querySelector('#global-search').addEventListener('click',openGlobalSearch)

async function refreshPersonal() {
  if (!authConfigured) return
  itemRequest ??= readItems().then(items => {
    if (JSON.stringify(items) === JSON.stringify(personalItems)) return
    personalItems = items
    if (ready && taskRoutes.has(route) && !draggedTask) render()
  }).finally(() => { itemRequest = undefined })
  return itemRequest
}

function mountDashboardLayout() {
  const panel = document.createElement('section')
  panel.className = 'module-panel evo-card'
  panel.innerHTML = `<h2>Widgets do Dashboard</h2><form class="module-form">
    ${['Metas em andamento','Próximos compromissos','Rotinas','Patrimônio'].map((label,index)=>
      `<label class="evo-checkbox"><input type="checkbox" value="${index}" ${dashboardLayout[index]==='1'?'checked':''}> ${label}</label>`).join('')}
    <button class="secondary">Salvar painel</button><p role="status"></p></form>`
  view.append(panel)
  panel.querySelector('form').addEventListener('submit',async event=>{
    event.preventDefault()
    const button=panel.querySelector('button')
    const status=panel.querySelector('[role=status]')
    button.disabled=true
    try {
      const layout=Array.from(panel.querySelectorAll('input'),input=>input.checked?'1':'0').join('')
      await savePreference('dashboard',layout)
      dashboardLayout=layout
      changes?.postMessage('refresh')
      status.textContent='Painel salvo.'
    } catch {status.textContent='Não foi possível salvar. Confira a conexão.'}
    finally {button.disabled=false}
  })
}

for (const slot of document.querySelectorAll('[data-icon]')) {
  slot.innerHTML = icon(slot.dataset.icon)
}
for (const button of document.querySelectorAll('[data-close]')) {
  button.addEventListener('click', () => button.closest('dialog').close())
}

function notify(message, error = false) {
  const toast = document.querySelector('#toast')
  toast.textContent = message
  toast.classList.toggle('error', error)
  toast.classList.add('visible')
  clearTimeout(toastTimeout)
  toastTimeout = setTimeout(() => toast.classList.remove('visible'), 4200)
}

function updateResults() {
  const results = document.querySelector('#results')
  if (results) results.innerHTML = taskResults(tasks, status, search, dateKey())
}

function render() {
  if (Object.hasOwn(extraRoutes,route)) {
    if (!view.querySelector('[data-evolution="'+route+'"]')) mountEvolution(view,route,evolutionContext,subsection)
  } else if (route === 'configuracoes') {
    if (!view.querySelector('.theme-settings')) {
      mountThemeSettings(view, authConfigured ? saveTheme : undefined)
      mountPushSettings(view)
      if (authConfigured) {
        mountDashboardLayout()
        mountPinSettings(view)
      }
    }
  } else if (route === 'financeiro') {
    if (!view.querySelector('.finance-shell')) mountProtectedFinance(view)
  } else if (route === 'arquivos') {
    if (!view.querySelector('.library')) mountLibrary(view)
  } else if (Object.hasOwn(entryKinds, route)) {
    if (!view.querySelector('[data-entries="' + entryKinds[route] + '"]')) mountEntries(view, entryKinds[route], route)
  } else if (!ready) {
    if (taskStorageFailed) view.innerHTML = '<section class="panel empty" role="alert"><strong>Não foi possível abrir seus dados</strong><p>Confira a conexão e tente atualizar.</p></section>'
    return
  }
  const now = new Date()
  if (route === 'dashboard') view.innerHTML = dashboard(tasks, name, now, personalItems, dashboardLayout)
  if (route === 'tarefas') {
    const toolbar = `<div class="evo-tabs evo-task-switch" role="group" aria-label="Visualização das tarefas">
      <button type="button" class="secondary" data-task-mode="list" aria-pressed="${!boardMode}">Lista</button>
      <button type="button" class="secondary" data-task-mode="board" aria-pressed="${boardMode}">Kanban</button></div>`
    view.innerHTML = toolbar + (boardMode ? kanban(tasks,personalItems) : tasksView(status, search))
    if (!boardMode) updateResults()
  }
  if (route === 'agenda') view.innerHTML = agenda(tasks, cursor, period, selected, now, personalItems)
}

function navigate() {
  const [requested, parameterString] = location.hash.slice(1).split('?')
  const params = new URLSearchParams(parameterString)
  const due = params.get('data')
  subsection = { mode:params.get('aba'), date:/^\d{4}-\d{2}-\d{2}$/.test(due??'')?due:undefined, create:params.has('novo') }
  if (Object.hasOwn(extraRoutes,requested)) view.replaceChildren()
  route = Object.hasOwn(routes, requested) ? requested : 'dashboard'
  document.querySelector('#current-route').textContent = routes[route]
  document.title = `${routes[route]} · VYRON`
  for (const link of document.querySelectorAll('[data-route]')) {
    if (link.dataset.route === route) link.setAttribute('aria-current', 'page')
    else link.removeAttribute('aria-current')
  }
  render()
  if (taskRoutes.has(route)) refreshPersonal().catch(()=>{})
  document.querySelector('#new-task').hidden = !taskRoutes.has(route)
  document.querySelector('#local-data').hidden = authConfigured || !taskRoutes.has(route)
  document.querySelector('#task-sync').hidden = !authConfigured || !taskRoutes.has(route)
  window.scrollTo(0, 0)
}

function findTask(id) {
  return tasks.find(task => task.id === id)
}

function setFormError(form, message = '') {
  const info = form.querySelector('.form-error')
  info.textContent = message
  info.hidden = !message
}

function editTask(task, due = '') {
  if (!ready) return
  editingId = task?.id ?? null
  draftId = editingId ?? crypto.randomUUID()
  taskForm.reset()
  setFormError(taskForm)
  document.querySelector('#task-heading').textContent = task ? 'Editar tarefa' : 'Nova tarefa'
  document.querySelector('#ask-delete').hidden = !task
  document.querySelector('#task-attachments').hidden = !task
  for (const field of ['title', 'description', 'category', 'due', 'priority']) {
    if (task) taskForm.elements[field].value = task[field]
  }
  if (!task) taskForm.elements.due.value = due
  taskDialog.showModal()
}

const syncStatus = document.querySelector('#task-sync-label')
const syncResult = document.querySelector('#task-sync-result')
let syncRun
let legacyResult

function setSyncStatus(label) {
  if (syncStatus.textContent !== label) syncStatus.textContent = label
}

async function refresh() {
  const version = ++refreshVersion
  const [records, preferences] = await Promise.all([listTasks(), listPreferences()])
  if (version !== refreshVersion) return
  const previous = document.activeElement
  const data = previous?.dataset
  const savedName = preferences.name ?? ''
  const layout = preferences.dashboard ?? '1111'
  const changed = !ready || savedName !== name || layout !== dashboardLayout || JSON.stringify(records) !== JSON.stringify(tasks)
  dashboardLayout = layout
  ready = true
  taskStorageFailed = false
  tasks = records
  name = savedName
  document.querySelector('#profile-name').textContent = name || 'Meu espaço'
  document.querySelector('#initial').textContent = Array.from(name)[0]?.toLocaleUpperCase('pt-BR') || 'V'
  if (authConfigured) {
    useAccountTheme(preferences.theme)
  }
  if (!changed) return
  render()
  if (previous?.id === 'task-search') {
    const input = document.querySelector('#task-search')
    input?.focus({ preventScroll: true })
  } else if (data?.complete) {
    view.querySelector(`[data-complete="${CSS.escape(data.complete)}"]`)?.focus({ preventScroll: true })
  }
}

async function runSync({ manual = false, legacy = false } = {}) {
  if (manual) {
    setSyncStatus('Sincronizando…')
    syncResult.textContent = 'Verificando as tarefas neste aparelho.'
  }
  let recovery
  let recoveryFailed = false
  if (authConfigured) {
    try {
      if (legacy) legacyResult = await syncLocalTasks({ legacy: true })
      recovery = await syncLocalTasks({ retry: manual && !legacy })
    } catch {
      recoveryFailed = true
    }
  }
  try {
    await refresh()
    if (taskRoutes.has(route)) refreshPersonal().catch(()=>{})
    if (!authConfigured) return
    const today=dateKey()
    if (backupDate!==today) {
      backupDate=today
      backupWorkspace().catch(()=>{backupDate=undefined})
    }
    if (recoveryFailed) {
      setSyncStatus('Importação pendente')
      syncResult.textContent = 'As tarefas da conta carregaram, mas as tarefas antigas deste aparelho ainda não foram importadas. Toque em Sincronizar agora para tentar novamente.'
      return
    }
    const result = legacyResult ?? recovery
    const count = tasks.length === 1 ? '1 tarefa na conta' : tasks.length + ' tarefas na conta'
    setSyncStatus(count)
    const imported = result?.imported === 1 ? '1 tarefa importada' : (result?.imported ?? 0) + ' tarefas importadas'
    if (result?.found) {
      syncResult.textContent = imported + ' nesta leitura. Tarefas já salvas na conta foram preservadas.'
    } else {
      syncResult.textContent = legacyResult
        ? 'Nenhuma tarefa do modo sem login foi encontrada neste navegador.'
        : 'Nenhuma tarefa antiga da conta foi encontrada neste navegador.'
    }
  } catch {
    if (authConfigured) {
      setSyncStatus('Sincronização pendente')
      syncResult.textContent = 'Confira a conexão e toque em Sincronizar agora.'
    }
    if (!ready) {
      taskStorageFailed = true
      render()
    }
  }
}

function sync(options) {
  syncRun ??= runSync(options).finally(() => { syncRun = undefined })
  return syncRun
}

for (const [id, legacy] of [['task-sync-now', false], ['task-sync-legacy', true]]) {
  document.querySelector('#' + id).addEventListener('click', async event => {
    const button = event.currentTarget
    const panel = button.closest('details')
    panel.querySelectorAll('button').forEach(control => { control.disabled = true })
    try {
      await syncRun
      if (!legacy) legacyResult = undefined
      await sync({ manual: true, legacy })
    } finally {
      panel.querySelectorAll('button').forEach(control => { control.disabled = false })
    }
  })
}

async function saveTheme(value) {
  await savePreference('theme', value)
  useAccountTheme(value)
  changes?.postMessage('refresh')
}

function changeAgenda(date) {
  cursor = date
  selected = dateKey(date)
}

async function moveTask(id,column) {
  const task = findTask(id)
  if (!task || !boardColumns(personalItems).some(item=>item.id===column)) return
  try {
    await updateTask(id,taskPlacement(task,column))
    changes?.postMessage('tasks')
    await refresh()
  } catch { notify('Não foi possível mover a tarefa.',true); render() }
}
view.addEventListener('change',event=>{
  if (event.target.dataset.kanbanSelect) moveTask(event.target.dataset.kanbanSelect,event.target.value)
})
view.addEventListener('dragstart',event=>{
  const card=event.target.closest('[data-kanban-task]')
  if (!card) return
  draggedTask=card.dataset.kanbanTask
  event.dataTransfer.setData('text/plain',draggedTask)
  event.dataTransfer.effectAllowed='move'
})
view.addEventListener('dragend',()=>{ draggedTask=undefined })
view.addEventListener('dragover',event=>{
  if (draggedTask && event.target.closest('[data-kanban-column]')) event.preventDefault()
})
view.addEventListener('drop',event=>{
  const column=event.target.closest('[data-kanban-column]')
  if (!column || !draggedTask) return
  event.preventDefault()
  const task=draggedTask
  draggedTask=undefined
  moveTask(task,column.dataset.kanbanColumn)
})
window.addEventListener('keydown',event=>{
  if ((!event.ctrlKey && !event.metaKey) || event.altKey || event.repeat) return
  const key=event.key.toLowerCase()
  if (key==='k') { event.preventDefault(); if(!document.querySelector('dialog[open]')) openGlobalSearch(); return }
  if (!event.shiftKey || document.querySelector('dialog[open]')) return
  const target=({a:'agenda',n:'rapidas?novo=1',s:'configuracoes',d:'dashboard'})[key]
  if (key==='t') { event.preventDefault(); editTask(null,route==='agenda'?selected:'') }
  else if (target) { event.preventDefault(); location.hash=target }
})

document.querySelector('#new-task').addEventListener('click', () => editTask(null, route === 'agenda' ? selected : ''))
document.querySelector('#profile').addEventListener('click', () => {
  if (!ready) return
  profileForm.elements.name.value = name
  setFormError(profileForm)
  profileDialog.showModal()
})

view.addEventListener('input', event => {
  if (event.target.id !== 'task-search') return
  search = event.target.value
  updateResults()
})

view.addEventListener('click', async event => {
  const button = event.target.closest('button')
  if (!button || !ready) return
  const data = button.dataset
  if (data.taskMode) { boardMode = data.taskMode==='board'; render(); return }

  if (Object.hasOwn(data, 'create')) editTask(null, data.create)
  if (data.edit) {
    const task = findTask(data.edit)
    if (task) editTask(task)
  }
  if (data.status) {
    status = data.status
    for (const filter of view.querySelectorAll('[data-status]')) {
      filter.setAttribute('aria-pressed', String(filter.dataset.status === status))
    }
    updateResults()
  }
  if (data.period || data.date || data.move || Object.hasOwn(data, 'today')) {
    if (data.period) {
      period = data.period
      cursor = fromKey(selected)
    }
    if (data.date) selected = data.date
    if (data.move) changeAgenda(moveAgenda(cursor, period, Number(data.move)))
    if (Object.hasOwn(data, 'today')) changeAgenda(fromKey(dateKey()))
    const control = ['period', 'date', 'move', 'today'].find(key => Object.hasOwn(data, key))
    render()
    view.querySelector(`[data-${control}="${CSS.escape(data[control])}"]`)?.focus({ preventScroll: true })
  }
  if (data.complete) {
    button.disabled = true
    try {
      const task = findTask(data.complete)
      if (!task) return
      const { completedAt } = await updateTask(task.id, {
        completedAt: task.completedAt ? null : Date.now(), kanbanColumn:null,
      })
      changes?.postMessage('tasks')
      await refresh()
      notify(completedAt ? 'Tarefa concluída.' : 'Tarefa reaberta.')
    } catch {
      notify('Não foi possível atualizar a tarefa. Tente novamente.', true)
    } finally {
      button.disabled = false
    }
  }
})

async function submit(form, dialog, operation, message) {
  setFormError(form)
  const buttons = [...form.querySelectorAll('button')]
  for (const button of buttons) button.disabled = true
  try {
    await operation()
  } catch {
    setFormError(form, 'Não foi possível salvar a alteração. Tente novamente.')
    return
  } finally {
    for (const button of buttons) button.disabled = false
  }
  dialog.close()
  changes?.postMessage('refresh')
  try {
    await refresh()
    notify(message)
  } catch {
    notify('Alteração salva. Recarregue a página para atualizar a lista.', true)
  }
}

taskForm.addEventListener('submit', event => {
  event.preventDefault()
  const input = new FormData(taskForm)
  const title = input.get('title').trim()
  if (!title) {
    setFormError(taskForm, 'Informe um título para a tarefa.')
    taskForm.elements.title.focus()
    return
  }
  const existing = editingId ? findTask(editingId) : null
  if (editingId && !existing) {
    setFormError(taskForm, 'Esta tarefa foi excluída em outro dispositivo.')
    return
  }
  const priority = input.get('priority')
  const fields = {
    title,
    description: input.get('description').trim(),
    category: input.get('category').trim(),
    due: input.get('due'),
    priority: Object.hasOwn(priorities, priority) ? priority : 'normal',
  }
  const operation = existing
    ? () => updateTask(existing.id, fields)
    : () => saveTask({ ...fields, id: draftId, createdAt: Date.now(), completedAt: null })
  submit(taskForm, taskDialog, operation, existing ? 'Tarefa atualizada.' : 'Tarefa criada.')
})

document.querySelector('#task-attachments').addEventListener('click', () => {
  if (editingId) {
    taskDialog.close()
    openAttachments('task', editingId)
  }
})

document.querySelector('#ask-delete').addEventListener('click', () => {
  const task = findTask(editingId)
  if (!task) return
  deletingId = task.id
  document.querySelector('#delete-label').textContent = `“${task.title}” será removida da lista e da agenda.`
  setFormError(document.querySelector('#delete-form'))
  deleteDialog.showModal()
})

document.querySelector('#delete-form').addEventListener('submit', event => {
  event.preventDefault()
  submit(event.currentTarget, deleteDialog, async () => {
    const id = deletingId
    await deleteTask(id)
    taskDialog.close()
  }, 'Tarefa excluída.')
})

profileForm.addEventListener('submit', event => {
  event.preventDefault()
  const value = new FormData(profileForm).get('name').trim()
  submit(profileForm, profileDialog, () => savePreference('name', value), 'Perfil atualizado.')
})

changes?.addEventListener('message', () => sync())
const menuToggle = document.querySelector('#menu-toggle')
const navigation = document.querySelector('#primary-navigation')
const mobileNavigation = window.matchMedia('(max-width: 800px)')

function setMenuOpen(open) {
  menuToggle.setAttribute('aria-expanded', String(open))
  menuToggle.setAttribute('aria-label', open ? 'Fechar menu' : 'Abrir menu')
}

function closeMenu() {
  if (menuToggle.getAttribute('aria-expanded') !== 'true') return
  if (mobileNavigation.matches && navigation.contains(document.activeElement)) menuToggle.focus()
  setMenuOpen(false)
}

menuToggle.addEventListener('click', () => {
  setMenuOpen(menuToggle.getAttribute('aria-expanded') !== 'true')
})
navigation.addEventListener('click', event => {
  if (event.target.closest('[data-route]')) closeMenu()
})
document.querySelector('.sidebar').addEventListener('keydown', event => {
  if (event.key === 'Escape' && mobileNavigation.matches) closeMenu()
})
mobileNavigation.addEventListener('change', closeMenu)
window.addEventListener('hashchange', () => {
  closeMenu()
  navigate()
})
navigate()

if (authConfigured) {
  setSyncStatus('Sincronizando…')
  const legacyTheme = readLegacyTheme()
  if (legacyTheme) await savePreference('theme', legacyTheme, { legacy: true }).catch(() => {})
  window.addEventListener('online', () => sync())
  window.addEventListener('focus', () => sync())
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) sync()
  })
  window.setInterval(() => {
    if (!document.hidden) sync()
  }, 15_000)
}
await sync()
view.setAttribute('aria-busy', 'false')

let lastDay = dateKey()
window.setInterval(() => {
  const today = dateKey()
  if (today === lastDay) return
  if (selected === lastDay) changeAgenda(fromKey(today))
  lastDay = today
  if (route === 'tarefas') updateResults()
  else render()
}, 60_000)
