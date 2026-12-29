import { checked, rows } from './library-data.js?v=9'
import { brl, readCents, total } from './finance-model.js'
import { escape } from './finance-forms.js'
import { dateKey, fromKey } from './dates.js'

const today = () => new Date().toLocaleDateString('sv-SE', {timeZone:'America/Sao_Paulo'})
const format = key => key.split('-').reverse().join('/')
const button = (action,label,id='') => `<button type="button" class="secondary" data-action="${action}" data-id="${escape(id)}">${label}</button>`

export function summarize(records, day, filter='Todos', direction=1) {
  const all = records.map(row => ({...row, status:row.received_on ? 'Recebido' : row.due_on < day ? 'Atrasado' : 'Pendente'}))
  const visible = all.filter(row => filter==='Todos' || filter===row.status)
    .sort((a,b) => direction*a.due_on.localeCompare(b.due_on))
  const sum = predicate => total(all.filter(predicate),'cents')
  return {visible, totals:[
    ['Em aberto',sum(row => !row.received_on)],
    ['Atrasado',sum(row => row.status==='Atrasado')],
    ['Recebido',sum(row => row.received_on)]
  ]}
}

export function values(form,day) {
  const get = key => String(form.get(key) ?? '').trim()
  const party = get('party'), description = get('description'), cents = readCents(get('cents'))
  const due_on = get('due_on'), received_on = get('received_on') || null
  if (!party || !description) throw Error('Informe a pessoa ou empresa e a descrição.')
  if (!Number.isSafeInteger(cents) || cents<1 || cents>999999999999) throw Error('Informe um valor positivo até R$ 9.999.999.999,99.')
  const valid = key => /^[0-9]{4}-\d\d-\d\d$/.test(key) && dateKey(fromKey(key))===key
  if (!valid(due_on) || (form.has('received_on') && (!valid(received_on) || received_on>day)))
    throw Error('Confira as datas. O recebimento não pode ser futuro.')
  return {party,description,cents,due_on,received_on,notes:get('notes')}
}

