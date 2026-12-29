import { authConfigured, getDatabaseName, getSupabaseClient } from './auth-client.js?v=9'
import { deleteTask, listTasks, listPreferences, savePreference, saveTask, syncLocalTasks, updateTask } from './sync-data.js?v=14'
import { dateKey, fromKey, moveAgenda } from './dates.js'
import { mountFinance } from './finance.js?v=19'
import { mountFinancePlans } from './finance-plans.js?v=18'
import { mountReceivables } from './receivables.js?v=19'
import { mountCards } from './cards.js?v=18'
import { mountLibrary, openAttachments } from './library.js?v=17'
import { mountEntries } from './entries.js?v=17'
import { mountPushSettings } from './push.js?v=10'
import { mountThemeSettings, readLegacyTheme, useAccountTheme } from './theme.js?v=12'
import { icon } from './icons.js'
import { agenda, dashboard, priorities, taskResults, tasksView } from './views.js?v=17'
import { backupWorkspace, readItems } from './evolution-data.js?v=14'
import { mountEvolution } from './evolution.js?v=17'
import { boardColumns, kanban, taskPlacement } from './kanban.js?v=17'
import { useGlobalSearch } from './global-search.js?v=17'

const routes = { dashboard: 'Dashboard', tarefas: 'Tarefas', agenda: 'Agenda', financeiro: 'Finanças', arquivos: 'Biblioteca de arquivos', caderno: 'Caderno', configuracoes: 'Configurações' }
const entryKinds = { notas: 'notes', estudos: 'study', diario: 'journal' }
const legacyRoutes = {
  notas: ['caderno','notas'], estudos: ['caderno','estudos'], diario: ['caderno','diario'],
  planejamento: ['tarefas','planejamento'], colunas: ['tarefas','colunas'],
  rapidas: ['caderno','notas','rapidas'], conhecimento: ['caderno','estudos','conhecimento'],
  evolucao: ['dashboard','evolucao'], sistema: ['dashboard','central'],
}
const taskRoutes = new Set(['dashboard', 'tarefas', 'agenda'])
const view = document.querySelector('#view')
const taskDialog = document.querySelector('#task-dialog')
const deleteDialog = document.querySelector('#delete-dialog')
const profileDialog = document.querySelector('#profile-dialog')
const taskForm = document.querySelector('#task-form')
const profileForm = document.querySelector('#profile-form')
const changes = typeof BroadcastChannel === 'function' ? new BroadcastChannel(`${getDatabaseName()}-updates`) : null

