import { getSupabaseClient } from './auth-client.js?v=9'
import { dateKey, dayLabel, fromKey, addDays } from './dates.js'
import { escapeText as esc } from './views.js?v=14'
import { checked, rows, signedFile } from './library-data.js?v=9'
import { accountLink, backupWorkspace, manageRecordTrash, purgeItem, readActivity, readBackups, readItems, readRecordTrash, restoreWorkspace, saveItem, trashItem } from './evolution-data.js?v=14'
import { achievements, hourMinute, kindLabels, listLines, matches, monthSummary, percent, routineScheduled, routineStreak, shortDate, stepsProgress, upcoming, weeklySummary } from './evolution-model.js?v=17'

const field = (key, label, type = 'text', choices) => ({ key, label, type, choices })
const text = (key, label) => field(key, label, 'textarea')
const steps = label => field('steps', label, 'lines')
const date = field('due', 'Data', 'date')
const deadline = field('due', 'Prazo', 'date')
const category = field('category', 'Categoria')
const notes = text('notes', 'Anotações')
const select = (key, label, choices) => field(key, label, 'select', choices)
const configs = {
  event: [date, field('time', 'Horário', 'time'), field('place', 'Local'), notes],
  goal: [deadline, category, steps('Etapas, uma por linha'), text('notes', 'Motivação')],
  quick_note: [category, text('notes', 'Nota'), field('pinned', 'Fixar nota', 'checkbox')],
  routine: [select('days', 'Frequência', [['daily','Todos os dias'], ...['segunda','terça','quarta','quinta','sexta','sábado','domingo'].map(day => [day,day])]), field('time','Horário','time')],
  timer: [date, field('minutes','Minutos','number'), field('task','Tarefa','task'), notes],
  vision: [category, text('notes','Objetivo ou projeto'), field('image','Imagem da biblioteca','image')],
  course: [field('institution','Instituição'), category, steps('Módulos e aulas, uma linha por aula'), notes],
  flashcard: [category, text('notes','Resposta')],
  book: [field('author','Autor'), category, select('status','Leitura',[['planned','Quero ler'],['reading','Lendo'],['done','Concluído']]), field('progress','Progresso em %','percent'), notes],
  track: [deadline, category, steps('Etapas ou conteúdos, um por linha'), notes],
  knowledge: [category, text('notes','Conteúdo'), field('related','Nota relacionada','relation')],
  column: [],
}
const groups = {
  planejamento: ['Planejamento', [['week','Semana'],['event','Compromissos'],['goal','Metas'],['routine','Rotinas'],['timer','Tempo']]],
  evolucao: ['Evolução', [['report','Progresso'],['vision','Vision Board'],['awards','Conquistas'],['ai','VYRON AI']]],
  conhecimento: ['Estudos e conhecimento', [['course','Cursos'],['flashcard','Flashcards'],['book','Livros'],['track','Trilhas'],['knowledge','Second Brain']]],
  sistema: ['Central do VYRON', [['inbox','Lembretes'],['trash','Lixeira'],['activity','Atividades'],['backup','Backup'],['export','Exportar']]],
  rapidas: ['Notas rápidas', [['quick_note','Notas rápidas']]],
  colunas: ['Colunas do Kanban', [['column','Colunas']]],
}
const names = { create:'Criado', edit:'Alterado', remove:'Excluído', restore:'Restaurado', complete:'Concluído', reopen:'Reaberto', purge:'Apagado' }
const statusError = 'Não foi possível concluir. Confira a conexão e tente de novo.'
const button = (action, label, id = '') => `<button type="button" class="secondary" data-evo-action="${action}" data-id="${esc(id)}">${label}</button>`
const stateText = (text = 'Nenhum registro por enquanto.') => `<p class="module-panel evo-empty">${text}</p>`