export function mountReceivables(host,client) {
  const table = () => client.from('vyron_receivables')
  host.innerHTML = `<section class="workspace-module evo-workspace">
    <header class="module-heading"><h1>Pendências a Receber</h1>${button('new','Nova pendência')}</header>
    <p class="module-status" role="status">Carregando pendências…</p>
    <div data-totals></div>
    <div class="module-filters">
      <label>Status<select name="status"><option>Todos</option><option>Pendente</option><option>Atrasado</option><option>Recebido</option></select></label>
      <label>Vencimento<select style="min-width:0" name="order"><option value="1">Mais antigos</option><option value="-1">Mais recentes</option></select></label>
      ${button('refresh','Atualizar dados')}
    </div>
    <div data-list></div>
    <dialog class="workspace-dialog" aria-labelledby="receive-title"><div class="workspace-dialog-body">
      <header class="module-heading"><h2 id="receive-title"></h2>${button('close','Cancelar')}</header>
      <form class="module-form"></form>
    </div></dialog></section>`
  const root = host.firstElementChild
  const find = selector => root.querySelector(selector)
  const dialog = find('dialog'), form = find('form'), feedback = find('.module-status')
  let records = [], saving = false, loading = false

  function render() {
    const {visible,totals} = summarize(records,today(),find('[name=status]').value,Number(find('[name=order]').value))
    find('[data-totals]').innerHTML = `<dl class="evo-stats" style="overflow-wrap:anywhere">${totals.map(([label,value]) =>
      `<div class="module-panel"><dt>${label}</dt><dd>${brl(value)}</dd></div>`).join('')}</dl>
      <p class="evo-muted">Totais de todos os registros. Em aberto inclui os atrasados.</p>`
    find('[data-list]').innerHTML = visible.length ? '<ul class="library-files">'+visible.map(row =>
      `<li class="module-panel" style="overflow-wrap:anywhere"><div>
        <strong>${escape(row.party)}</strong> <span class="pill">${row.status}</span>
        <p>${escape(row.description)}</p><p>Vencimento em ${format(row.due_on)}${row.received_on?' · Recebido em '+format(row.received_on):''}</p>
        ${row.notes?'<p class="evo-muted" style="white-space:pre-wrap">'+escape(row.notes)+'</p>':''}
      </div><div class="module-actions"><strong>${brl(row.cents)}</strong>
        ${row.received_on?'':button('receive','Marcar como recebido',row.id)}
        ${button('edit','Editar',row.id)}${button('delete','Excluir',row.id)}
      </div></li>`).join('')+'</ul>' : '<p class="module-panel">Nenhuma pendência nesta seleção.</p>'
  }

  async function load() {
    if (loading || saving) return
    loading = true
    try {
      records = await rows(() => table().select().order('id'))
      feedback.textContent = ''
      render()
    } catch {
      feedback.textContent = 'Não foi possível atualizar as pendências. Tente novamente.'
    } finally { loading = false }
  }

  root.onchange = event => { if (!dialog.contains(event.target)) render() }
  dialog.oncancel = event => { if (saving) event.preventDefault() }
  root.onclick = event => {
    const target = event.target.closest('[data-action]')
    if (!target || saving) return
    const {action,id} = target.dataset
    if (action==='refresh') return load()
    if (action==='close') return dialog.close()
    if (loading) return
    const row = records.find(item => item.id===id) || {}
    const remove = action==='delete', receive = action==='receive'
    const key = id || crypto.randomUUID()
    find('#receive-title').textContent = remove?'Excluir pendência?':receive?'Marcar como recebido':id?'Editar pendência':'Nova pendência'
    form.innerHTML = (remove || receive ?
      `<p>${escape(row.party)} · ${escape(row.description)} · ${brl(row.cents)}</p>` :
      `<label>Pessoa ou empresa<input name="party" maxlength="160" required value="${escape(row.party)}"></label>
       <label>Descrição<input name="description" maxlength="240" required value="${escape(row.description)}"></label>
       <label>Valor (R$)<input name="cents" inputmode="decimal" placeholder="0,00" required value="${id?(row.cents/100).toFixed(2).replace('.',','):''}"></label>
       <label>Data de vencimento<input name="due_on" type="date" min="0001-01-01" max="9999-12-31" required value="${escape(row.due_on)}"></label>
       <label>Observações<textarea name="notes" maxlength="2000">${escape(row.notes)}</textarea></label>`) +
      (!remove && (receive || row.received_on) ?
        `<label>Data de recebimento<input type="date" name="received_on" required min="0001-01-01" max="${today()}" value="${row.received_on || today()}"></label>`:'') +
      `<p role="alert" class="module-error"></p><button type="submit" class="primary">${remove?'Confirmar exclusão':receive?'Confirmar recebimento':'Salvar'}</button>`
    form.onsubmit = async e => {
      e.preventDefault()
      if (saving) return
      const fields = new FormData(form)
      let payload
      try {
        if (receive) {
          const date = fields.get('received_on')
          if (!date || date>today() || dateKey(fromKey(date))!==date) throw Error('Confira a data de recebimento.')
          payload = {received_on:date}
        } else if (!remove) {
          payload = values(fields,today())
          if (!row.received_on) delete payload.received_on
        }
      } catch (error) { find('[role=alert]').textContent = error.message; return }
      saving = true
      form.querySelector('button').disabled = true
      try {
        const query = remove ? table().delete().eq('id',id) : id ? table().update(payload).eq('id',id) : table().insert({...payload,id:key})
        const result = checked(await query.select().single())
        records = records.filter(item => item.id!==key)
        if (!remove) records.push(result)
        dialog.close()
        render()
        feedback.textContent = remove?'Pendência excluída.':receive?'Recebimento registrado.':'Pendência salva.'
      } catch {
        find('[role=alert]').textContent = 'Não foi possível concluir. Atualize os dados e tente novamente.'
      } finally {
        saving = false
        form.querySelector('button').disabled = false
      }
    }
    dialog.showModal()
  }
  load()
}
