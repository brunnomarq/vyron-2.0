import { addDays, agendaDays, dateKey, dayLabel, fromKey } from './dates.js'
import { icon } from './icons.js'

export const priorities = { low: 'Baixa', normal: 'Média', high: 'Alta' }

export function escapeText(value) {
  return String(value ?? '').replace(/[&<>"']/g, character => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character])
}

export function taskList(tasks, empty, today, compact = false) {
  if (!tasks.length) return empty
  return `<ul class="task-list">${tasks.map(task => {
    const due = task.due ? dayLabel(fromKey(task.due), { day: '2-digit', month: 'short', year: 'numeric' }) : 'Sem prazo'
    const overdue = !task.completedAt && task.due && task.due < today
    const title = escapeText(task.title)
    return `<li class="task-row">
      <button class="task-check ${task.completedAt ? 'checked' : ''}" data-complete="${task.id}" aria-label="${task.completedAt ? 'Reabrir' : 'Concluir'} ${title}" type="button">${task.completedAt ? icon('check') : ''}</button>
      <div class="task-info">
        <strong class="${task.completedAt ? 'struck' : ''}">${title}</strong>
        ${!compact && task.description ? `<p class="task-description">${escapeText(task.description)}</p>` : ''}
        <div class="task-meta"><span class="${overdue ? 'overdue' : ''}">${overdue ? 'Atrasada · ' : ''}${due}</span>${task.category ? `<span>${escapeText(task.category)}</span>` : ''}</div>
      </div>
      <span class="priority ${task.priority}">${priorities[task.priority]}</span>
      <button class="icon-button" type="button" data-edit="${task.id}" aria-label="Editar ${title}">${icon('edit')}</button>
    </li>`
  }).join('')}</ul>`
}

function emptyState(symbol, title, message, action = '') {
  return `<div class="empty"><span class="empty-icon">${icon(symbol)}</span><strong>${title}</strong><p>${message}</p>${action}</div>`
}

function metric(symbol, color, label, value, detail) {
  return `<article class="panel metric"><span class="metric-icon ${color}">${icon(symbol)}</span><span class="metric-label">${label}</span><strong>${value}</strong><small>${detail}</small></article>`
}

function productivity(tasks, today) {
  const days = Array.from({ length: 7 }, (_, i) => addDays(today, i - 6))
  const counts = days.map(day => tasks.filter(task => task.completedAt && dateKey(new Date(task.completedAt)) === dateKey(day)).length)
  const max = Math.max(4, 2 * Math.ceil(Math.max(...counts) / 2))
  return `<div class="chart">
    <div class="chart-scale" aria-hidden="true"><span>${max}</span><span>${Math.round(max / 2)}</span><span>0</span></div>
    <ol class="chart-grid" aria-label="Tarefas concluídas por dia">${days.map((day, i) => {
      const dayName = dayLabel(day, { weekday: 'short' }).replace('.', '')
      const label = `${dayLabel(day, { day: 'numeric', month: 'long' })}: ${counts[i]} concluídas`
      return `<li aria-label="${label}" title="${label}"><span class="chart-bar ${i === 6 ? 'current' : ''}" style="--height:${counts[i] / max * 100}%"></span><span class="chart-day">${dayName}</span></li>`
    }).join('')}</ol>
  </div>`
}

export function dashboard(tasks, name, now, items = [], layout = '1111') {
  const today = dateKey(now)
  const open = tasks.filter(task => !task.completedAt)
  const due = open.filter(task => task.due === today)
  const completed = tasks.length - open.length
  const rate = tasks.length ? Math.round(100 * completed / tasks.length) : 0
  const upcoming = open.filter(task => task.due).sort((a, b) => a.due.localeCompare(b.due)).slice(0, 4)
  const hour = now.getHours()
  const greeting = hour < 12 ? 'Bom dia' : hour < 18 ? 'Boa tarde' : 'Boa noite'
  return `
    <section class="hero" aria-labelledby="greeting">
      <div class="hero-art" aria-hidden="true"><i class="orbit first"></i><i class="orbit second"></i><i class="orbit third"></i><i class="planet"></i><i class="planet-shine"></i><i class="satellite"></i></div>
      <div class="hero-content">
        <div class="hero-date">${icon('calendar')} ${dayLabel(now, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</div>
        <h1 id="greeting">${greeting}${name ? `, ${escapeText(name)}` : ''}<span>.</span></h1>
        <p>Organize. Evolua. Conquiste.</p>
        <div class="module-actions"><a class="hero-link secondary" href="#agenda">${icon('calendar')} Abrir agenda</a><a class="hero-link secondary" href="#tarefas?aba=planejamento">Planejar semana</a></div>
      </div>
    </section>
    <section class="overview" aria-labelledby="overview-title">
      <h2 id="overview-title">Visão geral</h2>
      <div class="metrics">
        ${metric('tasks', 'blue', 'Pendentes', open.length, 'Tarefas em aberto')}
        ${metric('done', 'green', 'Concluídas', completed, 'Tarefas finalizadas')}
        ${metric('clock', 'amber', 'Para hoje', due.length, 'Pendências com prazo hoje')}
        ${metric('pulse', 'purple', 'Taxa de conclusão', rate + '%', 'Do total de tarefas')}
      </div>
    </section>
    <div class="dashboard-panels">
      <section class="panel widget">
        <div class="widget-head"><div><h2>Produtividade</h2><p>Tarefas concluídas por dia</p></div><span class="pill">Últimos 7 dias</span></div>
        ${productivity(tasks, now)}
      </section>
      <section class="panel widget">
        <div class="widget-head"><div><h2>Prazos</h2><p>Tarefas pendentes com data definida</p></div><a class="text-link" href="#tarefas">Ver tarefas</a></div>
        ${taskList(upcoming, emptyState('calendar', 'Nenhum prazo pendente', 'Adicione um prazo para acompanhar suas próximas entregas.', '<button class="text-link" data-create type="button">Criar tarefa</button>'), today, true)}
      </section>
    </div>
    <div class="dashboard-panels evo-dashboard">
      <section class="panel widget" ${layout[0]==='1'?'':'hidden'}><div class="widget-head"><h2>Metas em andamento</h2><a class="text-link" href="#tarefas?aba=planejamento&secao=goal">Ver metas</a></div>
      ${dashboardItems(items.filter(item=>item.kind==='goal' && !item.detail.completedAt),'Nenhuma meta em andamento.')}</section>
      <section class="panel widget" ${layout[1]==='1'?'':'hidden'}><div class="widget-head"><h2>Próximos compromissos</h2><a class="text-link" href="#agenda">Ver agenda</a></div>
      ${dashboardItems(items.filter(item=>item.kind==='event' && item.due>=today),'Nenhum compromisso futuro.')}</section>
      <section class="panel widget" ${layout[2]==='1'?'':'hidden'}><div class="widget-head"><h2>Rotinas</h2><a class="text-link" href="#tarefas?aba=planejamento&secao=routine">Ver rotinas</a></div>
      ${dashboardItems(items.filter(item=>item.kind==='routine'),'Nenhuma rotina cadastrada.')}</section>
      <section class="panel widget" ${layout[3]==='1'?'':'hidden'}><div class="widget-head"><h2>Patrimônio</h2><a class="text-link" href="#financeiro">Abrir Financeiro</a></div>
      <p class="evo-muted">Consulte o patrimônio e os investimentos no Financeiro.</p></section>
    </div>`
}

function dashboardItems(items, empty) {
  return items.length ? '<ul class="evo-mini-list">' + items.slice().sort((a,b)=>(a.due??'9999').localeCompare(b.due??'9999')).slice(0,4)
    .map(item=>`<li><strong>${escapeText(item.title)}</strong>${item.due ? '<small>' + dayLabel(fromKey(item.due),{dateStyle:'short'}) + '</small>' : ''}</li>`).join('') + '</ul>' :
    `<p class="evo-muted">${empty}</p>`
}

export function tasksView(status, query) {
  return `<div class="page-heading"><h1>Tarefas<span>.</span></h1><p>Organize suas pendências e acompanhe suas entregas.</p></div>
    <section class="panel collection" aria-label="Lista de tarefas">
      <div class="collection-controls">
        <div class="segments" role="group" aria-label="Situação">
          ${[['all', 'Todas'], ['open', 'Pendentes'], ['done', 'Concluídas']].map(([value, label]) => `<button type="button" data-status="${value}" aria-pressed="${status === value}">${label}</button>`).join('')}
        </div>
        <label class="search">${icon('search')}<input type="search" id="task-search" aria-label="Buscar tarefas" placeholder="Buscar tarefas" value="${escapeText(query)}"></label>
      </div>
      <div id="results"></div>
    </section>`
}

export function taskResults(tasks, status, query, today) {
  const search = query.trim().toLocaleLowerCase('pt-BR')
  const filtered = tasks.filter(task => {
    if (status === 'done' && !task.completedAt) return false
    if (status === 'open' && task.completedAt) return false
    return [task.title, task.category, task.description].some(value => value.toLocaleLowerCase('pt-BR').includes(search))
  }).sort((a, b) => Number(Boolean(a.completedAt)) - Number(Boolean(b.completedAt))
    || (a.due || '9999-12-31').localeCompare(b.due || '9999-12-31')
    || b.createdAt - a.createdAt)
  const empty = tasks.length || search
    ? emptyState('search', 'Nenhuma tarefa encontrada', 'Experimente mudar o filtro ou o termo da busca.')
    : emptyState('tasks', 'Sua lista está vazia', 'Crie uma tarefa para começar a organizar seu dia.', '<button class="primary" data-create type="button">Criar tarefa</button>')
  return taskList(filtered, empty, today)
}

export function agenda(tasks, cursor, period, selected, now, items = []) {
  const days = agendaDays(cursor, period)
  const today = dateKey(now)
  const scheduled = tasks.filter(task => task.due === selected)
  const dated = items.filter(item=>['goal','event'].includes(item.kind) && item.due)
  const planned = dated.filter(item=>item.due===selected)
  const plannedCounts = new Map()
  for (const item of dated) plannedCounts.set(item.due,(plannedCounts.get(item.due)??0)+1)
  const label = period === 'month' ? dayLabel(cursor, { month: 'long', year: 'numeric' }) : period === 'week'
    ? `${dayLabel(days[0], { day: 'numeric', month: 'short' })} a ${dayLabel(days[6], { day: 'numeric', month: 'short', year: 'numeric' })}`
    : dayLabel(cursor, { day: 'numeric', month: 'long', year: 'numeric' })
  const padding = period === 'month' ? (days[0].getDay() + 6) % 7 : 0
  const counts = new Map()
  for (const task of tasks) {
    if (task.due) counts.set(task.due, (counts.get(task.due) ?? 0) + 1)
  }
  return `<div class="page-heading"><h1>Agenda<span>.</span></h1><p>Consulte seus prazos por dia, semana ou mês.</p></div>
    <section class="panel collection">
      <div class="collection-controls">
        <div class="segments" role="group" aria-label="Período da agenda">
          ${[['day', 'Dia'], ['week', 'Semana'], ['month', 'Mês']].map(([value, text]) => `<button type="button" data-period="${value}" aria-pressed="${period === value}">${text}</button>`).join('')}
        </div>
        <button type="button" class="secondary" data-today>Hoje</button>
      </div>
      <div class="date-controls">
        <button type="button" class="icon-button" data-move="-1" aria-label="Período anterior">${icon('left')}</button>
        <h2>${label}</h2>
        <button type="button" class="icon-button" data-move="1" aria-label="Próximo período">${icon('right')}</button>
      </div>
      ${period !== 'day' ? `<div class="calendar weekdays" aria-hidden="true">${['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'].map(day => `<span>${day}</span>`).join('')}</div>
      <div class="calendar">${'<span></span>'.repeat(padding)}${days.map(day => {
        const key = dateKey(day)
        const count = counts.get(key) ?? 0
        const plannedCount = plannedCounts.get(key) ?? 0
        return `<button class="calendar-day ${key === today ? 'today' : ''}" type="button" data-date="${key}" aria-pressed="${key === selected}" aria-label="${dayLabel(day, { day: 'numeric', month: 'long' })}, ${count} tarefas${plannedCount ? ', '+plannedCount+' metas ou compromissos' : ''}"><span>${day.getDate()}</span>${count ? `<small>${count}</small>` : ''}${plannedCount ? '<i class="evo-event-dot" aria-hidden="true"></i>' : ''}</button>`
      }).join('')}</div>` : ''}
    </section>
    <section class="panel collection agenda-detail">
      <div class="collection-controls"><h2>${dayLabel(fromKey(selected), { weekday: 'long', day: 'numeric', month: 'long' })}</h2><div class="module-actions"><button type="button" class="secondary" data-create="${selected}">${icon('plus')} Agendar tarefa</button><a class="secondary" href="#tarefas?aba=planejamento&secao=event&data=${selected}&novo=1">Novo compromisso</a></div></div>
      ${taskList(scheduled, emptyState('calendar', 'Sem tarefas', 'Nenhuma tarefa agendada para esta data.'), today)}
      ${planned.length ? '<ul class="evo-mini-list">' + planned.map(item=>`<li><strong>${escapeText(item.title)}</strong><small>${item.kind==='goal'?'Meta':'Compromisso'}${item.detail.time?' · '+escapeText(item.detail.time):''}</small></li>`).join('') + '</ul>' : ''}
    </section>`
}