function fieldMarkup(config, row, options) {
  const { key, label, type, choices } = config
  const original = ['due','category'].includes(key) ? row?.[key] : row?.detail[key]
  const value = original ?? (key === 'due' && ['event','timer'].includes(options.kind) ? options.date : '')
  const path = 'evo-field-' + key
  if (type === 'checkbox') return `<label class="evo-checkbox"><input id="${path}" name="${key}" type="checkbox" ${value ? 'checked' : ''}> ${label}</label>`
  let input
  if (['textarea','lines'].includes(type)) input = `<textarea id="${path}" name="${key}" rows="4" maxlength="8000">${esc(type === 'lines' ? (value || []).join('\n') : value)}</textarea>`
  else if (type === 'select' || ['task','image','relation'].includes(type)) {
    const optionsList = choices ?? options[type].map(item => [item.id, item.title])
    input = `<select id="${path}" name="${key}">${choices ? '' : '<option value="">Nenhum</option>'}
       ${optionsList.map(([key,title]) => `<option value="${esc(key)}" ${key===value?'selected':''}>${esc(title)}</option>`).join('')}</select>`
  } else {
    const numeric = ['number','percent'].includes(type)
    const limits = type === 'percent' ? ' min="0" max="100"' : type === 'number' ? ' required min="1" max="1440"' : ''
    const requiredDate = key === 'due' && ['event','timer'].includes(options.kind) ? ' required' : ''
    input = `<input id="${path}" name="${key}" type="${numeric?'number':type}" value="${esc(value)}" maxlength="${key==='category'?80:150}"${limits}${requiredDate}>`
  }
  return `<label for="${path}">${label}${input}</label>`
}

function readEditor(form, config, row) {
  const input = new FormData(form)
  const title = input.get('title').trim()
  if (!title) throw new Error('Informe um título.')
  const detail = { ...row?.detail }
  for (const { key, type } of config) {
    if (['category','due'].includes(key)) continue
    const raw = input.get(key)
    let value
    if (type === 'checkbox') value = input.has(key)
    else if (type === 'lines') {
      value = listLines(raw).slice(0, 100)
      detail.done = value.flatMap((line,index) => (row?.detail.done ?? []).some(oldIndex => row.detail.steps[oldIndex] === line) ? [index] : [])
    } else if (['number','percent'].includes(type)) value = Number(raw || 0)
    else value = raw.trim()
    detail[key] = value
  }
  return { title, category: input.get('category')?.trim() ?? '', due: input.get('due') || null, detail }
}

