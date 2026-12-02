export function dateKey(date = new Date()) {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

export function fromKey(key) {
  return new Date(`${key}T12:00:00`)
}

export function addDays(date, amount) {
  const result = new Date(date)
  result.setDate(result.getDate() + amount)
  return result
}

export function weekStart(date) {
  return addDays(date, -((date.getDay() + 6) % 7))
}

export function dayLabel(date, options) {
  return date.toLocaleDateString('pt-BR', options)
}

export function agendaDays(date, period) {
  if (period === 'day') return [date]
  if (period === 'week') {
    const start = weekStart(date)
    return Array.from({ length: 7 }, (_, index) => addDays(start, index))
  }
  const year = date.getFullYear()
  const month = date.getMonth()
  const last = new Date(year, month + 1, 0).getDate()
  return Array.from({ length: last }, (_, index) => new Date(year, month, index + 1, 12))
}

export function moveAgenda(date, period, amount) {
  if (period === 'month') return new Date(date.getFullYear(), date.getMonth() + amount, 1, 12)
  return addDays(date, period === 'week' ? amount * 7 : amount)
}
