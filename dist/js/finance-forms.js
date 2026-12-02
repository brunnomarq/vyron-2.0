import { dateKey } from './dates.js'
import { readCents } from './finance-model.js'

export const escape = value => String(value ?? '').replace(/[&<>"']/g, character => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[character])

export const labels = {
  account: 'Gerenciar contas', income: 'Nova entrada', expense: 'Nova saída',
  transfer: 'Nova transferência', investment: 'Novo investimento', deposit: 'Novo aporte',
  withdrawal: 'Nova retirada', valuation: 'Atualizar rendimento',
}

export const types = {
  account: 'accounts', income: 'transactions', expense: 'transactions', transfer: 'transfers',
  investment: 'investments', deposit: 'flows', withdrawal: 'flows', valuation: 'performance',
}

const incomes = ['Salário', 'Adiantamentos', 'Renda extra', 'Freelances', 'Recebimentos', 'Reembolsos', 'Outros recebimentos']
const expenses = ['Alimentação', 'Transporte', 'Academia', 'Assinaturas', 'Compras pessoais', 'Contas fixas', 'Lazer', 'Saúde', 'Educação', 'Outros gastos']
const institutions = ['Banco Inter', 'Nubank', 'Santander', 'Itaú', 'Dinheiro em espécie']
const modalities = ['CDB', 'CDI', 'Tesouro Direto', 'LCI', 'LCA', 'Ações', 'Fundos imobiliários', 'Fundos de investimento', 'Poupança', 'Criptomoedas']

const field = (name, label, type = 'text', options = {}) => ({ name, label, type, required: true, ...options })
const notes = field('notes', 'Observações', 'textarea', { required: false, maxlength: 1000 })
const amount = field('amount_cents', 'Valor (R$)', 'money')
const date = field('date', 'Data', 'date')
const reason = label => field('reason', label, 'text', { maxlength: 250 })
const account = (name, label, options) => field(name, label, 'accounts', options)
const investment = field('investment_id', 'Investimento', 'investments')

function movement(type) {
  const income = type === 'income'
  return [
    field('description', 'Descrição', 'text', { maxlength: 160 }), amount,
    field('category', 'Categoria', 'suggest', { choices: income ? incomes : expenses, maxlength: 80 }),
    reason(income ? 'Motivo ou origem do recebimento' : 'Motivo do gasto'), date,
    account('account_id', income ? 'Conta de destino' : 'Conta utilizada'),
    field('method', income ? 'Tipo de recebimento' : 'Forma de pagamento', 'suggest', {
      choices: income ? ['Pix', 'Transferência', 'Dinheiro', 'Depósito'] : ['Pix', 'Débito', 'Crédito', 'Boleto', 'Dinheiro', 'Transferência'],
      maxlength: 80,
    }),
    field('status', 'Status', 'select', { choices: [['settled', income ? 'Recebido' : 'Pago'], ['pending', 'Pendente']] }),
    notes,
  ]
}

export const fields = {
  account: [
    field('name', 'Nome da conta'), field('institution', 'Instituição', 'suggest', { choices: institutions }),
    field('kind', 'Tipo de conta', 'suggest', { choices: ['Conta corrente', 'Conta de pagamento', 'Poupança', 'Carteira', 'Dinheiro em espécie'], maxlength: 60 }),
    field('opening_cents', 'Saldo inicial (R$)', 'money'), field('opening_date', 'Data do saldo inicial', 'date'),
  ],
  income: movement('income'),
  expense: movement('expense'),
  transfer: [
    account('from_account_id', 'Conta de origem'), account('to_account_id', 'Conta de destino'),
    amount, date, reason('Motivo da transferência'), notes,
  ],
  investment: [
    field('name', 'Nome do investimento'), field('institution', 'Instituição', 'suggest', { choices: institutions }),
    field('kind', 'Modalidade', 'suggest', { choices: modalities, maxlength: 80 }),
    field('initial_cents', 'Valor inicialmente investido (R$)', 'money'),
    field('start_date', 'Data do primeiro aporte', 'date'),
    account('source_account_id', 'Conta de origem', { required: false, empty: 'Investimento que eu já possuía' }),
    field('rate_type', 'Tipo de rendimento', 'select', {
      choices: [['none', 'Atualização manual'], ['fixed', 'Taxa anual fixa'], ['index', 'Indexado']],
    }),
    field('rate', 'Taxa (%)', 'rate', { required: false }),
    field('benchmark', 'Índice de referência', 'suggest', { choices: ['CDI', 'IPCA', 'Selic'], maxlength: 80, required: false }),
    field('liquidity', 'Liquidez', 'suggest', { choices: ['Diária', 'No vencimento'], maxlength: 80 }),
    field('maturity_date', 'Vencimento', 'date', { required: false }), notes,
  ],
  deposit: [investment, account('account_id', 'Conta de origem'), amount, date, notes],
  withdrawal: [
    investment, account('account_id', 'Conta de destino'), amount, date,
    field('realized_cents', 'Ganho ou perda realizada (R$)', 'money', { required: false }), notes,
  ],
  valuation: [investment, field('value_cents', 'Saldo ao fim do dia (R$)', 'money'), date, notes],
}

export function options(choices, selected) {
  return choices.map(([value, label]) => '<option value="' + escape(value) + '"' +
    (String(value) === String(selected) ? ' selected' : '') + '>' + escape(label) + '</option>').join('')
}

export function formField(spec, record, data) {
  const { name, label, type, required, choices, maxlength = 100 } = spec
  const inputId = 'fin-' + name
  const fallback = type === 'date' && required ? dateKey() : ''
  const raw = record ? record[name] : fallback
  const value = (type === 'money' && raw != null && raw !== '') ? (Number(raw) / 100).toFixed(2).replace('.', ',') : raw
  const attrs = ' id="' + inputId + '" name="' + name + '"' + (required ? ' required' : '')
  let input
  if (type === 'select' || type === 'accounts' || type === 'investments') {
    const related = type === 'accounts' ? data.accounts : data.investments
    const items = choices ?? [['', spec.empty ?? 'Selecione'], ...related.map(row => [row.id, row.name])]
    input = '<select' + attrs + '>' + options(items, value) + '</select>'
  } else if (type === 'textarea') {
    input = '<textarea' + attrs + ' rows="2" maxlength="' + maxlength + '">' + escape(value) + '</textarea>'
  } else {
    const suggestions = type === 'suggest' ? ' list="' + inputId + '-list"' : ''
    const decimal = type === 'money' || type === 'rate' ? ' inputmode="decimal" placeholder="0,00"' : ''
    input = '<input' + attrs + ' type="' + (type === 'date' ? 'date' : 'text') + '" maxlength="' +
      maxlength + '" value="' + escape(value) + '"' + decimal + suggestions + '>'
    if (suggestions) input += '<datalist id="' + inputId + '-list">' + options(choices.map(choice => [choice, choice])) + '</datalist>'
  }
  return '<div><label for="' + inputId + '">' + escape(label) + (required ? '' : ' <span>opcional</span>') + '</label>' + input + '</div>'
}

export function readForm(form, mode, data, currentId) {
  const raw = new FormData(form)
  const result = {}
  for (const spec of fields[mode]) {
    const value = String(raw.get(spec.name) ?? '').trim()
    if (spec.required && !value) throw new Error('Preencha o campo ' + spec.label + '.')
    if (spec.type === 'money') {
      const cents = value ? readCents(value) : null
      if (value && (!Number.isSafeInteger(cents) || Math.abs(cents) > 999999999999)) throw new Error('Confira o valor de ' + spec.label + '.')
      result[spec.name] = cents
    } else if (spec.type === 'rate') {
      const rate = /^\d+(?:[.,]\d{1,4})?$/.test(value) ? Number(value.replace(',', '.')) : NaN
      if (value && (!Number.isFinite(rate) || rate > 10000)) throw new Error('Informe uma taxa válida.')
      result[spec.name] = value ? rate : null
    } else {
      result[spec.name] = value || (['date', 'accounts', 'investments'].includes(spec.type) ? null : '')
    }
  }

  if (mode === 'income' || mode === 'expense') result.kind = mode
  if (mode === 'deposit' || mode === 'withdrawal') result.kind = mode
  if (result.amount_cents <= 0 && 'amount_cents' in result) throw new Error('O valor deve ser maior que zero.')
  if (mode === 'investment' && result.initial_cents <= 0) throw new Error('O valor inicial deve ser maior que zero.')
  if (mode === 'valuation' && result.value_cents < 0) throw new Error('O saldo atualizado deve ser zero ou positivo.')
  if (mode === 'transfer' && result.from_account_id === result.to_account_id) throw new Error('Escolha contas diferentes.')
  if (mode === 'withdrawal' && result.realized_cents > result.amount_cents) throw new Error('O ganho realizado não pode superar o valor retirado.')

  const operationDate = result.date ?? result.start_date
  const today = dateKey()
  if (operationDate > today && result.status !== 'pending') throw new Error('Operações concluídas precisam ter data de hoje ou anterior.')
  if (result.opening_date > today) throw new Error('Use uma data de abertura até hoje.')
  if (mode === 'investment') {
    if (result.maturity_date && result.maturity_date < result.start_date) throw new Error('O vencimento deve ser igual ou posterior ao primeiro aporte.')
    if (result.rate_type !== 'none' && result.rate == null) throw new Error('Informe a taxa anual ou o percentual do índice.')
    if (result.rate_type === 'index' && !result.benchmark) throw new Error('Informe o índice de referência.')
    if (result.rate_type === 'none') result.rate = null
    const related = [...data.flows, ...data.performance].filter(row => row.investment_id === currentId)
    if (related.some(row => row.date < result.start_date)) throw new Error('Há registros do investimento anteriores à nova data de início.')
  }
  if (result.investment_id) {
    const linked = data.investments.find(row => row.id === result.investment_id)
    if (!linked || operationDate < linked.start_date) throw new Error('Use uma data a partir do primeiro aporte.')
  }
  for (const id of [result.account_id, result.from_account_id, result.to_account_id, result.source_account_id].filter(Boolean)) {
    const linked = data.accounts.find(row => row.id === id)
    if (!linked || operationDate < linked.opening_date) throw new Error('Use uma data a partir da abertura das contas selecionadas.')
  }
  if (mode === 'account' && currentId) {
    const relatedDates = [
      ...data.transactions.filter(row => row.account_id === currentId).map(row => row.date),
      ...data.transfers.filter(row => [row.from_account_id, row.to_account_id].includes(currentId)).map(row => row.date),
      ...data.investments.filter(row => row.source_account_id === currentId).map(row => row.start_date),
      ...data.flows.filter(row => row.account_id === currentId).map(row => row.date),
    ]
    if (relatedDates.some(date => date < result.opening_date)) throw new Error('A nova abertura é posterior a um lançamento desta conta.')
  }
  return result
}
