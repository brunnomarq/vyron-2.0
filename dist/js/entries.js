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
  root.innerHTML = `<header class="module-heading"><h2>${heading}</h2><div class="module-actions">
    ${kind==='notes'?'<a class="secondary" href="#caderno?aba=notas&modo=rapidas">Notas rápidas</a>':''}
    ${kind==='study'?'<a class="secondary" href="#caderno?aba=estudos&modo=conhecimento">Cursos, livros e trilhas</a><a class="secondary" href="#arquivos?categoria=Estudos">Arquivos de estudo</a>':''}
    <button class="primary" type="button" data-create-entry disabled>${create}</button></div></header>
    <div class="module-filters" data-entry-filters>
      <label>Pesquisar <input type="search" data-entry-search placeholder="Título ou conteúdo"></label>
      <label>Etiqueta <select data-entry-tag><option value="">Todas</option></select></label>
      <label>De <input type="date" data-entry-from></label>
      <label>Até <input type="date" data-entry-to></label>
      <label class="evo-checkbox"><input type="checkbox" data-entry-favorites> Só favoritos</label>
    </div>
    <p class="module-status" role="status"></p><div data-entries><p>Carregando registros…</p></div>
    <dialog class="workspace-dialog"><div class="workspace-dialog-body"><header class="module-heading"><h2 data-editor-heading>${create}</h2>
    <button class="secondary" type="button" data-close-entry>Fechar</button></header>
    <form class="module-form"><label>Título <input name="title" maxlength="150" required></label>
    <label>Data <input name="entry_date" type="date" required></label><label>Conteúdo <textarea name="body" rows="7" maxlength="20000"></textarea></label>
    ${kind==='journal'?'<label>Reflexão <textarea name="reflection" rows="4" maxlength="8000"></textarea></label>':''}
    <label>Etiquetas <input name="tags" maxlength="480" placeholder="Separe as etiquetas por vírgulas"></label>
    <p role="status"></p><button class="primary">Salvar</button></form></div></dialog>`
  view.replaceChildren(root)
  const list = root.querySelector('[data-entries]')
  const status = root.querySelector('.module-status')
  const dialog = root.querySelector('dialog')
  const form = dialog.querySelector('form')
  const createButton = root.querySelector('[data-create-entry]')
  const search = root.querySelector('[data-entry-search]')
  const tagFilter = root.querySelector('[data-entry-tag]')
  const from = root.querySelector('[data-entry-from]')
  const to = root.querySelector('[data-entry-to]')
  const favorites = root.querySelector('[data-entry-favorites]')
  let records = [], client, editingId
  const error = 'Não foi possível concluir a operação. Confira a conexão e tente novamente.'

  async function refresh() {
    records = await rows(() => client.from('personal_entries').select().eq('kind', kind).order('entry_date', { ascending: false }).order('id'))
    const selected = tagFilter.value
    const tags = [...new Set(records.flatMap(row=>row.tags ?? []))].sort((a,b)=>a.localeCompare(b,'pt-BR'))
    tagFilter.replaceChildren(new Option('Todas',''),...tags.map(tag=>new Option(tag,tag)))
    if (tags.includes(selected)) tagFilter.value=selected
    render()
  }
  function render() {
    const filtered = records.filter(row =>
      (!favorites.checked || row.favorite) && (!tagFilter.value || row.tags?.includes(tagFilter.value)) &&
      (!from.value || row.entry_date >= from.value) && (!to.value || row.entry_date <= to.value) &&
      [row.title,row.body,row.reflection].some(value=>matches(value,search.value)))
    list.innerHTML = filtered.length ? '<ul class="library-files">' + filtered.map(row =>
      `<li class="module-panel"><div><strong>${escape(row.title)}</strong><small>${escape(dayLabel(fromKey(row.entry_date)))}</small>
        <p class="entry-text">${escape(row.body)}</p>${row.reflection?'<p class="entry-text"><strong>Reflexão</strong><br>'+escape(row.reflection)+'</p>':''}
        ${row.tags?.length?'<div class="entry-tags">'+row.tags.map(tag=>'<span class="pill">'+escape(tag)+'</span>').join('')+'</div>':''}</div><div class="module-actions">
        <button class="secondary" type="button" data-entry-action="favorite" data-id="${escape(row.id)}" aria-pressed="${Boolean(row.favorite)}">${row.favorite?'★ Favorito':'☆ Favoritar'}</button>
        ${[['edit','Editar'],['attach','Anexos'],['delete','Excluir']].map(([action, label]) =>
          `<button class="secondary" type="button" data-entry-action="${action}" data-id="${escape(row.id)}">${label}</button>`).join('')}
        </div></li>`).join('') + '</ul>' : '<p class="module-panel library-empty">' + (records.length ? 'Nenhum resultado.' : 'Nenhum registro por enquanto.') + '</p>'
  }
  function edit(record) {
    editingId = record?.id
    dialog.querySelector('[data-editor-heading]').textContent = record ? 'Editar ' + record.title : create
    form.elements.title.value = record?.title ?? ''
    form.elements.body.value = record?.body ?? ''
    form.elements.entry_date.value = record?.entry_date ?? dateKey()
    form.elements.tags.value = (record?.tags ?? []).join(', ')
    if (form.elements.reflection) form.elements.reflection.value = record?.reflection ?? ''
    form.querySelector('[role=status]').textContent = ''
    dialog.showModal()
  }
  root.querySelector('[data-close-entry]').addEventListener('click', () => dialog.close())
  createButton.addEventListener('click', () => edit())
  root.querySelector('[data-entry-filters]').addEventListener('input',render)
  form.addEventListener('submit', async event => {
    event.preventDefault()
    const submit = form.querySelector('button')
    const info = form.querySelector('[role=status]')
    submit.disabled = true
    try {
      const values = Object.fromEntries(new FormData(form))
      values.title = values.title.trim()
      values.tags = [...new Set(values.tags.split(',').map(tag=>tag.trim()).filter(Boolean))]
      if (values.tags.length>12 || values.tags.some(tag=>Array.from(tag).length>40)) throw new Error('Use até 12 etiquetas de até 40 caracteres.')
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
    if (button.dataset.entryAction === 'favorite') {
      button.disabled = true
      try {
        checked(await client.from('personal_entries').update({favorite:!row.favorite}).eq('id',row.id).eq('kind',kind).select('id').single())
        await refresh()
        list.querySelector('[data-entry-action="favorite"][data-id="'+CSS.escape(row.id)+'"]')?.focus()
      } catch { status.textContent = error; button.disabled = false }
      return
    }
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
