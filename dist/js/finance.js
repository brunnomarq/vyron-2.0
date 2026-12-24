import { getSupabaseClient, loginUrl } from './auth-client.js?v=9'
import { openAttachments } from './library.js?v=9'
import { dateKey } from './dates.js'
import { countAccountLinks, financeError, fetchFinance, removeFinance, saveFinance } from './finance-data.js?v=8'
import { escape, fields, formField, labels, readForm, types } from './finance-forms.js'
import { brl, simulateFixed } from './finance-model.js'
import { financeView } from './finance-view.js?v=18'

export function mountFinance(view) {
  const root = document.createElement('div')
  root.className = 'finance'
  root.innerHTML = `<p class="fin-feedback" role="status"></p><div class="fin-content" aria-busy="true"><p>Carregando seu financeiro…</p></div>
    <dialog class="fin-dialog" aria-labelledby="fin-modal-title"></dialog>`
  view.replaceChildren(root)
  const content = root.querySelector('.fin-content')
  const feedback = root.querySelector('.fin-feedback')
  const dialog = root.querySelector('dialog')
  const today = dateKey()
  const filters = { year: today.slice(0, 4), month: today.slice(5, 7), account: '', category: '', type: '' }
  let section = 'overview'
  let client
  let data
  let loading = false
  let saving = false

  function report(message, error = false) {
    feedback.textContent = message
    feedback.classList.toggle('fin-error', error)
  }

  function render() {
    if (!root.isConnected || !data) return
    content.innerHTML = financeView(data, section, filters)
  }

  async function load() {
    if (loading) return
    loading = true
    content.setAttribute('aria-busy', 'true')
    const refresh = content.querySelector('[data-fin-refresh]')
    if (refresh) refresh.disabled = true
    try {
      client ??= await getSupabaseClient()
      if (!client) {
        content.innerHTML = '<h1>Financeiro</h1><p>Entre com uma conta vinculada ao Supabase para usar o Financeiro.</p>'
        const link = document.createElement('a')
        link.className = 'primary'
        link.href = loginUrl({ route: '#financeiro' })
        link.textContent = 'Ir para o login'
        content.append(link)
        return
      }
      data = await fetchFinance(client)
      render()
    } catch (error) {
      report(financeError(error), true)
      if (!data) content.innerHTML = '<h1>Financeiro</h1><button type="button" class="secondary" data-fin-refresh>Tentar novamente</button>'
    } finally {
      loading = false
      content.setAttribute('aria-busy', 'false')
      if (refresh) refresh.disabled = false
    }
  }

  function modal(title, body) {
    dialog.innerHTML = `<div class="fin-dialog-body"><header><h2 id="fin-modal-title">${escape(title)}</h2>
      <button class="secondary" type="button" data-fin-close>Fechar</button></header>${body}</div>`
    dialog.showModal()
  }

  function formMessage(form, text) {
    form.querySelector('[data-fin-form-error]').textContent = text
  }

  function openEditor(mode, record, trigger) {
    if (mode === 'simulation') {
      openSimulation(record)
      return
    }
    const requiresAccount = ['income', 'expense', 'transfer', 'deposit', 'withdrawal'].includes(mode)
    const requiresInvestment = ['deposit', 'withdrawal', 'valuation'].includes(mode)
    if ((requiresAccount && !data.accounts.length) || (mode === 'transfer' && data.accounts.length < 2)) {
      report(mode === 'transfer' ? 'Cadastre duas contas para fazer uma transferência.' : 'Cadastre uma conta para continuar.', true)
      if (mode !== 'transfer') openEditor('account', null, trigger)
      return
    }
    if (requiresInvestment && !data.investments.length) {
      report('Cadastre um investimento para continuar.', true)
      openEditor('investment', null, trigger)
      return
    }

    const id = record?.id ?? crypto.randomUUID()
    const note = mode === 'valuation'
      ? 'Inclua no saldo todos os movimentos feitos nesta data.'
      : mode === 'investment' ? 'Selecione a conta de origem para descontar o primeiro aporte do saldo disponível.' : ''
    const title = record ? 'Editar ' + ({ account: 'conta', income: 'entrada', expense: 'saída', transfer: 'transferência',
      investment: 'investimento', deposit: 'aporte', withdrawal: 'retirada', valuation: 'saldo informado' }[mode])
      : mode === 'account' ? 'Nova conta' : labels[mode]
    modal(title, `<form><div class="fin-fields">${fields[mode].map(field => formField(field, record, data)).join('')}</div>
      ${note ? '<p>' + note + '</p>' : ''}<p class="fin-error" role="alert" data-fin-form-error></p>
      <div class="fin-actions"><button class="primary" type="submit">Salvar</button>
      ${record ? '<button class="secondary" type="button" data-fin-delete>Excluir</button>' : ''}</div></form>`)

    const form = dialog.querySelector('form')
    const update = async (submitter, operation, message) => {
      saving = true
      const buttons = [...dialog.querySelectorAll('button')]
      buttons.forEach(button => { button.disabled = true })
      const previous = submitter.textContent
      submitter.textContent = 'Aguarde…'
      formMessage(form, '')
      try {
        await operation()
        dialog.close()
        report(message)
        await load()
      } catch (error) {
        formMessage(form, financeError(error))
      } finally {
        saving = false
        buttons.forEach(button => { button.disabled = false })
        submitter.textContent = previous
      }
    }
    form.addEventListener('submit', event => {
      event.preventDefault()
      if (saving) return
      update(event.submitter ?? form.querySelector('[type="submit"]'), () => {
        const values = readForm(form, mode, data, record?.id)
        return saveFinance(client, types[mode], values, id, Boolean(record))
      }, 'Registro salvo no Supabase.')
    })
    const remove = form.querySelector('[data-fin-delete]')
    remove?.addEventListener('click', () => {
      if (saving) return
      openDelete(mode, record, trigger)
    })
  }

  function openDelete(mode, record, trigger) {
    dialog.close()
    const blocked = mode === 'account' && countAccountLinks(data, record.id) > 0
    const title = mode === 'investment' ? 'Excluir investimento?' : mode === 'account' ? 'Excluir conta?' : 'Excluir registro?'
    let message = 'A exclusão altera o histórico e pode recalcular os saldos.'
    if (blocked) {
      message = 'Esta conta tem movimentações vinculadas. Mova ou remova receitas, despesas, transferências e operações de investimento que usam esta conta antes de excluí-la.'
    } else if (mode === 'investment') {
      message = 'A exclusão de <strong>' + escape(record.name) + '</strong> também apaga seus aportes, retiradas e avaliações. Os saldos serão recalculados.'
    }
    modal(title, '<p>' + message + '</p><p class="fin-error" role="alert" data-fin-form-error></p>' +
      '<div class="fin-actions"><button class="secondary" type="button" data-fin-cancel>Voltar</button>' +
      (blocked ? '' : '<button class="primary" type="button" data-fin-confirm>Confirmar exclusão</button>') + '</div>')
    dialog.querySelector('[data-fin-cancel]').addEventListener('click', () => {
      dialog.close()
      openEditor(mode, record, trigger)
    })
    dialog.querySelector('[data-fin-confirm]')?.addEventListener('click', async event => {
      const button = event.currentTarget
      const buttons = [...dialog.querySelectorAll('button')]
      buttons.forEach(element => { element.disabled = true })
      button.textContent = 'Excluindo…'
      saving = true
      try {
        await removeFinance(client, types[mode], record.id)
        dialog.close()
        report(mode === 'investment' ? 'Investimento e histórico excluídos.' : 'Registro excluído.')
        await load()
      } catch (error) {
        formMessage(dialog, financeError(error, mode))
      } finally {
        saving = false
        buttons.forEach(element => { element.disabled = false })
        button.textContent = 'Confirmar exclusão'
      }
    })
  }

  function openSimulation(record) {
    modal('Simular rendimento', `<p>Taxa anual efetiva de ${escape(record.rate)}%. A simulação considera o valor inicial de ${brl(record.initial_cents)} sem novos aportes.</p>
      <form><div class="fin-fields">
      <div><label for="fin-days">Prazo em dias</label><input id="fin-days" name="days" type="number" min="1" max="36500" value="365" required></div>
      <div><label for="fin-capitalization">Capitalização</label><select id="fin-capitalization" name="capitalizations"><option value="12">Mensal</option><option value="365">Diária</option><option value="1">Anual</option></select></div>
      <div><label for="fin-tax">Alíquota total sobre o ganho (%) <span>opcional</span></label><input id="fin-tax" name="tax" type="number" min="0" max="100" step="0.01"></div>
      </div><p>Conversão de taxa efetiva com base de 365 dias. Informe a alíquota aplicável para estimar o valor líquido.</p>
      <button class="primary" type="submit">Calcular estimativa</button><p role="status" data-fin-result></p></form>`)
    const form = dialog.querySelector('form')
    form.addEventListener('submit', event => {
      event.preventDefault()
      const result = form.querySelector('[data-fin-result]')
      try {
        const values = new FormData(form)
        const { gross, net } = simulateFixed(record, {
          days: Number(values.get('days')), capitalizations: Number(values.get('capitalizations')),
          tax: values.get('tax') === '' ? null : Number(values.get('tax')),
        })
        result.textContent = 'Bruto estimado: ' + brl(gross) + (net == null ? '.' : ' · Líquido estimado: ' + brl(net) + '.')
      } catch (error) {
        result.textContent = financeError(error)
      }
    })
  }

  root.addEventListener('click', event => {
    const button = event.target.closest('button')
    if (!button) return
    const action = button.dataset
    if ('finClose' in action) dialog.close()
    if ('finRefresh' in action) {
      report('')
      load()
    }
    if (action.finSection) {
      section = action.finSection
      report('')
      render()
      content.querySelector('[data-fin-section="' + section + '"]')?.focus()
    }
    if (action.finAttachment) openAttachments(action.finAttachment, action.id)
    if (action.finNew) openEditor(action.finNew, null, button)
    if (action.finEdit) {
      const key = action.finEdit === 'simulation' ? 'investments' : types[action.finEdit]
      const record = data[key].find(row => row.id === action.id)
      if (record) openEditor(action.finEdit, record, button)
    }
    if (action.filterKey === 'period') {
      [filters.year, filters.month] = action.filterValue.split('-')
      render()
      content.querySelector('[data-fin-filter="month"]')?.focus()
    } else if (action.filterKey) {
      filters[action.filterKey] = action.filterValue
      render()
      content.querySelector('[data-fin-filter="' + action.filterKey + '"]')?.focus()
    }
  })
  root.addEventListener('change', event => {
    const filter = event.target.dataset.finFilter
    if (filter) {
      filters[filter] = event.target.value
      render()
      content.querySelector('[data-fin-filter="' + filter + '"]')?.focus()
    }
  })
  dialog.addEventListener('cancel', event => {
    if (saving) event.preventDefault()
  })
  load()
}