function itemCard(row, all, tasks, revealing, date) {
  const d = row.detail
  const active = (d.checks ?? []).includes(date)
  const task = d.task && tasks.find(task => task.id === d.task)
  const related = d.related && all.find(item => item.id === d.related)
  const extras = [
    row.category, shortDate(row.due), d.time, d.place, d.institution, d.author,
    task?.title, related ? 'Relacionada: ' + related.title : '', ({ planned:'Quero ler', reading:'Lendo', done:'Concluído' })[d.status],
  ].filter(Boolean)
  const stepList = (d.steps ?? []).map((step, index) =>
    `<label class="evo-checkbox"><input type="checkbox" data-evo-step="${index}" data-id="${row.id}" ${d.done?.includes(index)?'checked':''}> ${esc(step)}</label>`).join('')
  return `<article class="module-panel evo-card"><header><h3>${esc(row.title)}</h3>${d.pinned ? '<span class="pill">Fixada</span>' : ''}</header>
    ${extras.length ? '<p class="evo-muted">' + extras.map(esc).join(' · ') + '</p>' : ''}
    ${d.notes && (row.kind !== 'flashcard' || revealing.has(row.id)) ? `<p class="entry-text">${esc(d.notes)}</p>` : ''}
    ${stepList ? `<div class="evo-steps">${stepList}<progress value="${stepsProgress(d)}" max="100" aria-label="Progresso das etapas"></progress></div>` : ''}
    ${row.kind === 'book' ? `<p>Leitura ${percent(d.progress,100)}%</p><progress value="${percent(d.progress,100)}" max="100" aria-label="Progresso da leitura"></progress>` : ''}
    ${row.kind === 'timer' ? '<p>' + hourMinute(Number(d.minutes)||0) + '</p>' : ''}
    ${row.kind === 'routine' ? `<p>${d.days === 'daily'?'Diária':esc(d.days)} · ${(d.checks ?? []).length} registro(s)</p>
      <p>Sequência atual: ${routineStreak(row,fromKey(date))} ${d.days==='daily'?'dias':'semanas'}</p>` : ''}
    ${row.kind === 'goal' ? `<p>Progresso: ${d.completedAt ? 100 : stepsProgress(d)}%</p>` : ''}
    ${d.completedAt ? '<p>Concluída em ' + shortDate(dateKey(new Date(d.completedAt))) + '</p>' : ''}
    ${row.kind === 'flashcard' ? '<p>' + (Number(d.reviews) || 0) + ' revisões · ' + (d.learned ? 'Aprendido' : 'Em revisão') + '</p>' : ''}
    <div class="module-actions">
      ${row.kind === 'goal' ? button('complete', d.completedAt?'Reabrir':'Concluir meta', row.id) : ''}
      ${row.kind === 'routine' && routineScheduled(row,fromKey(date)) ? button('routine', active?'Desmarcar hoje':'Concluir hoje',row.id) : ''}
      ${row.kind === 'flashcard' ? button('reveal',revealing.has(row.id)?'Ocultar resposta':'Revelar resposta',row.id) + button('review','Registrar revisão',row.id) + button('learn',d.learned?'Voltar à revisão':'Marcar aprendido',row.id) : ''}
      ${d.image ? button('image','Ver imagem',row.id) : ''}
      ${button('edit','Editar',row.id)}${button('remove','Mover para a lixeira',row.id)}
    </div><div data-evo-preview="${row.id}"></div></article>`
}

function csvCell(value) {
  let text = String(value ?? '')
  if (/^[\s]*[=+\-@]|^[\t\r]/.test(text)) text = "'" + text
  return '"' + text.replaceAll('"','""') + '"'
}

