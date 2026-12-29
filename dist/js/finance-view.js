import { dateKey } from './dates.js'
import { brl, cashBalances, cashSummary, investmentPosition, percent, portfolio, total } from './finance-model.js'
import { escape, options } from './finance-forms.js'

const sections = [['overview', 'Visão geral'], ['cash', 'Lançamentos'], ['investments', 'Investimentos']]
const month = new Intl.DateTimeFormat('pt-BR', { month: 'short', timeZone: 'UTC' })
const monthLabel = value => month.format(new Date(value + '-01T12:00:00Z')).replace('.', '')
const dates = value => value ? value.split('-').reverse().join('/') : '—'
const prettyType = { initial: 'Aporte inicial', income: 'Entrada', expense: 'Saída', transfer: 'Transferência', deposit: 'Aporte', withdrawal: 'Retirada', valuation: 'Atualização de saldo' }

const button = (mode, label, primary = false) => `<button class="${primary ? 'primary' : 'secondary'}" type="button" data-fin-new="${mode}">${label}</button>`
const card = (label, value) => `<div class="fin-metric"><span>${label}</span><strong>${value}</strong></div>`
const metric = (label, cents) => card(label, cents == null ? '—' : brl(cents))
const metrics = cards => '<div class="fin-metrics">' + cards.join('') + '</div>'
const group = (name, body) => `<section class="fin-panel"><h2>${name}</h2>${body}</section>`
const empty = text => `<p class="fin-empty">${text}</p>`
const actions = content => '<div class="fin-actions">' + content.join('') + '</div>'
const edit = (mode, row, label = 'Editar') => `<button class="secondary" type="button" data-fin-edit="${mode}" data-id="${escape(row.id)}">${label}</button>`
const attachment = (kind, row) => '<button class="secondary" type="button" data-fin-attachment="' + kind + '" data-id="' + escape(row.id) + '">Anexos</button>'
const attachmentKind = { income: 'finance', expense: 'finance', transfer: 'transfer' }
const accountName = (data, id) => data.accounts.find(row => row.id === id)?.name ?? '—'
const investmentName = (data, id) => data.investments.find(row => row.id === id)?.name ?? '—'
const eventDate = (a, b) => b.date.localeCompare(a.date)
const periodButton = (key, value) => `data-filter-key="${key}" data-filter-value="${escape(value)}"`

function getPeriod(filters) {
  const through = filters.month
    ? dateKey(new Date(Number(filters.year), Number(filters.month), 0))
    : filters.year + '-12-31'
  const current = through < dateKey() ? through : dateKey()
  const monthStart = current.slice(0, 7) + '-01'
  const previous = new Date(Number(monthStart.slice(0, 4)), Number(monthStart.slice(5, 7)) - 1, 0)
  return { through: current, before: dateKey(previous) }
}

function matchesPeriod(row, filters) {
  return row.date.slice(0, 4) === filters.year && (!filters.month || row.date.slice(5, 7) === filters.month)
}

function chart(rows, emptyText, filterKey) {
  if (!rows.length) return empty(emptyText)
  const scale = Math.max(1, ...rows.map(row => Math.abs(row.value)))
  return '<div class="fin-chart">' + rows.map(row => {
    const buttonAttributes = filterKey ? periodButton(filterKey, row.key) : ''
    const details = `<span>${escape(row.label)}</span><strong>${brl(row.value)}</strong><span class="fin-track" aria-hidden="true"><i class="${row.tone ?? ''}" style="--share:${Math.abs(row.value) / scale * 100}%"></i></span>`
    return buttonAttributes
      ? `<button type="button" class="fin-bar" ${buttonAttributes} title="Filtrar por ${escape(row.label)}">${details}</button>`
      : `<div class="fin-bar">${details}</div>`
  }).join('') + '</div>'
}

function byGroup(rows, key, getAmount) {
  const groups = new Map()
  for (const row of rows) groups.set(row[key], (groups.get(row[key]) ?? 0) + Number(getAmount(row)))
  return [...groups].map(([label, value]) => ({ label, value, key: label })).sort((a, b) => b.value - a.value)
}

