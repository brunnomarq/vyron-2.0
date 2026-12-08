import { getSupabaseClient, loginUrl } from './auth-client.js?v=9'
import { dateKey, fromKey, dayLabel } from './dates.js'
import { escape } from './finance-forms.js'
import { openAttachments } from './library.js?v=14'
import { checked, rows } from './library-data.js?v=9'
import { matches } from './evolution-model.js?v=14'

const labels = {
  notes: ['Notas', 'Nova nota'],
  study: ['Biblioteca de estudos', 'Novo registro de estudo'],
  journal: ['Diário pessoal', 'Novo registro no diário'],
}

export async function mountEntries(view, kind, route) {
  const [heading, create] = labels[kind]
  const root = document.createElement('div')
  root.className = 'workspace-module'
  root.dataset.entries = kind
  root.innerHTML = `<header class="module-heading"><h1>${heading}</h1><div class="module-actions">
    ${kind==='notes'?'<a class="secondary" href="#rapidas">Notas rápidas</a>':''}
    ${kind==='study'?'<a class="secondary" href="#conhecimento">Cursos, livros e trilhas</a>':''}
    <button class="primary" type="button" data-create-entry disabled>${create}</button></div></header>
    <label class="evo-search">Pesquisar <input type="search" data-entry-search placeholder="Título, conteúdo ou data"></label>
    <p class="module-status" role="status"></p><div data-entries><p>Carregando registros…</p></div>
    <dialog class="workspace-dialog"><div class="workspace-dialog-body"><header class="module-heading"><h2 data-editor-heading>${create}</h2>
    <button class="secondary" type="button" data-close-entry>Fechar</button></header>
    <form class="module-form"><label>Título <input name="title" maxlength="150" required></label>
    <label>Data <input name="entry_date" type="date" required></label><label>Conteúdo <textarea name="body" rows="7" maxlength="20000"></textarea></label>
    ${kind==='journal'?'<label>Reflexão <textarea name="reflection" rows="4" maxlength="8000"></textarea></label>':''}
    <p role="status"></p><button class="primary">Salvar</button></form></div></dialog>`
  view.replaceChildren(root)
  const list = root.querySelector('[data-entries]')
  const status = root.querySelector('.module-status')
  const dialog = root.querySelector('dialog')
  const form = dialog.querySelector('form')
  const createButton = root.querySelector('[data-create-entry]')
  const search = root.querySelector('[data-entry-search]')
  let records = [], client, editingId
  const error = 'Não foi possível concluir a operação. Confira a conexão e tente novamente.'

  async function refresh() {
    records = await rows(() => client.from('personal_entries').select().eq('kind', kind).order('entry_date', { ascending: false }).order('id'))
    render()
  }
  function render() {
    const filtered = records.filter(row => [row.title,row.body,row.reflection,row.entry_date].some(value=>matches(value,search.value)))
    list.innerHTML = filtered.length ? '<ul class="library-files">' + filtered.map(row =>
      `<li class="module-panel"><div><strong>${escape(row.title)}</strong><small>${escape(dayLabel(fromKey(row.entry_date)))}</small>
        <p class="entry-text">${escape(row.body)}</p>${row.reflection?'<p class="entry-text"><strong>Reflexão</strong><br>'+escape(row.reflection)+'</p>':''}</div><div class="module-actions">
        ${[['edit','Editar'],['attach','Anexos'],['delete','Excluir']].map(([action, label]) =>
          `<button class="secondary" type="button" data-entry-action="${action}" data-id="${escape(row.id)}">${label}</button>`).join('')}
        </div></li>`).join('') + '</ul>' : '<p class="module-panel library-empty">' + (search.value ? 'Nenhum resultado.' : 'Nenhum registro por enquanto.') + '</p>'
  }
  function edit(record) {
    editingId = record?.id
    dialog.querySelector('[data-editor-heading]').textContent = record ? 'Editar ' + record.title : create
    form.elements.title.value = record?.title ?? ''
    form.elements.body.value = record?.body ?? ''
    form.elements.entry_date.value = record?.entry_date ?? dateKey()
    if (form.elements.reflection) form.elements.reflection.value = record?.reflection ?? ''
    form.querySelector('[role=status]').textContent = ''
    dialog.showModal()
  }
  root.querySelector('[data-close-entry]').addEventListener('click', () => dialog.close())
  createButton.addEventListener('click', () => edit())
  search.addEventListener('input',render)
  form.addEventListener('submit', async event => {
    event.preventDefault()
    const submit = form.querySelector('button')
    const info = form.querySelector('[role=status]')
    submit.disabled = true
    try {
      const values = Object.fromEntries(new FormData(form))
      values.title = values.title.trim()
      if (!values.title) throw new Error('Informe um título.')
      const table = client.from('personal_entries')
      checked(await (editingId ? table.update(values).eq('id', editingId).eq('kind', kind) : table.insert({ ...values, kind }))
        .select('id').single())
      dialog.close()
      await refresh()
      status.textContent = 'Registro salvo.'
    } catch (failure) { (dialog.open ? info : status).textContent = failure instanceof Error ? failure.message : error }
    finally { submit.disabled = false }
  })
  list.addEventListener('click', async event => {
    const button = event.target.closest('[data-entry-action]')
    if (!button) return
    const row = records.find(item => item.id === button.dataset.id)
    if (!row) return
    if (button.dataset.entryAction === 'edit') edit(row)
    if (button.dataset.entryAction === 'attach') openAttachments(kind, row.id)
    if (button.dataset.entryAction === 'delete' && confirm('Excluir este registro? Os arquivos continuarão na biblioteca.')) {
      button.disabled = true
      try {
        checked(await client.from('personal_entries').delete().eq('id', row.id).select('id').single())
        await refresh()
        status.textContent = 'Registro excluído.'
      } catch { status.textContent = error; button.disabled = false }
    }
  })
  try {
    client = await getSupabaseClient()
    if (!client) {
      list.innerHTML = '<p>Entre para acessar esta área.</p><a class="primary">Ir para o login</a>'
      list.querySelector('a').href = loginUrl({ route: '#' + route })
      return
    }
    await refresh()
    createButton.disabled = false
  } catch { list.textContent = error }
}
