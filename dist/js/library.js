import { getSupabaseClient, loginUrl } from './auth-client.js?v=9'
import { escape, options } from './finance-forms.js'
import { accepts, categories, checked, clickDownload, deleteUserFile, formats, getFileLimits, rows, signedFile, sizeLabel, uploadUserFile } from './library-data.js?v=9'

const fileRows = client => rows(() => client.from('user_files').select().order('created_at', { ascending: false }).order('id'))
const errorText = error => error instanceof Error ? error.message : 'Não foi possível concluir esta ação. Confira a conexão e tente novamente.'
const fileDate = value => new Date(value).toLocaleDateString('pt-BR')
const previewable = file => ['pdf', 'png', 'jpg', 'webp'].includes(file.extension)

function linkedButton(action, file, label) {
  return `<button class="secondary" type="button" data-action="${action}" data-id="${escape(file.id)}">${label}</button>`
}

function showDialog(heading, content, parent = document.body) {
  const dialog = document.createElement('dialog')
  dialog.className = 'workspace-dialog'
  dialog.innerHTML = `<div class="workspace-dialog-body"><header class="module-heading"><h2>${escape(heading)}</h2><button class="secondary" data-dismiss type="button">Fechar</button></header>${content}</div>`
  parent.append(dialog)
  dialog.addEventListener('close', () => dialog.remove(), { once: true })
  dialog.querySelector('[data-dismiss]').addEventListener('click', () => dialog.close())
  dialog.showModal()
  return dialog
}

async function previewFile(client, file, parent) {
  const dialog = showDialog(file.file_name,
    '<p role="status">Abrindo visualização…</p><div data-preview></div><p><button type="button" class="secondary" data-download>Baixar</button></p>', parent)
  const status = dialog.querySelector('[role="status"]')
  dialog.querySelector('[data-download]').addEventListener('click', async () => {
    try { clickDownload(await signedFile(client, file, true)) }
    catch (error) { status.textContent = errorText(error) }
  })
  try {
    const url = await signedFile(client, file)
    if (!dialog.open) return
    const pdf = file.extension === 'pdf'
    const media = document.createElement(pdf ? 'iframe' : 'img')
    media.referrerPolicy = 'no-referrer'
    media.src = url
    media.className = 'library-preview'
    if (pdf) media.title = 'Prévia do PDF'
    else media.alt = file.file_name
    dialog.querySelector('[data-preview]').append(media)
    if (pdf) {
      const link = document.createElement('a')
      link.href = url
      link.target = '_blank'
      link.rel = 'noopener noreferrer'
      link.textContent = 'Abrir PDF em outra aba'
      dialog.querySelector('[data-preview]').append(link)
    }
    status.textContent = ''
  } catch (error) {
    status.textContent = errorText(error)
  }
}

function allowGuestLogin(root) {
  root.innerHTML = '<h1>Biblioteca de arquivos</h1><p>Entre com sua conta para acessar seus arquivos.</p><a class="primary">Ir para o login</a>'
  root.querySelector('a').href = loginUrl({ route: '#arquivos' })
}