function monthSeries(period, rowFactory) {
  const year = Number(period.through.slice(0, 4))
  const index = Number(period.through.slice(5, 7)) - 1
  return Array.from({ length: 6 }, (_, offset) => {
    const end = dateKey(new Date(year, index - 4 + offset, 0))
    const key = end.slice(0, 7)
    return { label: monthLabel(key) + '/' + key.slice(2, 4), key, value: rowFactory(end < period.through ? end : period.through) }
  })
}

function filterSelect(key, label, choices, current) {
  return `<label><span>${label}</span><select data-fin-filter="${key}">${options(choices, current)}</select></label>`
}

function filtersView(data, filters, section) {
  const dates = [...data.transactions, ...data.transfers, ...data.flows, ...data.performance].map(row => row.date)
  const years = [...new Set([filters.year, dateKey().slice(0, 4), ...dates.map(date => date.slice(0, 4)),
    ...data.accounts.map(row => row.opening_date.slice(0, 4)), ...data.investments.map(row => row.start_date.slice(0, 4))])].sort().reverse()
  const months = Array.from({ length: 12 }, (_, index) => {
    const value = String(index + 1).padStart(2, '0')
    return [value, monthLabel('2000-' + value)]
  })
  const categories = [...new Set(data.transactions.map(row => row.category))].sort((a, b) => a.localeCompare(b, 'pt-BR'))
  const base = filterSelect('year', 'Ano', years.map(year => [year, year]), filters.year) +
    filterSelect('month', 'Mês', [['', 'Todos'], ...months], filters.month)
  const extra = section === 'cash'
    ? filterSelect('account', 'Conta', [['', 'Todas'], ...data.accounts.map(row => [row.id, row.name])], filters.account) +
      filterSelect('category', 'Categoria', [['', 'Todas'], ...categories.map(category => [category, category])], filters.category) +
      filterSelect('type', 'Movimentação', [['', 'Todas'], ['income', 'Entradas'], ['expense', 'Saídas'], ['transfer', 'Transferências']], filters.type)
    : ''
  return '<div class="fin-filters">' + base + extra + '</div>'
}

function history(rows, data, investment = false) {
  if (!rows.length) return empty('Nenhuma movimentação encontrada para este período.')
  return '<ul class="fin-ledger">' + rows.map(row => {
    const title = row.description ?? (investment ? investmentName(data, row.investment_id) : 'Transferência')
    const account = row.from_account_id
      ? accountName(data, row.from_account_id) + ' → ' + accountName(data, row.to_account_id)
      : row.account_id ? accountName(data, row.account_id) : ''
    const state = row.status === 'pending' ? 'Pendente' : { income: 'Recebido', expense: 'Pago' }[row.kind]
    const metadata = [dates(row.date), prettyType[row.kind], account, row.category, row.method, state].filter(Boolean).join(' · ')
    const notes = [row.reason, row.notes].filter(Boolean).join(' · ')
    const result = row.realized_cents == null ? '' : ' · Resultado realizado: ' + brl(row.realized_cents)
    return `<li><div><strong>${escape(title)}</strong><small>${escape(metadata)}</small>
      ${notes ? '<small>' + escape(notes) + '</small>' : ''}${result ? '<small>' + escape(result.slice(3)) + '</small>' : ''}</div>
      <div><strong>${brl(row.amount_cents ?? row.value_cents)}</strong>${edit(row.kind === 'initial' ? 'investment' : row.kind, row)}${attachmentKind[row.kind] ? attachment(attachmentKind[row.kind], row) : ''} </div></li>`
  }).join('') + '</ul>'
}