let route = 'dashboard'
let subsection = {}
let openModuleKey
const taskFilters = { priority: '', from: '', to: '' }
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
  const panel = document.createElement('details')
  panel.className = 'module-panel dashboard-layout'
  panel.innerHTML = `<summary>Personalizar widgets</summary><form class="module-form">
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
      view.querySelectorAll('.evo-dashboard > .widget').forEach((widget,index) => { widget.hidden = layout[index] !== '1' })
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
  if (results) results.innerHTML = taskResults(filteredTasks(), status, search, dateKey())
}

function renderTaskFilters() {
  const filters = document.createElement('div')
  filters.className = 'module-filters task-filters'
  filters.innerHTML = `<label>Prioridade <select data-task-filter="priority"><option value="">Todas</option>
    ${Object.entries(priorities).map(([value,label])=>'<option value="'+value+'">'+label+'</option>').join('')}</select></label>
    <label>Prazo a partir de <input type="date" data-task-filter="from"></label>
    <label>Prazo até <input type="date" data-task-filter="to"></label>`
  filters.querySelectorAll('select,input').forEach(control=>{control.value=taskFilters[control.dataset.taskFilter]})
  filters.addEventListener('change',event=>{
    taskFilters[event.target.dataset.taskFilter]=event.target.value
    const board=view.querySelector('[data-task-board]')
    if (board) board.innerHTML=kanban(filteredTasks(),personalItems)
    else updateResults()
  })
  return filters
}

function filteredTasks() {
  const { priority, from, to } = taskFilters
  return tasks.filter(task => (!priority || task.priority === priority) &&
    (!from || task.due >= from) && (!to || task.due && task.due <= to))
}

function moduleLinks(links, current) {
  return '<nav class="module-links" aria-label="Seções do módulo">' + links.map(([key,label,href]) =>
    '<a class="secondary" href="' + href + '"' + (current===key?' aria-current="page"':'') + '>' + label + '</a>').join('') + '</nav>'
}

function nestedModule(key, links, active, mount) {
  if (openModuleKey===key) return
  openModuleKey=key
  const heading=route==='caderno'?'<div class="page-heading"><h1>Caderno<span>.</span></h1></div>':''
  view.innerHTML=heading+moduleLinks(links,active)+'<div data-module-content></div>'
  mount(view.querySelector('[data-module-content]'))
}

const notebookLinks = [['notas','Notas','#caderno?aba=notas'],['estudos','Estudos','#caderno?aba=estudos'],['diario','Diário','#caderno?aba=diario']]
const dashboardLinks = [['painel','Visão geral','#dashboard'],['evolucao','Evolução','#dashboard?aba=evolucao'],['central','Central','#dashboard?aba=central']]
const tasksLinks = [['tarefas','Voltar às tarefas','#tarefas'],['planejamento','Planejamento semanal','#tarefas?aba=planejamento'],['colunas','Colunas do Kanban','#tarefas?aba=colunas']]

function render() {
  if (route==='caderno') {
    const tab=Object.hasOwn(entryKinds,subsection.tab)?subsection.tab:'notas'
    const mode=tab==='notas' && subsection.subview==='rapidas' || tab==='estudos' && subsection.subview==='conhecimento' ? subsection.subview : ''
    nestedModule('caderno:'+tab+':'+mode,notebookLinks,tab,host=>{
      if (!mode) return mountEntries(host,entryKinds[tab],'caderno?aba='+tab)
      host.insertAdjacentHTML('beforebegin','<p class="module-back"><a class="secondary" href="#caderno?aba='+tab+'">Voltar aos registros</a></p>')
      mountEvolution(host,mode,evolutionContext,subsection)
    })
    return
  }
  if (route==='tarefas' && ['planejamento','colunas'].includes(subsection.tab)) {
    nestedModule('tarefas:'+subsection.tab,tasksLinks,subsection.tab,host=>mountEvolution(host,subsection.tab,evolutionContext,subsection))
    return
  }
  if (route==='dashboard' && ['evolucao','central'].includes(subsection.tab)) {
    nestedModule('dashboard:'+subsection.tab,dashboardLinks,subsection.tab,host=>mountEvolution(host,subsection.tab==='central'?'sistema':'evolucao',evolutionContext,subsection))
    return
  }
  if (route === 'configuracoes') {
    if (!view.querySelector('.theme-settings')) {
      mountThemeSettings(view, authConfigured ? saveTheme : undefined)
      mountPushSettings(view)
    }
  } else if (route === 'financeiro' && ['planejamento','cartoes','receber'].includes(subsection.tab)) {
    const tab=subsection.tab
    const mode=subsection.mode
    nestedModule('financeiro:'+tab,[['financas','Lançamentos e investimentos','#financeiro'],
      ['receber','Pendências a Receber','#financeiro?aba=receber'],
      ['cartoes','Cartões de crédito','#financeiro?aba=cartoes'],
      ['planejamento','Contas recorrentes e planejamento','#financeiro?aba=planejamento']], tab, async host=>{
      host.textContent='Carregando Finanças…'
      try {
        const client=await getSupabaseClient()
        if (!host.isConnected) return
        if (!client) host.textContent='Entre na conta para acessar Finanças.'
        else if (tab==='receber') mountReceivables(host,client)
        else if (tab==='cartoes') mountCards(host,client)
        else mountFinancePlans(host,client,mode)
      } catch { host.textContent='Não foi possível carregar Finanças.' }
    })
  } else if (route === 'financeiro') {
    if (!view.querySelector('.finance')) mountFinance(view)
  } else if (route === 'arquivos') {
    if (!view.querySelector('.library') || view.querySelector('.library').dataset.category !== (subsection.category ?? '')) mountLibrary(view,subsection.category)
  } else if (!ready) {
    if (taskStorageFailed) view.innerHTML = '<section class="panel empty" role="alert"><strong>Não foi possível abrir seus dados</strong><p>Confira a conexão e tente atualizar.</p></section>'
    return
  }
  const now = new Date()
  if (route === 'dashboard') {
    const layoutOpen = view.querySelector('.dashboard-layout')?.open
    view.innerHTML = moduleLinks(dashboardLinks,'painel') + dashboard(tasks, name, now, personalItems, dashboardLayout)
    if (authConfigured) {
      mountDashboardLayout()
      view.querySelector('.dashboard-layout').open = Boolean(layoutOpen)
    }
  }
  if (route === 'tarefas') {
    const toolbar = `<div class="evo-tabs evo-task-switch" role="group" aria-label="Visualização das tarefas">
      <button type="button" class="secondary" data-task-mode="list" aria-pressed="${!boardMode}">Lista</button>
      <button type="button" class="secondary" data-task-mode="board" aria-pressed="${boardMode}">Kanban</button></div>`
    view.innerHTML = toolbar + (boardMode ? '<div data-task-board>'+kanban(filteredTasks(),personalItems)+'</div>' : tasksView(status, search))
    view.querySelector('.evo-task-switch').insertAdjacentHTML('beforeend','<a class="secondary" href="#tarefas?aba=planejamento">Planejamento semanal</a>')
    view.querySelector('.evo-task-switch').insertAdjacentElement('afterend', renderTaskFilters())
    if (!boardMode) updateResults()
  }
  if (route === 'agenda') view.innerHTML = agenda(tasks, cursor, period, selected, now, personalItems)
}

function navigate() {
  let [requested, parameterString] = location.hash.slice(1).split('?')
  const params = new URLSearchParams(parameterString)
  const legacy = legacyRoutes[requested]
  if (Array.isArray(legacy)) {
    const [target,tab,subview] = legacy
    const section=params.get('aba')
    params.set('aba',tab)
    if (section) params.set('secao',section)
    if (subview) params.set('modo',subview)
    requested=target
    history.replaceState(history.state,'','#'+target+'?'+params)
  }
  const due = params.get('data')
  if (requested==='financeiro' && params.get('aba')==='planejamento' && params.get('secao')==='card') {
    params.set('aba','cartoes')
    params.delete('secao')
    history.replaceState(history.state,'','#financeiro?'+params)
  }
  subsection = { tab:params.get('aba'), subview:params.get('modo'), mode:params.get('secao'), category:params.get('categoria'),
    date:/^\d{4}-\d{2}-\d{2}$/.test(due??'')?due:undefined, create:params.has('novo') }
  openModuleKey=undefined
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

let syncRun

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

async function runSync() {
  if (authConfigured) await syncLocalTasks().catch(() => {})
  try {
    await refresh()
    if (taskRoutes.has(route)) refreshPersonal().catch(()=>{})
    if (!authConfigured) return
    const today=dateKey()
    if (backupDate!==today) {
      backupDate=today
      backupWorkspace().catch(()=>{backupDate=undefined})
    }
  } catch {
    if (!ready) {
      taskStorageFailed = true
      render()
    }
  }
}

function sync() {
  syncRun ??= runSync().finally(() => { syncRun = undefined })
  return syncRun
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
  const target=({a:'agenda',n:'caderno?aba=notas&modo=rapidas&novo=1',s:'configuracoes',d:'dashboard'})[key]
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
const navLabel = document.querySelector('.sidebar .nav-label')
const mobileNavigation = window.matchMedia('(max-width: 800px)')

function setMenuOpen(open) {
  menuToggle.setAttribute('aria-expanded', String(open))
  menuToggle.setAttribute('aria-label', open ? 'Fechar menu' : 'Abrir menu')
  navigation.hidden = !open
  navLabel.hidden = !open
}

function closeMenu() {
  if (menuToggle.getAttribute('aria-expanded') !== 'true') return
  if (navigation.contains(document.activeElement)) menuToggle.focus()
  setMenuOpen(false)
}

menuToggle.addEventListener('click', () => {
  setMenuOpen(menuToggle.getAttribute('aria-expanded') !== 'true')
})
navigation.addEventListener('click', event => {
  if (mobileNavigation.matches && event.target.closest('[data-route]')) closeMenu()
})
document.querySelector('.sidebar').addEventListener('keydown', event => {
  if (event.key === 'Escape') closeMenu()
})
mobileNavigation.addEventListener('change', () => {
  if (mobileNavigation.matches) closeMenu()
  else setMenuOpen(true)
})
window.addEventListener('hashchange', () => {
  if (mobileNavigation.matches) closeMenu()
  navigate()
})
setMenuOpen(!mobileNavigation.matches)
navigate()

if (authConfigured) {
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