export async function mountLibrary(view, initialCategory = '') {
  const root = document.createElement('div')
  root.className = 'library workspace-module'
  root.dataset.category = initialCategory
  root.innerHTML = `<header class="module-heading"><h1>Biblioteca de arquivos</h1>
    <div class="module-actions"><button class="secondary" type="button" data-trash-mode aria-pressed="false">Lixeira de arquivos</button><button class="secondary" type="button" data-category>Nova categoria</button><label for="library-upload" class="primary library-upload-button">Enviar arquivos</label>
    <input id="library-upload" type="file" accept="${accepts}" multiple></div></header>
    <section class="module-panel library-drop"><p>Arraste arquivos para cá ou selecione <strong>Enviar arquivos</strong>.</p>
    <label>Categoria do envio <select data-upload-category></select></label><p data-limits>Consultando limites…</p>
    <div class="library-progress" hidden><progress max="100"></progress><span></span></div>
    <ul data-upload-results class="library-upload-results" aria-live="polite"></ul></section>
    <p class="module-status" role="status"></p><div class="module-filters">
    <label>Pesquisar pelo nome <input type="search" data-search autocomplete="off"></label>
    <label>Categoria <select data-filter-category></select></label>
    <label>Pasta <select data-filter-folder></select></label>
    <label>Formato <select data-filter-format>${options([['','Todos'],...Object.keys(formats).map(ext => [ext,ext.toUpperCase()])])}</select></label>
    </div><div data-file-list aria-busy="true"><p>Carregando arquivos…</p></div>`
  view.replaceChildren(root)
  const fileInput = root.querySelector('input[type=file]')
  const drop = root.querySelector('.library-drop')
  const toolbar = root.querySelector('.module-filters')
  const list = root.querySelector('[data-file-list]')
  const status = root.querySelector('.module-status')
  const uploadCategory = root.querySelector('[data-upload-category]')
  const categoryFilter = root.querySelector('[data-filter-category]')
  const folderFilter = root.querySelector('[data-filter-folder]')
  const trashMode = root.querySelector('[data-trash-mode]')
  const reports = root.querySelector('[data-upload-results]')
  const abort = new AbortController()
  window.addEventListener('pagehide', () => abort.abort(), { signal: abort.signal, once: true })

  let client, limits, files = [], categoryChoices = categories
  let uploading = false
  let active = false
  let filesLoaded = false
  fileInput.disabled = true

  function display() {
    const q = root.querySelector('[data-search]').value.trim().toLocaleLowerCase('pt-BR')
    const category = categoryFilter.value
    const format = root.querySelector('[data-filter-format]').value
    const folder = folderFilter.value
    const isTrash = trashMode.getAttribute('aria-pressed')==='true'
    const matched = files.filter(file => Boolean(file.discarded_at)===isTrash && (!folder || file.folder===folder) && (!category || file.category === category) &&
      (!format || file.extension === format) && file.file_name.toLocaleLowerCase('pt-BR').includes(q))
    list.innerHTML = matched.length ? '<ul class="library-files">' + matched.map(file => {
      const buttons = isTrash ? linkedButton('restore',file,'Restaurar') :
        file.state === 'ready'
        ? (previewable(file) ? linkedButton('view', file, 'Visualizar') : '') + linkedButton('download', file, 'Baixar') + linkedButton('edit', file, 'Editar')
        : ''
      const state = { pending: 'Envio incompleto. Selecione o mesmo arquivo para retomar.', deleting: 'Exclusão pendente.' }[file.state]
      return `<li class="module-panel"><div><strong>${escape(file.file_name)}</strong>
        <small>${file.folder ? escape(file.folder)+' / ' : ''}${escape(file.category)} · ${escape(file.extension.toUpperCase())} · ${sizeLabel(file.file_size)} · ${fileDate(file.created_at)}</small>
        ${isTrash ? '<small>Excluído em '+fileDate(file.discarded_at)+'</small>' : ''}
        ${file.description ? '<p>' + escape(file.description) + '</p>' : ''}
        ${state ? '<small>' + state + '</small>' : ''}</div>
        <div class="module-actions">${buttons}${linkedButton(isTrash || file.state!=='ready' ? 'delete' : 'trash', file, isTrash ? 'Apagar definitivamente' : file.state === 'deleting' ? 'Concluir exclusão' : file.state==='ready'?'Mover para a lixeira':'Excluir')}</div></li>`
    }).join('') + '</ul>' : '<p class="module-panel library-empty">Nenhum arquivo encontrado.</p>'
  }

  async function refresh() {
    const [items, custom] = await Promise.all([fileRows(client), rows(() => client.from('file_categories').select('name').order('name').order('id'))])
    if (!root.isConnected) return
    files = items
    categoryChoices = [...new Set([...categories, ...custom.map(row => row.name), ...items.map(row => row.category)])]
    const choices = categoryChoices.map(name => [name, name])
    uploadCategory.innerHTML = options(choices, uploadCategory.value || 'Outros')
    categoryFilter.innerHTML = options([['','Todas'], ...choices], filesLoaded ? categoryFilter.value : initialCategory)
    filesLoaded = true
    const folders=[...new Set(items.map(item=>item.folder).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'pt-BR'))
    folderFilter.innerHTML=options([['','Todas'],...folders.map(name=>[name,name])],folderFilter.value)
    display()
  }

  async function send(files) {
    if (!active || uploading || !files.length) return
    uploading = true
    fileInput.disabled = true
    const category = uploadCategory.value
    const bar = root.querySelector('.library-progress')
    const meter = bar.querySelector('progress')
    bar.hidden = false
    reports.replaceChildren()
    for (const [index, file] of files.entries()) {
      if (abort.signal.aborted) break
      bar.querySelector('span').textContent = (index + 1) + ' de ' + files.length + ' · ' + file.name
      const progress = value => { meter.value = Math.round((index * 100 + value) / files.length) }
      const result = document.createElement('li')
      progress(0)
      try {
        const saved = await uploadUserFile(client, file, category, limits, progress, abort.signal)
        result.textContent = file.name + (saved.file.discarded_at ? ' · está na lixeira. Restaure para voltar à biblioteca.' : saved.duplicate ? ' · já está na biblioteca.' : ' · enviado.')
      } catch (error) {
        result.textContent = file.name + ' · ' + errorText(error)
        result.className = 'module-error'
      }
      reports.append(result)
      progress(100)
    }
    try { await refresh() } catch (error) { status.textContent = errorText(error) }
    uploading = false
    fileInput.disabled = false
    fileInput.value = ''
  }

  function edit(file) {
    const category = options(categoryChoices.map(name => [name, name]), file.category)
    const dialog = showDialog('Editar arquivo', `<form class="module-form">
      <label>Nome <input name="name" maxlength="240" required value="${escape(file.file_name)}"></label>
      <label>Categoria <select name="category">${category}</select></label>
      <label>Pasta <input name="folder" maxlength="100" value="${escape(file.folder)}" placeholder="Ex.: Estudos"></label>
      <label>Descrição <textarea name="description" maxlength="1000" rows="4">${escape(file.description)}</textarea></label>
      <p role="status"></p><button class="primary" type="submit">Salvar</button></form>`, root)
    const form = dialog.querySelector('form')
    form.addEventListener('submit', async event => {
      event.preventDefault()
      const values = new FormData(form)
      const button = form.querySelector('button')
      button.disabled = true
      try {
        checked(await client.from('user_files').update({
          file_name: values.get('name').trim(), category: values.get('category'), folder: values.get('folder').trim(), description: values.get('description').trim(),
        }).eq('id', file.id).select('id').single())
        dialog.close()
        await refresh()
        status.textContent = 'Arquivo atualizado.'
      } catch (error) { (dialog.open ? form.querySelector('[role="status"]') : status).textContent = errorText(error) }
      finally { button.disabled = false }
    })
  }

  root.querySelector('[data-category]').addEventListener('click', () => {
    if (!active) return
    const dialog = showDialog('Nova categoria', `<form class="module-form"><label>Nome da categoria <input name="name" maxlength="80" required></label>
      <p role="status"></p><button class="primary">Criar categoria</button></form>`, root)
    dialog.querySelector('form').addEventListener('submit', async event => {
      event.preventDefault()
      const form = event.currentTarget
      const name = new FormData(form).get('name').trim()
      form.querySelector('button').disabled = true
      try {
        if (!name || categoryChoices.some(item => item.toLowerCase() === name.toLowerCase())) throw new Error('Informe um nome de categoria novo.')
        checked(await client.from('file_categories').insert({ name }))
        dialog.close()
        await refresh()
        uploadCategory.value = name
        status.textContent = 'Categoria criada.'
      } catch (error) { (dialog.open ? form.querySelector('[role="status"]') : status).textContent = errorText(error) }
      finally { form.querySelector('button').disabled = false }
    })
  })

  fileInput.addEventListener('change', () => send([...fileInput.files]))
  for (const type of ['dragenter', 'dragover']) drop.addEventListener(type, event => {
    event.preventDefault()
    if (active && !uploading) drop.classList.add('is-dragging')
  })
  drop.addEventListener('dragleave', event => { if (!drop.contains(event.relatedTarget)) drop.classList.remove('is-dragging') })
  drop.addEventListener('drop', event => {
    event.preventDefault()
    drop.classList.remove('is-dragging')
    send([...event.dataTransfer.files])
  })
  toolbar.addEventListener('input', display)
  trashMode.addEventListener('click',()=>{
    const isTrash=trashMode.getAttribute('aria-pressed')==='true'
    trashMode.setAttribute('aria-pressed',String(!isTrash))
    trashMode.textContent=isTrash?'Lixeira de arquivos':'Voltar aos arquivos'
    display()
  })
  list.addEventListener('click', async event => {
    const control = event.target.closest('[data-action]')
    if (!control) return
    const file = files.find(item => item.id === control.dataset.id)
    if (!file) return
    control.disabled = true
    try {
      switch (control.dataset.action) {
        case 'view': await previewFile(client, file, root); break
        case 'download': clickDownload(await signedFile(client, file, true)); break
        case 'edit': edit(file); break
        case 'trash':
        case 'restore': {
          const deleted = control.dataset.action==='trash'
          if (deleted && !confirm('Mover este arquivo para a lixeira?')) break
          checked(await client.from('user_files').update({discarded_at:deleted?new Date().toISOString():null})
            .eq('id',file.id).eq('state','ready').select('id').single())
          await refresh()
          status.textContent=deleted?'Arquivo movido para a lixeira.':'Arquivo restaurado.'
          break
        }
        case 'delete': {
          if (!confirm('Excluir este arquivo e remover seus anexos em todo o VYRON?')) break
          await deleteUserFile(client, file.id)
          await refresh()
          status.textContent = 'Arquivo excluído.'
          break
        }
      }
    } catch (error) { status.textContent = errorText(error) }
    finally { control.disabled = false }
  })

  try {
    client = await getSupabaseClient()
    if (!client) { allowGuestLogin(root); return }
    limits = await getFileLimits(client)
    root.querySelector('[data-limits]').textContent = 'Limite por arquivo: ' + sizeLabel(limits.max_bytes) + '.'
    await refresh()
    if (!root.isConnected) return
    active = true
    fileInput.disabled = false
  } catch (error) { status.textContent = errorText(error) }
  finally { list.setAttribute('aria-busy', 'false') }
}