function matchingCash(data, filters, periodOnly) {
  const matchesAccount = row => !filters.account || row.account_id === filters.account
  const transactions = data.transactions.filter(row =>
    (!periodOnly || matchesPeriod(row, filters)) && matchesAccount(row) &&
    (!filters.category || row.category === filters.category) && (!filters.type || row.kind === filters.type))
  const transfers = data.transfers.filter(row =>
    (!periodOnly || matchesPeriod(row, filters)) && !filters.category && (!filters.type || filters.type === 'transfer') &&
    (!filters.account || [row.from_account_id, row.to_account_id].includes(filters.account)))
  return { transactions, transfers }
}

function cashView(data, filters, period) {
  const { transactions, transfers } = matchingCash(data, filters, true)
  const activity = cashSummary(transactions)
  const cash = cashBalances(data, dateKey())
  const available = filters.account ? cash.get(filters.account) : [...cash.values()].reduce((a, b) => a + b, 0)
  const comparison = [{ label: 'Entradas recebidas', value: activity.income, key: 'income' }, { label: 'Saídas pagas', value: activity.expenses, key: 'expense', tone: 'expense' }]
  const costs = byGroup(transactions.filter(row => row.kind === 'expense' && row.status === 'settled'), 'category', row => row.amount_cents)
  const trend = monthSeries(period, end => {
    const values = cashBalances(data, end)
    return filters.account ? values.get(filters.account) : [...values.values()].reduce((sum, balance) => sum + balance, 0)
  })
  const historical = matchingCash(data, filters, false).transactions
  const monthly = monthSeries(period, end => cashSummary(historical.filter(row => row.date.slice(0, 7) === end.slice(0, 7) && row.date <= end)))
    .flatMap(row => [
      { ...row, label: row.label + ' · entradas', value: row.value.income },
      { ...row, label: row.label + ' · saídas', value: row.value.expenses, tone: 'expense' },
    ])
  const accounts = data.accounts.length ? '<ul class="fin-ledger">' + data.accounts.map(row =>
    `<li><div><strong>${escape(row.name)}</strong><small>${escape(row.institution)} · ${escape(row.kind)}</small></div>
    <div><strong>${brl(cash.get(row.id))}</strong>${edit('account', row)}</div></li>`).join('') + '</ul>' : empty('Cadastre uma conta para começar a registrar suas movimentações.')
  return actions([button('income', 'Nova entrada', true), button('expense', 'Nova saída'), button('transfer', 'Nova transferência'), button('account', 'Nova conta')]) +
    metrics([metric('Saldo disponível hoje', available), metric('Entradas recebidas', activity.income), metric('Saídas pagas', activity.expenses),
      metric(filters.month ? 'Saldo do mês' : 'Saldo do ano', activity.savings), metric('Receitas pendentes', activity.pendingIncome), metric('Despesas pendentes', activity.pendingExpenses)]) +
    '<div class="fin-pair">' + group('Entradas × saídas', chart(comparison, '', 'type')) + group('Gastos por categoria', chart(costs, 'Nenhuma despesa paga.', 'category')) +
    group('Evolução do saldo', chart(trend, '', 'period')) + group('Histórico mensal de entradas e saídas', chart(monthly, '', 'period')) + '</div>' +
    group('Movimentações', history([...transactions, ...transfers.map(row => ({ ...row, kind: 'transfer' }))].sort(eventDate), data)) +
    group('Contas financeiras', accounts)
}

