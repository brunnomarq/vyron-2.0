import { agendaDays, addDays, dateKey, dayLabel, fromKey } from './dates.js'

export const kindLabels = {
  column: 'Coluna', event: 'Compromisso', goal: 'Meta', quick_note: 'Nota rápida',
  routine: 'Rotina', timer: 'Sessão de foco', vision: 'Painel visual', course: 'Curso',
  flashcard: 'Flashcard', book: 'Livro', track: 'Trilha', knowledge: 'Página de conhecimento', task: 'Tarefa', finance: 'Financeiro',
}

const weekdays = ['domingo','segunda','terça','quarta','quinta','sexta','sábado']
export const hourMinute = minutes => Math.floor(minutes / 60) + ' h ' + (minutes % 60) + ' min'
export const shortDate = value => value ? dayLabel(fromKey(value), { dateStyle: 'short' }) : ''
export const percent = (done, total) => total ? Math.min(100, Math.round(100 * done / total)) : 0
export const listLines = value => value.split(/\r?\n/).map(line => line.trim()).filter(Boolean)
export const matches = (value, query) => String(value ?? '').normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase()
  .includes(String(query).trim().normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase())

export function routineScheduled(item, date) {
  return item.detail.days === 'daily' || item.detail.days === weekdays[date.getDay()]
}

export function stepsProgress(detail) {
  return percent((detail.done ?? []).length, (detail.steps ?? []).length)
}

export function routineStreak(item, now = new Date()) {
  const checks = new Set(item.detail.checks ?? [])
  const interval = item.detail.days === 'daily' ? 1 : 7
  let day = now
  while (!routineScheduled(item,day)) {
    day = addDays(day,-1)
    if (Math.round((now-day)/86400000)>7) return 0
  }
  if (dateKey(day) === dateKey(now) && !checks.has(dateKey(day))) day=addDays(day,-interval)
  let streak=0
  while (checks.has(dateKey(day))) {
    streak++
    day=addDays(day,-interval)
  }
  return streak
}

export function weeklySummary(tasks, items, now = new Date()) {
  return agendaDays(now, 'week').map(day => {
    const key = dateKey(day)
    return {
      date: key,
      tasks: tasks.filter(task => task.due === key),
      items: items.filter(item => item.due === key && ['event','goal'].includes(item.kind)),
      routines: items.filter(item => item.kind === 'routine' && routineScheduled(item, day)),
    }
  })
}

export function monthSummary(tasks, items, month) {
  const completed = value => value && dateKey(new Date(value)).startsWith(month)
  return {
    tasks: tasks.filter(task => completed(task.completedAt)).length,
    goals: items.filter(item => item.kind === 'goal' && completed(item.detail.completedAt)).length,
    routines: items.filter(item => item.kind === 'routine')
      .reduce((sum, item) => sum + (item.detail.checks ?? []).filter(day => day.startsWith(month)).length, 0),
    minutes: items.filter(item => item.kind === 'timer' && item.due?.startsWith(month))
      .reduce((sum, item) => sum + (Number(item.detail.minutes) || 0), 0),
  }
}

export function achievements(tasks, items) {
  const completed = tasks.filter(task => task.completedAt).sort((a,b) => a.completedAt - b.completedAt)
  const xp = completed.length * 5
  const reached = items.filter(item => item.kind === 'goal' && item.detail.completedAt)
    .sort((a,b) => a.detail.completedAt - b.detail.completedAt)
  const badges = [
    { title: 'Primeira tarefa concluída', date: completed[0]?.completedAt },
    { title: 'Cinco tarefas concluídas', date: completed[4]?.completedAt },
    { title: 'Primeira meta alcançada', date: reached[0]?.detail.completedAt },
  ]
  return { xp, level: 1 + Math.floor(xp / 50), badges: badges.filter(badge => badge.date) }
}

export function upcoming(tasks, items, now = new Date()) {
  const start = dateKey(now)
  const end = dateKey(addDays(now, 7))
  return [
    ...tasks.filter(task => !task.completedAt).map(task => ({ ...task, kind: 'task' })),
    ...items.filter(item => item.kind === 'event' || item.kind === 'goal' && !item.detail.completedAt),
  ].filter(item => item.due >= start && item.due <= end).sort((a,b) => a.due.localeCompare(b.due))
}