export async function openAttachments(kind, targetId) {
  const dialog = showDialog('Anexos', `<p role="status">Carregando…</p>
    <div data-linked></div><form class="module-form"><label>Arquivo da biblioteca <select required></select></label>
    <button class="primary" disabled>Anexar arquivo</button></form><p><a href="#arquivos">Ir para Biblioteca de arquivos</a></p>`)
  const status = dialog.querySelector('[role="status"]')
  const select = dialog.querySelector('select')
  const linkList = dialog.querySelector('[data-linked]')
  const button = dialog.querySelector('form button')
  dialog.querySelector('a').addEventListener('click', () => dialog.close())
  try {
    const client = await getSupabaseClient()
    if (!client) throw new Error('Entre com sua conta para vincular arquivos.')
    const files = (await fileRows(client)).filter(file => file.state === 'ready' && !file.discarded_at)
    const links = () => client.from('file_attachments').select('file_id').eq('kind', kind).eq('target_id', targetId).order('file_id')
    async function refresh() {
      const current = new Set((await rows(links)).map(row => row.file_id))
      const available = files.filter(file => !current.has(file.id))
      select.innerHTML = options([['','Selecione'], ...available.map(file => [file.id, file.file_name])])
      button.disabled = !available.length
      const attached = files.filter(file => current.has(file.id))
      linkList.innerHTML = attached.length ? '<ul class="library-files">' + attached.map(file =>
        `<li class="module-panel"><strong>${escape(file.file_name)}</strong><div class="module-actions">
        ${linkedButton('download', file, 'Baixar')}${linkedButton('unlink', file, 'Desvincular')}</div></li>`).join('') + '</ul>' : '<p>Nenhum arquivo vinculado.</p>'
    }
    await refresh()
    status.textContent = ''
    dialog.querySelector('form').addEventListener('submit', async event => {
      event.preventDefault()
      if (!select.value) return
      button.disabled = true
      try {
        const result = await client.from('file_attachments').insert({ file_id: select.value, kind, target_id: targetId })
        if (result.error?.code !== '23505') checked(result)
        await refresh()
        status.textContent = 'Arquivo vinculado.'
      } catch (error) { status.textContent = errorText(error); button.disabled = false }
    })
    linkList.addEventListener('click', async event => {
      const control = event.target.closest('[data-action]')
      if (!control) return
      control.disabled = true
      try {
        const file = files.find(item => item.id === control.dataset.id)
        if (control.dataset.action === 'download') clickDownload(await signedFile(client, file, true))
        else {
          checked(await client.from('file_attachments').delete().eq('file_id', file.id).eq('kind', kind).eq('target_id', targetId))
          await refresh()
          status.textContent = 'Vínculo removido.'
        }
      } catch (error) { status.textContent = errorText(error) }
      finally { control.disabled = false }
    })
  } catch (error) { status.textContent = errorText(error) }
}