function investmentView(data, filters, period) {
  const current = portfolio(data, period.through, period.before)
  const positions = current.positions.filter(row => row.start_date <= period.through)
  const rows = positions.map(row => {
    const buttons = [edit('investment', row), attachment('investment', row), row.rate_type === 'fixed' ? edit('simulation', row, 'Simular rendimento') : '']
    return `<li><div><strong>${escape(row.name)}</strong><small>${escape(row.kind)} · ${escape(row.institution)} · ${escape(row.liquidity)}</small>
      <small>Aportes: ${brl(row.deposits)} · mês: ${brl(row.monthlyGain)} · rentabilidade simples: ${percent(row.rate)}</small>
      <small> ${row.latest ? 'Último saldo informado em ' + dates(row.latest) : 'Saldo calculado pelos movimentos'} · rendimento acumulado: ${brl(row.gain)}</small>
      <small>Ganho realizado informado: ${row.realized == null ? '—' : brl(row.realized)}</small></div>
      <div><strong>${brl(row.value)}</strong>${buttons.join('')}</div></li>`
  })
  const entries = [
    ...data.flows, ...data.performance.map(row => ({ ...row, kind: 'valuation' })),
    ...data.investments.map(row => ({ ...row, kind: 'deposit', date: row.start_date, initial: true,
      amount_cents: row.initial_cents, description: 'Aporte inicial · ' + row.name, account_id: row.source_account_id })),
  ].filter(row => matchesPeriod(row, filters)).sort(eventDate)
  const timeline = monthSeries(period, end => data.investments.reduce((sum, row) => sum + investmentPosition(row, data, end).value, 0))
  return actions([button('investment', 'Novo investimento', true), button('deposit', 'Novo aporte'), button('withdrawal', 'Nova retirada'), button('valuation', 'Atualizar rendimento')]) +
    metrics([metric('Patrimônio investido', current.value), metric('Total de aportes', current.deposits), metric('Total de retiradas', current.withdrawals),
      metric('Rendimento acumulado', current.gain), metric('Rendimento do mês de referência', current.monthlyGain),
      card('Rentabilidade simples', percent(current.rate)), metric('Ganho realizado informado', current.realized)]) +
    '<div class="fin-pair">' + group('Distribuição por instituição', chart(byGroup(positions, 'institution', row => row.value), 'Sem investimentos no período.')) +
    group('Distribuição por modalidade', chart(byGroup(positions, 'kind', row => row.value), 'Sem investimentos no período.')) + '</div>' +
    group('Evolução da carteira', chart(timeline, '', 'period')) +
    group('Carteira', rows.length ? '<ul class="fin-ledger">' + rows.join('') + '</ul>' : empty('Cadastre um investimento para acompanhar sua carteira.')) +
    group('Histórico de investimentos', history(entries.map(row => row.initial ? { ...row, kind: 'initial' } : row), data, true))
}

function overviewView(data, period) {
  const balance = through => [...cashBalances(data, through).values()].reduce((sum, value) => sum + value, 0)
  const cash = balance(period.through)
  const investments = portfolio(data, period.through, period.before)
  const activity = cashSummary(data.transactions.filter(row => row.date > period.before && row.date <= period.through))
  const wealth = monthSeries(period, through => balance(through) +
    data.investments.reduce((sum, row) => sum + investmentPosition(row, data, through).value, 0))
  return metrics([metric('Patrimônio financeiro total', cash + investments.value), metric('Dinheiro nas contas', cash),
    metric('Total investido', investments.value), metric('Receitas do mês de referência', activity.income),
    metric('Despesas do mês de referência', activity.expenses), metric('Rendimentos do mês de referência', investments.monthlyGain)]) +
    group('Evolução patrimonial', chart(wealth, '', 'period'))
}

export function financeView(data, section, filters) {
  const period = getPeriod(filters)
  const bodies = { overview: () => overviewView(data, period), cash: () => cashView(data, filters, period), investments: () => investmentView(data, filters, period) }
  const nav = sections.map(([key, label]) => `<button type="button" class="secondary" data-fin-section="${key}" aria-pressed="${key === section}">${label}</button>`)
  return `<header class="fin-heading"><h1>Finanças</h1><div class="module-actions"><a class="secondary" href="#financeiro?aba=receber">Pendências a Receber</a><a class="secondary" href="#financeiro?aba=cartoes">Cartões de crédito</a><a class="secondary" href="#financeiro?aba=planejamento&amp;secao=recurring">Contas recorrentes e planejamento</a><button type="button" class="secondary" data-fin-refresh>Atualizar dados</button></div></header>` +
    '<nav class="fin-tabs" aria-label="Seções do Financeiro">' + nav.join('') + '</nav>' +
    filtersView(data, filters, section) +
    bodies[section]()
}
