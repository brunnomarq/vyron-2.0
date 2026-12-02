import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cashBalances, cashSummary, investmentPosition, portfolio, readCents, simulateFixed } from '../dist/js/finance-model.js'
import { financeView } from '../dist/js/finance-view.js'

const data = {
  accounts: [
    { id: 'one', opening_date: '2026-10-01', opening_cents: 100000, name: 'Conta principal' },
    { id: 'two', opening_date: '2026-10-01', opening_cents: 0, name: 'Reserva' },
  ],
  transactions: [
    { id: 'income', account_id: 'one', date: '2026-11-03', kind: 'income', status: 'settled', amount_cents: 50000, description: 'Salário' },
    { id: 'expense', account_id: 'one', date: '2026-11-04', kind: 'expense', status: 'settled', amount_cents: 20000, description: '<script>Mercado</script>', category: 'Alimentação' },
    { id: 'pending', account_id: 'one', date: '2026-11-05', kind: 'expense', status: 'pending', amount_cents: 10000, description: 'Academia' },
  ],
  transfers: [{ id: 'transfer', from_account_id: 'one', to_account_id: 'two', amount_cents: 10000, date: '2026-11-06' }],
  investments: [{ id: 'fund', source_account_id: 'one', initial_cents: 20000, start_date: '2026-11-07', rate_type: 'fixed', rate: 10, name: 'CDB' }],
  flows: [
    { id: 'dep', investment_id: 'fund', account_id: 'two', kind: 'deposit', amount_cents: 5000, date: '2026-11-08' },
    { id: 'ret', investment_id: 'fund', account_id: 'two', kind: 'withdrawal', amount_cents: 3000, realized_cents: 500, date: '2026-12-01' },
  ],
  performance: [{ id: 'p', investment_id: 'fund', value_cents: 26000, date: '2026-11-08' }],
}

test('contabiliza centavos e rejeita formatos inválidos', () => {
  assert.equal(readCents('R$ 1.234,56'), 123456)
  assert.equal(readCents('-0,01'), -1)
  assert.ok(Number.isNaN(readCents('1,234')))
})

test('transfere entre contas e carteira sem inflar o saldo ou a economia', () => {
  const balances = cashBalances(data, '2026-12-01')
  assert.deepEqual([...balances.values()], [100000, 8000])
  assert.deepEqual(cashSummary(data.transactions), {
    income: 50000, expenses: 20000, savings: 30000, pendingIncome: 0, pendingExpenses: 10000,
  })
  const investments = portfolio(data, '2026-12-01', '2026-11-30')
  assert.equal(investments.value, 23000)
  assert.equal(investments.monthlyGain, 0)
  assert.equal(investments.realized, 500)
  assert.equal(investments.gain, 1000)
  assert.equal([...balances.values()].reduce((sum, value) => sum + value, 0) + investments.value, 131000)
})

test('inclui o movimento do mesmo dia no saldo manual e calcula o rendimento no mês da avaliação', () => {
  const position = investmentPosition(data.investments[0], data, '2026-11-08')
  assert.equal(position.value, 26000)
  assert.equal(position.deposits, 25000)
  assert.equal(position.rate, 4)
  assert.equal(portfolio(data, '2026-11-30', '2026-10-31').monthlyGain, 1000)
})

test('calcula estimativa prefixada com alíquota opcional', () => {
  assert.deepEqual(simulateFixed(data.investments[0], { days: 365, capitalizations: 12, tax: 20 }), { gross: 22000, net: 21600 })
  assert.deepEqual(simulateFixed(data.investments[0], { days: 365, capitalizations: 365, tax: null }), { gross: 22000, net: null })
})

test('filtra por conta, categoria e período e renderiza descrições como texto', () => {
  const filters = { year: '2026', month: '11', account: 'one', category: 'Alimentação', type: 'expense' }
  const text = financeView(data, 'cash', filters)
  assert.match(text, /&lt;script&gt;Mercado&lt;\/script&gt;/)
  assert.doesNotMatch(text, /<script>|Salário|Academia|data-fin-edit="transfer"/)
  const investments = financeView(data, 'investments', { ...filters, month: '' })
  assert.match(investments, /Aporte inicial/)
  assert.match(investments, /Simular rendimento/)
})
