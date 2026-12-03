import { getDatabaseName } from './auth-client.js?v=9'
import { deleteTask, listTasks, readName, saveName, saveTask, updateTask } from './db.js?v=9'
import { dateKey, fromKey, moveAgenda } from './dates.js'
import { mountFinance } from './finance.js?v=9'
import { mountLibrary, openAttachments } from './library.js?v=9'
import { mountEntries } from './entries.js?v=9'
import { removeLocalTaskLinks } from './library-data.js?v=9'
import { mountPushSettings } from './push.js?v=10'
import { mountThemeSettings } from './theme.js?v=9'
import { icon } from './icons.js'
import { agenda, dashboard, priorities, taskResults, tasksView } from './views.js'

const routes = { dashboard: 'Dashboard', tarefas: 'Tarefas', agenda: 'Agenda', financeiro: 'Financeiro', arquivos: 'Biblioteca de arquivos', notas: 'Notas', estudos: 'Estudos', diario: 'Diário', configuracoes: 'Configurações' }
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
let tasks = []
let name = ''
let ready = false
let taskStorageFailed = false
let editingId = null
let deletingId = null
let status = 'all'
let search = ''
let period = 'week'
let selected = dateKey()
let cursor = fromKey(selected)
let toastTimeout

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
  if (route === 'configuracoes') {
    if (!view.querySelector('.theme-settings')) {
      mountThemeSettings(view)
      mountPushSettings(view)
    }
  } else if (route === 'financeiro') {
    if (!view.querySelector('.finance')) mountFinance(view)
  } else if (route === 'arquivos') {
    if (!view.querySelector('.library')) mountLibrary(view)
  } else if (Object.hasOwn(entryKinds, route)) {
    if (!view.querySelector('[data-entries="' + entryKinds[route] + '"]')) mountEntries(view, entryKinds[route], route)
  } else if (!ready) {
    if (taskStorageFailed) view.innerHTML = '<section class="panel empty" role="alert"><strong>Não foi possível abrir seus dados</strong><p>Permita o armazenamento neste navegador e recarregue a página.</p></section>'
    return
  }
  const now = new Date()
  if (route === 'dashboard') view.innerHTML = dashboard(tasks, name, now)
  if (route === 'tarefas') {
    view.innerHTML = tasksView(status, search)
    updateResults()
  }
  if (route === 'agenda') view.innerHTML = agenda(tasks, cursor, period, selected, now)
  document.querySelector('#profile-name').textContent = name || 'Meu espaço'
  document.querySelector('#initial').textContent = Array.from(name)[0]?.toLocaleUpperCase('pt-BR') || 'V'
}

function navigate() {
  const requested = location.hash.slice(1)
  route = Object.hasOwn(routes, requested) ? requested : 'dashboard'
  document.querySelector('#current-route').textContent = routes[route]
  document.title = `${routes[route]} · VYRON`
  for (const link of document.querySelectorAll('[data-route]')) {
    if (link.dataset.route === route) link.setAttribute('aria-current', 'page')
    else link.removeAttribute('aria-current')
  }
  render()
  document.querySelector('#new-task').hidden = !taskRoutes.has(route)
  document.querySelector('#local-data').hidden = !taskRoutes.has(route)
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

async function refresh() {
  const previous = document.activeElement
  const data = previous?.dataset
  const [records, savedName] = await Promise.all([listTasks(), readName()])
  tasks = records
  name = savedName ?? ''
  render()
  if (previous?.id === 'task-search') {
    const input = document.querySelector('#task-search')
    input?.focus({ preventScroll: true })
  } else if (data?.complete) {
    view.querySelector(`[data-complete="${CSS.escape(data.complete)}"]`)?.focus({ preventScroll: true })
  }
}

function changeAgenda(date) {
  cursor = date
  selected = dateKey(date)
}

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
      const { completedAt } = await updateTask(data.complete, task => ({
        ...task, completedAt: task.completedAt ? null : Date.now(),
      }))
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
    setFormError(taskForm, 'Esta tarefa foi excluída em outra aba.')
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
    ? () => updateTask(existing.id, record => ({ ...record, ...fields }))
    : () => saveTask({ ...fields, id: crypto.randomUUID(), createdAt: Date.now(), completedAt: null })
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
    removeLocalTaskLinks(id).catch(() => setTimeout(() => notify('Tarefa excluída. A desvinculação dos arquivos ficou pendente.', true), 0))
  }, 'Tarefa excluída.')
})

profileForm.addEventListener('submit', event => {
  event.preventDefault()
  const value = new FormData(profileForm).get('name').trim()
  submit(profileForm, profileDialog, () => saveName(value), 'Perfil atualizado.')
})

changes?.addEventListener('message', () => {
  if (ready) refresh().catch(() => notify('Não foi possível atualizar os dados desta aba.', true))
})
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

try {
  ready = true
  await refresh()
} catch {
  ready = false
  taskStorageFailed = true
  render()
  for (const id of ['#new-task', '#profile']) document.querySelector(id).disabled = true
} finally {
  view.setAttribute('aria-busy', 'false')
}

let lastDay = dateKey()
window.setInterval(() => {
  const today = dateKey()
  if (today === lastDay) return
  if (selected === lastDay) changeAgenda(fromKey(today))
  lastDay = today
  if (route === 'tarefas') updateResults()
  else render()
}, 60_000)