function download(name, contents, mime) {
  const url = URL.createObjectURL(new Blob([contents], { type:mime }))
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = name
  anchor.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function mountEvolution(view, route, context, initial = {}) {
  const [heading, tabs] = groups[route]
  const root = document.createElement('section')
  root.className = 'workspace-module evo-workspace'
  root.dataset.evolution = route
  root.innerHTML = `<header class="page-heading"><h1>${heading}<span>.</span></h1></header>
    ${tabs.length>1?`<div class="evo-tabs" role="group" aria-label="Seções">${tabs.map(([id,label])=>`<button type="button" class="secondary" data-evo-tab="${id}">${label}</button>`).join('')}</div>`:''}
    <p class="module-status" role="status"></p><div data-evo-body aria-busy="true">${stateText('Carregando…')}</div>
    <dialog class="workspace-dialog" aria-labelledby="evo-dialog-title"><div class="workspace-dialog-body">
      <div class="module-heading"><h2 id="evo-dialog-title"></h2>${button('close','Fechar')}</div>
      <form class="module-form" data-evo-form><div data-evo-fields></div><p role="status"></p><button class="primary">Salvar</button></form>
    </div></dialog>`
  view.replaceChildren(root)
  const body = root.querySelector('[data-evo-body]')
  const status = root.querySelector('.module-status')
  const dialog = root.querySelector('dialog')
  const form = root.querySelector('form')
  const formStatus = form.querySelector('[role=status]')
  let mode = tabs.some(([key]) => key === initial.mode) ? initial.mode : tabs[0][0]
  let items = [], deleted = [], activity = [], backups = [], query = '', editing, draftId, client, loaded = false, busy = false
  let date = initial.date || dateKey(), month = date.slice(0,7), week = fromKey(date)
  let requested = initial.create
  const revealing = new Set()
  const getTasks = () => context.tasks()
  const find = id => [...items,...deleted].find(item => item.id === id)

  function render() {
    if (!root.isConnected || !loaded) return
    root.querySelectorAll('[data-evo-tab]').forEach(tab=>tab.setAttribute('aria-pressed',String(tab.dataset.evoTab===mode)))
    const tasks = getTasks()
    if (mode === 'week') {
      const days = weeklySummary(tasks, items, week)
      const entries = days.flatMap(day=>[...day.tasks,...day.items])
      const high = entries.filter(item=>item.priority==='high' && !item.completedAt).length
      const first=days[0].date, last=days.at(-1).date
      const withinWeek = value => value && dateKey(new Date(value))>=first && dateKey(new Date(value))<=last
      const tasksDone=tasks.filter(task=>withinWeek(task.completedAt)).length
      const goalsDone=items.filter(item=>item.kind==='goal' && withinWeek(item.detail.completedAt)).length
      const routineDays=days.flatMap(day=>day.routines.map(routine=>routine.detail.checks?.includes(day.date))).filter(Boolean).length
      body.innerHTML = `<div class="module-heading"><h2>Resumo semanal</h2><div class="module-actions">${button('prev','Semana anterior')}${button('next','Próxima semana')}</div></div>
        <p class="evo-muted">${entries.length} itens planejados · ${high} tarefas de alta prioridade</p>
        <dl class="evo-stats">${[['Tarefas concluídas',tasksDone],['Metas alcançadas',goalsDone],['Hábitos cumpridos',routineDays]]
          .map(([label,value])=>`<div class="module-panel"><dt>${label}</dt><dd>${value}</dd></div>`).join('')}</dl>
        <div class="evo-grid evo-week">${days.map(day=>`<section class="module-panel"><h3>${dayLabel(fromKey(day.date),{weekday:'long',day:'2-digit',month:'2-digit'})}</h3><ul>
        ${[...day.tasks,...day.items,...day.routines].map(item=>`<li>${esc(item.title)}${item.priority==='high'?' · Alta':''}</li>`).join('') || '<li>Dia livre</li>'}
        </ul>${button('event-day','Novo compromisso',day.date)}</section>`).join('')}</div>`
    } else if (mode === 'report') {
      const summary = monthSummary(tasks,items,month)
      body.innerHTML = `<div class="module-heading"><h2>Progresso mensal</h2><label>Mês <input data-evo-month type="month" value="${month}"></label></div>
        <dl class="evo-stats">${[['Tarefas concluídas',summary.tasks],['Metas alcançadas',summary.goals],['Rotinas registradas',summary.routines],['Tempo de concentração',hourMinute(summary.minutes)]].map(([label,value])=>`<div class="module-panel"><dt>${label}</dt><dd>${value}</dd></div>`).join('')}</dl>`
    } else if (mode === 'awards') {
      const {xp,level,badges} = achievements(tasks,items)
      body.innerHTML = `<section class="module-panel evo-card"><h2>Nível ${level} · ${xp} XP</h2><p>5 XP por tarefa concluída. Acompanhe seu ritmo, sem metas diárias de pontuação.</p></section>
         <div class="evo-grid">${badges.map(badge=>`<article class="module-panel"><h3>${badge.title}</h3><p>${shortDate(dateKey(new Date(badge.date)))}</p></article>`).join('') || stateText('Suas primeiras conquistas aparecerão aqui.')}</div>`
    } else if (mode === 'ai') {
      body.innerHTML = '<section class="module-panel evo-card"><h2>Assistente VYRON</h2><p>Integração indisponível. Esta área será usada para consultar seu espaço, resumir atividades e planejar a semana quando um provedor for configurado.</p></section>'
    } else if (mode === 'inbox') {
      const reminders = upcoming(tasks,items)
      body.innerHTML = `<h2>Próximos sete dias</h2>${reminders.length ? '<ul class="evo-grid">' + reminders.map(item=>`<li class="module-panel"><strong>${esc(item.title)}</strong><p class="evo-muted">${kindLabels[item.kind]} · ${shortDate(item.due)}</p></li>`).join('') + '</ul>' : stateText('Nenhum prazo nos próximos sete dias.')}`
    } else if (mode === 'trash') {
      body.innerHTML = `<h2>Itens na lixeira</h2>${deleted.length ? '<ul class="evo-grid">' + deleted.map(item=>`<li class="module-panel evo-card"><strong>${esc(item.title)}</strong><p>${kindLabels[item.kind] ?? 'Registro'} · Excluído em ${shortDate(dateKey(new Date(item.deleted_at)))}</p><div class="module-actions">${button('restore','Restaurar',item.id)}${button('purge','Apagar definitivamente',item.id)}</div></li>`).join('') + '</ul>' : stateText('Nenhum item na lixeira.')}`
    } else if (mode === 'activity') {
      body.innerHTML = `<h2>Atividades recentes</h2>${activity.length ? '<ul class="evo-grid">' + activity.map(item=>`<li class="module-panel"><strong>${names[item.action]} · ${kindLabels[item.item_kind] ?? 'Registro'}</strong><p>${esc(find(item.item_id)?.title || tasks.find(task=>task.id===item.item_id)?.title || '')} ${new Date(item.happened_at).toLocaleString('pt-BR')}</p></li>`).join('') + '</ul>' : stateText('Sem atividades registradas.')}`
    } else if (mode === 'export') {
      body.innerHTML = `<section class="module-panel evo-card"><h2>Exportar tarefas e planejamento</h2><div class="module-actions">${button('json','Baixar JSON')}${button('csv','Baixar CSV')}${button('print','Imprimir ou salvar PDF')}</div></section>`
    } else if (mode === 'backup') {
      body.innerHTML = `<section class="module-panel evo-card"><h2>Backup do espaço pessoal</h2>
        <p>Tarefas, notas, diário e planejamento. A primeira abertura online do dia gera uma cópia. Ao restaurar, os registros existentes são preservados.</p>
        <p>${backups.length ? 'Último backup em ' + new Date(backups[0].created_at).toLocaleString('pt-BR') : 'Nenhum backup encontrado.'}</p>
        <div class="module-actions">${button('backup','Criar backup de hoje')}</div></section>
        <ul class="evo-mini-list">${backups.map(backup=>`<li><strong>${new Date(backup.created_at).toLocaleString('pt-BR')}</strong>${button('recover','Restaurar dados faltantes',backup.id)}</li>`).join('')}</ul>`
    } else {
      const records = items.filter(item=>item.kind===mode &&
        [item.title,item.category,item.detail.notes].some(value=>matches(value,query)))
        .sort((a,b)=>Number(Boolean(b.detail.pinned))-Number(Boolean(a.detail.pinned)) ||
          (a.due??'9999').localeCompare(b.due??'9999') || b.created_at.localeCompare(a.created_at))
      const label = kindLabels[mode]
      body.innerHTML = `<div class="module-heading"><h2>${tabs.find(([id])=>id===mode)?.[1] ?? heading}</h2>
        ${button('new', 'Criar ' + label.toLowerCase())}</div>
        ${mode === 'timer' ? `<p class="evo-muted">${hourMinute(records.reduce((sum,item)=>sum+(Number(item.detail.minutes)||0),0))} na lista</p>` : ''}
        <label class="evo-search">Pesquisar <input data-evo-search type="search" value="${esc(query)}" placeholder="Título, texto ou categoria"></label>
        <div data-evo-list class="evo-grid">${records.map(row=>itemCard(row,items,tasks,revealing,dateKey())).join('') || stateText(query?'Nenhum resultado.':undefined)}</div>`
    }
  }

  async function refresh() {
    const list = readItems()
    const [fresh, trash, history, copies] = await Promise.all([
      list, mode==='trash'?Promise.all([readItems({trash:true}),readRecordTrash()]).then(([items,records])=>
        [...items,...records.map(record=>({...record, archived:true}))]):[],mode==='activity'?readActivity():[],mode==='backup'?readBackups():[],
    ])
    items = fresh
    deleted = trash
    activity = history
    backups = copies
    render()
  }

  async function edit(row) {
    editing = row
    draftId = row?.id ?? crypto.randomUUID()
    const kind = row?.kind ?? (mode==='week' ? 'event' : mode)
    const config = configs[kind]
    const options = {
      kind,date,task:getTasks(),relation:items.filter(item=>['quick_note','knowledge'].includes(item.kind) && item.id!==row?.id),
      image: kind==='vision' ? (await rows(()=>client.from('user_files').select('id,file_name').eq('state','ready').is('discarded_at',null).like('file_type','image/%').order('id')))
        .map(file=>({id:file.id,title:file.file_name})) : [],
    }
    form.dataset.kind = kind
    dialog.querySelector('h2').textContent = (row?'Editar ':'Criar ') + kindLabels[kind].toLowerCase()
    form.querySelector('[data-evo-fields]').innerHTML = `<label>Título <input name="title" required maxlength="150" value="${esc(row?.title)}" autofocus></label>` +
      config.map(descriptor=>fieldMarkup(descriptor,row,options)).join('')
    formStatus.textContent = ''
    if (root.isConnected && !dialog.open) dialog.showModal()
  }

  async function perform(operation) {
    if (busy) return
    busy = true
    status.textContent = ''
    try {
      await operation()
      await refresh()
      context.changed()
    } catch(error) { status.textContent = error instanceof Error ? error.message : statusError }
    finally { busy = false }
  }

  form.addEventListener('submit', async event => {
    event.preventDefault()
    const submit = form.querySelector('button')
    submit.disabled = true
    try {
      const kind = form.dataset.kind
      const values = readEditor(form,configs[kind],editing)
      const saved = await saveItem(editing ?? {kind}, editing ? values : { ...values,id:draftId })
      dialog.close()
      items = items.filter(item=>item.id!==saved.id).concat(saved)
      render()
      context.changed()
      status.textContent = 'Registro salvo.'
    } catch(error) { formStatus.textContent = error instanceof Error ? error.message : statusError }
    finally { submit.disabled = false }
  })

  root.addEventListener('click', async event => {
    const control = event.target.closest('button')
    if (!control) return
    if (control.dataset.evoTab) {
      mode = control.dataset.evoTab
      query = ''
      render()
      if (['trash','activity','backup'].includes(mode)) refresh().catch(()=>{status.textContent=statusError})
      return
    }
    const action = control.dataset.evoAction
    const row = find(control.dataset.id)
    try {
      if (action==='close') dialog.close()
      if (action==='prev' || action==='next') { week = addDays(week, action==='prev'?-7:7); render() }
      if (action==='event-day') { date = control.dataset.id; await edit() }
      if (action==='new' || action==='edit') await edit(row)
      if (action==='reveal') {
        if (revealing.has(row.id)) revealing.delete(row.id)
        else revealing.add(row.id)
        render()
      }
      if (action==='remove') await perform(()=>trashItem(row))
      if (action==='restore') await perform(()=>row.archived?manageRecordTrash(row,true):trashItem(row,true))
      if (action==='purge' && confirm('Apagar este item definitivamente?')) await perform(()=>row.archived?manageRecordTrash(row,false):purgeItem(row))
      if (action==='backup') await perform(async()=>{await backupWorkspace();status.textContent='Backup disponível para hoje.'})
      if (action==='recover' && confirm('Restaurar os registros faltantes desta cópia? Os itens atuais serão preservados.')) {
        await perform(async()=>{
          const result=await restoreWorkspace(control.dataset.id)
          status.textContent=(result.tasks+result.entries+result.planning)+' registro(s) recuperado(s).'
        })
      }
      if (action==='complete') await perform(()=>saveItem(row,{detail:{...row.detail,completedAt:row.detail.completedAt?null:Date.now()}}))
      if (action==='routine') {
        const today = dateKey()
        const dates = new Set(row.detail.checks ?? [])
        if (dates.has(today)) dates.delete(today)
        else dates.add(today)
        await perform(()=>saveItem(row,{detail:{...row.detail,checks:[...dates]}}))
      }
      if (action==='learn') await perform(()=>saveItem(row,{detail:{...row.detail,learned:!row.detail.learned}}))
      if (action==='review') await perform(()=>saveItem(row,{detail:{...row.detail,reviews:(row.detail.reviews??0)+1,lastReviewedAt:Date.now()}}))
      if (action==='image') {
        const file = checked(await client.from('user_files').select().eq('id',row.detail.image).is('discarded_at',null).maybeSingle())
        if (!file) throw new Error('Imagem indisponível na Biblioteca de arquivos.')
        const image = document.createElement('img')
        image.alt = row.title
        image.className = 'evo-image'
        image.src = await signedFile(client,file)
        root.querySelector('[data-evo-preview="'+row.id+'"]')?.replaceChildren(image)
      }
      if (action==='json') download('vyron-planejamento.json',JSON.stringify({format:'vyron-planning-v1',exportedAt:new Date().toISOString(),tasks:getTasks(),items},null,2),'application/json')
      if (action==='print') {
        const sheet=document.createElement('section')
        sheet.className='evo-print'
        const heading=document.createElement('h1')
        heading.textContent='VYRON · Planejamento e tarefas'
        const list=document.createElement('ul')
        for (const item of [...getTasks(),...items]) {
          const row=document.createElement('li')
          row.textContent=[item.title,shortDate(item.due)].filter(Boolean).join(' · ')
          list.append(row)
        }
        sheet.append(heading,list)
        document.body.append(sheet)
        try { window.print() } finally { sheet.remove() }
      }
      if (action==='csv') {
        const entries = [...getTasks().map(task=>({...task,kind:'task'})), ...items]
        download('vyron-planejamento.csv','\ufeff'+[['Tipo','Título','Categoria','Data'],...entries.map(item=>[kindLabels[item.kind],item.title,item.category,item.due])].map(line=>line.map(csvCell).join(';')).join('\r\n'),'text/csv;charset=utf-8')
      }
    } catch(error) { status.textContent = error instanceof Error ? error.message : statusError }
  })

  root.addEventListener('input', event=> {
    if (!event.target.hasAttribute('data-evo-search')) return
    query=event.target.value
    const end=event.target.selectionStart
    render()
    const search=root.querySelector('[data-evo-search]')
    search?.focus()
    search?.setSelectionRange(end,end)
  })
  root.addEventListener('change', event=> {
    const input=event.target
    if (input.hasAttribute('data-evo-month') && input.value) { month=input.value; render() }
    if (input.dataset.evoStep===undefined) return
    const row=find(input.dataset.id)
    const done=new Set(row.detail.done??[])
    const index=Number(input.dataset.evoStep)
    if (input.checked) done.add(index)
    else done.delete(index)
    input.disabled=true
    perform(()=>saveItem(row,{detail:{...row.detail,done:[...done]}})).finally(()=>{input.disabled=false})
  })

  ;(async ()=>{
    try {
      client = await getSupabaseClient()
      if (!client) {
        body.innerHTML = stateText('Entre na conta para sincronizar esta área.') + `<a class="primary" href="${accountLink(route)}">Entrar</a>`
        return
      }
      loaded = true
      await refresh()
      if (requested) { requested=false; await edit() }
    } catch { body.innerHTML=stateText(statusError) }
    finally { body.setAttribute('aria-busy','false') }
  })()
}
