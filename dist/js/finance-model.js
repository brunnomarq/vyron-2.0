const currency = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })
const percentage = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 })
export const brl = cents => currency.format(cents / 100)
export const percent = value => value == null ? '—' : percentage.format(value) + '%'
export const total = (rows, field) => rows.reduce((sum, row) => sum + Number(row[field]), 0)

export function readCents(text) {
  const value = text.trim().replace(/^R\$\s*/, '')
  const brazilian = /^-?(?:\d+|\d{1,3}(?:\.\d{3})+),\d{1,2}$/
  const plain = /^-?\d+(?:\.\d{1,2})?$/
  if (!brazilian.test(value) && !plain.test(value)) return NaN
  const decimal = value.includes(',') ? value.replaceAll('.', '').replace(',', '.') : value
  const [whole, fraction = ''] = decimal.replace(/^-/, '').split('.')
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, '0'))
  return (decimal.startsWith('-') ? -1 : 1) * cents
}

export function cashBalances(data, through) {
  const balances = new Map(data.accounts.map(account => [
    account.id, account.opening_date <= through ? Number(account.opening_cents) : 0,
  ]))
  const adjust = (account, cents) => balances.set(account, balances.get(account) + Number(cents))
  for (const row of data.transactions) {
    if (row.date <= through && row.status === 'settled') {
      adjust(row.account_id, row.kind === 'income' ? row.amount_cents : -row.amount_cents)
    }
  }
  for (const row of data.transfers) {
    if (row.date > through) continue
    adjust(row.from_account_id, -row.amount_cents)
    adjust(row.to_account_id, row.amount_cents)
  }
  for (const investment of data.investments) {
    if (investment.start_date <= through && investment.source_account_id) {
      adjust(investment.source_account_id, -investment.initial_cents)
    }
  }
  for (const row of data.flows) {
    if (row.date <= through) adjust(row.account_id, row.kind === 'deposit' ? -row.amount_cents : row.amount_cents)
  }
  return balances
}

export function cashSummary(transactions) {
  const amount = (kind, status) => total(transactions.filter(row => row.kind === kind && row.status === status), 'amount_cents')
  const income = amount('income', 'settled')
  const expenses = amount('expense', 'settled')
  return {
    income, expenses, savings: income - expenses,
    pendingIncome: amount('income', 'pending'), pendingExpenses: amount('expense', 'pending'),
  }
}

export function investmentPosition(investment, data, through) {
  const started = investment.start_date <= through
  const flows = data.flows.filter(row => row.investment_id === investment.id && row.date <= through)
  const snapshots = data.performance.filter(row => row.investment_id === investment.id && row.date <= through)
  const latest = snapshots.sort((a, b) => b.date.localeCompare(a.date))[0]
  const initial = started ? Number(investment.initial_cents) : 0
  const signedAmount = row => row.kind === 'deposit' ? Number(row.amount_cents) : -Number(row.amount_cents)
  const deposits = initial + total(flows.filter(row => row.kind === 'deposit'), 'amount_cents')
  const withdrawals = total(flows.filter(row => row.kind === 'withdrawal'), 'amount_cents')
  const base = latest ? Number(latest.value_cents) : initial
  const remainingFlows = latest ? flows.filter(row => row.date > latest.date) : flows
  const dailyFlows = new Map()
  for (const flow of remainingFlows) dailyFlows.set(flow.date, (dailyFlows.get(flow.date) ?? 0) + signedAmount(flow))
  const value = [...dailyFlows].sort(([a], [b]) => a.localeCompare(b))
    .reduce((balance, [, movement]) => Math.max(0, balance + movement), base)
  const realizedRows = flows.filter(row => row.realized_cents != null)
  const gain = value - deposits + withdrawals
  return {
    value, deposits, withdrawals, gain, latest: latest?.date,
    realized: realizedRows.length ? total(realizedRows, 'realized_cents') : null,
    realizedCount: realizedRows.length,
    rate: deposits ? gain / deposits * 100 : null,
  }
}

export function portfolio(data, through, before) {
  const positions = data.investments.map(investment => {
    const position = investmentPosition(investment, data, through)
    const previous = investmentPosition(investment, data, before)
    return { ...investment, ...position, monthlyGain: position.gain - previous.gain }
  })
  const value = total(positions, 'value')
  const deposits = total(positions, 'deposits')
  const gain = total(positions, 'gain')
  return {
    positions, value, deposits, gain,
    rate: deposits ? gain / deposits * 100 : null,
    withdrawals: total(positions, 'withdrawals'),
    monthlyGain: total(positions, 'monthlyGain'),
    realized: positions.some(row => row.realized != null) ? total(positions, 'realized') : null,
  }
}

export function simulateFixed(investment, { days, capitalizations, tax }) {
  const capital = Number(investment.initial_cents)
  const annual = Number(investment.rate) / 100
  const effective = Math.pow(1 + annual, 1 / capitalizations) - 1
  const gross = Math.round(capital * Math.pow(1 + effective, days * capitalizations / 365))
  if (!Number.isSafeInteger(gross)) throw new Error('A taxa e o prazo resultam em um valor acima do limite da simulação.')
  return { gross, net: tax == null ? null : gross - Math.round((gross - capital) * tax / 100) }
}
