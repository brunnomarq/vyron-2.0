import { checked, rows } from './library-data.js?v=9'
import { brl, readCents } from './finance-model.js'
import { escape } from './finance-forms.js'
import { dateKey, dayLabel, fromKey } from './dates.js'
import { billDueDate, cardOverview, firstBillMonth, purchaseSchedule } from './cards-model.js?v=18'

const planTable = 'vyron_finance_plans'
const purchaseTable = 'vyron_card_purchases'
const billTable = 'vyron_card_bills'
const money = (name,label,value) => `<label>${label}<input name="${name}" inputmode="decimal" placeholder="0,00" value="${escape(value ?? '')}" required></label>`
const action = (name,label,id='') => `<button class="secondary" type="button" data-card-action="${name}" data-id="${escape(id)}">${label}</button>`
const when = date => dayLabel(fromKey(date),{dateStyle:'short'})
const moneyInput = cents => cents == null ? '' : (Number(cents)/100).toFixed(2).replace('.',',')
const today = () => dateKey()

function amount(form, field, min=0) {
  const cents = readCents(String(form.get(field) ?? ''))
  if (!Number.isSafeInteger(cents) || cents<min || cents>999999999999) throw new Error('Confira os valores informados.')
  return cents
}

export function mountCards(view, client) {
  const root=document.createElement('section')
  root.className='workspace-module evo-workspace'
  root.innerHTML=`<header class="module-heading"><h1>Cartões de crédito</h1>${action('new-card','Cadastrar cartão')}</header>
    <p class="module-status" role="status"></p><div class="workspace-module" data-cards-body aria-busy="true"><p>Carregando cartões…</p></div>
    <dialog class="workspace-dialog" aria-labelledby="card-editor-heading"><div class="workspace-dialog-body">
      <header class="module-heading"><h2 id="card-editor-heading"></h2>${action('close','Fechar')}</header>
      <form class="module-form"></form></div></dialog>`
  view.replaceChildren(root)
  const content=root.querySelector('[data-cards-body]')
  const status=root.querySelector('.module-status')
  const dialog=root.querySelector('dialog')
  const form=dialog.querySelector('form')
  const report=(message='',error=false)=>{
    status.textContent=message
    status.classList.toggle('module-error',error)
  }
  let cards=[],purchases=[],bills=[],selected,month=today().slice(0,7)+'-01',editing,draftId,busy=false,showArchived=false
  const current=()=>cards.find(card=>card.id===selected)
  const cardPurchases=()=>purchases.filter(purchase=>purchase.card_id===selected)
  const cardBills=()=>bills.filter(bill=>bill.card_id===selected)
  const message=error=>error?.message || 'Não foi possível concluir a operação. Tente novamente.'
  const zeroAmount='R$ 0,00'

  async function load(cardId=selected) {
    const available = rows(()=>client.from(planTable).select().eq('kind','card').order('title').order('id'))
    const savedCards = await available
    if (!root.isConnected) return
    cards=savedCards
    selected=cards.some(item=>item.id===cardId)?cardId:(cards.find(item=>!item.detail?.archived) ?? cards[0])?.id
    if (selected) {
      const id=selected
      const [newPurchases,newBills]=await Promise.all([
        rows(()=>client.from(purchaseTable).select().eq('card_id',id).order('id')),
        rows(()=>client.from(billTable).select().eq('card_id',id).order('bill_month')),
      ])
      if (id!==selected || !root.isConnected) return
      purchases=newPurchases
      bills=newBills
    }
    render()
  }

  function render() {
    if (!root.isConnected) return
    const card=current()
    const choices=cards.filter(item=>showArchived||item.id===selected||!item.detail?.archived)
    if (!card) {
      content.innerHTML='<p class="module-panel">Cadastre um cartão para acompanhar suas compras e faturas.</p>'
      return
    }
    const d=card.detail ?? {}
    const overview=cardOverview(card,cardPurchases(),cardBills(),month)
    const due=billDueDate(month,card)
    const state=overview.paid ? 'Paga em '+when(overview.paid.paid_on) : overview.invoice===0 ? 'Sem compras' : due<today() ? 'Vencida' : 'Em aberto'
    const rows=overview.lines.map(line=>{
      const purchase=line.purchase
      const locked=purchaseSchedule(purchase).some(item=>overview.paidMonths.has(item.month))
      return `<li class="module-panel">
        <div><strong>${escape(purchase.description)}</strong><small>${when(purchase.purchased_on)}
          ${purchase.category?' · '+escape(purchase.category):''} · Parcela ${line.number}/${purchase.installments}</small></div>
        <div class="module-actions"><strong>${brl(line.cents)}</strong>
          ${locked?'':action('edit-purchase','Editar',purchase.id)+action('delete-purchase','Excluir',purchase.id)}</div>
      </li>`
    }).join('')
    content.innerHTML=`<div class="module-filters card-filters">
      <label>Cartão <select data-card-picker>${choices.map(item=>`<option value="${item.id}" ${item.id===selected?'selected':''}>${escape(item.title)}${item.detail?.archived?' (arquivado)':''}</option>`).join('')}</select></label>
      <label>Mês da fatura <input type="month" data-card-month value="${month.slice(0,7)}"></label>
      ${cards.some(item=>item.detail?.archived)?`<label class="evo-checkbox"><input type="checkbox" data-show-archived ${showArchived?'checked':''}> Mostrar arquivados</label>`:''}
    </div>
    <section class="module-panel evo-card">
      <header><h2>${escape(card.title)}</h2><span class="pill">${state}</span></header>
      <p class="evo-muted">${d.institution?escape(d.institution)+' · ':''}Fecha no dia ${escape(d.closing || '—')} · Vence em ${when(due)}</p>
      <dl class="evo-stats">${[['Fatura do mês',overview.invoice],['Limite disponível',overview.available],['Parcelas futuras',overview.upcoming],['Limite total',Number(card.cents)]].map(([label,value])=>`<div class="module-panel"><dt>${label}</dt><dd>${value ? brl(value) : zeroAmount}</dd></div>`).join('')}</dl>
      ${overview.outside?`<p class="evo-muted">Uso anterior informado no cadastro: ${brl(overview.outside)}.</p>`:''}
      <div class="module-actions">
        ${d.archived?'':action('new-purchase','Registrar compra')}
        ${action('edit-card','Editar cartão')}${action('archive',d.archived?'Reativar cartão':'Arquivar cartão')}
        ${overview.paid?action('reopen','Reabrir fatura'):overview.invoice>0?action('pay','Marcar fatura como paga'):''}
      </div>
    </section><section class="module-panel evo-card"><h2>Compras na fatura</h2>
      ${rows?'<ul class="library-files">'+rows+'</ul>':'<p class="evo-muted">Nenhuma compra para este mês.</p>'}
    </section>`
  }

  function editCard(card) {
    const d=card?.detail ?? {}
    editing=card
    draftId=crypto.randomUUID()
    form.dataset.mode='card'
    dialog.querySelector('h2').textContent=card?'Editar cartão':'Cadastrar cartão'
    form.innerHTML=`<label>Nome do cartão <input name="title" required maxlength="120" value="${escape(card?.title)}"></label>
      <label>Instituição <input name="institution" maxlength="80" value="${escape(d.institution)}"></label>
      ${money('limit','Limite total',moneyInput(card?.cents))}
      <label>Dia de fechamento <input name="closing" type="number" min="1" max="31" required value="${escape(d.closing)}"></label>
      <label>Dia de vencimento <input name="paymentDay" type="number" min="1" max="31" required value="${escape(d.paymentDay)}"></label>
      ${money('previous','Uso anterior fora das faturas do VYRON',moneyInput(d.used ?? 0))}
      <p class="evo-muted">Informe apenas o nome e os dados da fatura. O dia do fechamento entra na fatura vigente.</p>
      <p role="status"></p><button class="primary">Salvar cartão</button>`
    dialog.showModal()
  }

  function editPurchase(purchase) {
    editing=purchase
    draftId=purchase?.id ?? crypto.randomUUID()
    form.dataset.mode='purchase'
    dialog.querySelector('h2').textContent=purchase?'Editar compra':'Registrar compra'
    form.innerHTML=`<label>Descrição <input name="description" required maxlength="160" value="${escape(purchase?.description)}"></label>
      <label>Data da compra <input name="purchased_on" type="date" required value="${purchase?.purchased_on ?? today()}"></label>
      ${money('amount','Valor total da compra',moneyInput(purchase?.cents))}
      <label>Parcelas <input name="installments" type="number" min="1" max="48" required value="${purchase?.installments ?? 1}"></label>
      <label>Categoria <input name="category" maxlength="80" value="${escape(purchase?.category)}"></label>
      <label>Primeira fatura <input name="first_month" type="month" value="${purchase?.first_bill_month.slice(0,7) ?? ''}"></label>
      <p class="evo-muted">Se deixar o mês em branco, o VYRON calcula pela data da compra e pelo fechamento.</p>
      <p role="status"></p><button class="primary">Salvar compra</button>`
    dialog.showModal()
  }

  async function execute(operation, success) {
    if (busy) return
    busy=true
    report()
    try {
      await operation()
      await load()
      if (success) report(success)
    } catch (error) {report(message(error),true)}
    finally {busy=false}
  }

  form.addEventListener('submit',async event=>{
    event.preventDefault()
    if (busy) return
    busy=true
    const submit=form.querySelector('button')
    submit.disabled=true
    try {
      const values=new FormData(form)
      if (form.dataset.mode==='card') {
        const title=values.get('title').trim()
        if (!title) throw new Error('Informe o nome do cartão.')
        const detail={...editing?.detail,institution:values.get('institution').trim(),
          closing:Number(values.get('closing')),paymentDay:Number(values.get('paymentDay')),used:amount(values,'previous')}
        const fields={title,cents:amount(values,'limit',1),detail}
        const query = editing
          ? client.from(planTable).update(fields).eq('id',editing.id).eq('kind','card').eq('updated_at',editing.updated_at)
          : client.from(planTable).insert({...fields,id:draftId,kind:'card'})
        selected=checked(await query.select('id').single()).id
      } else {
        const card=current()
        const description=values.get('description').trim()
        if (!description) throw new Error('Informe a descrição da compra.')
        const cents=amount(values,'amount',1)
        const installments=Number(values.get('installments'))
        if (!Number.isInteger(installments) || installments<1 || installments>48 || installments>cents) throw new Error('Informe entre 1 e 48 parcelas de pelo menos R$ 0,01.')
        const purchased_on=values.get('purchased_on')
        const manual=values.get('first_month')
        const first_bill_month=manual ? manual+'-01' : firstBillMonth(purchased_on,Number(card.detail?.closing)||1,Number(card.detail?.paymentDay)||1)
        const fields={description,purchased_on,first_bill_month,cents,installments,category:values.get('category').trim()}
        const query=editing
          ? client.from(purchaseTable).update(fields).eq('id',editing.id).eq('card_id',card.id).eq('updated_at',editing.updated_at)
          : client.from(purchaseTable).insert({...fields,id:draftId,card_id:card.id})
        checked(await query.select('id').single())
        month=first_bill_month
      }
      dialog.close()
      await load()
      report(form.dataset.mode==='card'?'Cartão salvo.':'Compra registrada na fatura.')
    } catch(error) {
      if (dialog.open) form.querySelector('[role=status]').textContent=message(error)
      else report(message(error),true)
    } finally {busy=false;submit.disabled=false}
  })

  root.addEventListener('change',async event=>{
    const item=event.target
    if (item.matches('[data-card-picker]') && !busy) {
      busy=true
      try {await load(item.value);report()}
      catch(error) {report(message(error),true)}
      finally {busy=false}
    }
    if (item.matches('[data-card-month]') && item.value) {month=item.value+'-01';render()}
    if (item.matches('[data-show-archived]')) {showArchived=item.checked;render()}
  })
  root.addEventListener('click',async event=>{
    const button=event.target.closest('[data-card-action]')
    if(!button || busy)return
    const card=current()
    const purchase=purchases.find(item=>item.id===button.dataset.id)
    switch(button.dataset.cardAction) {
      case 'new-card': editCard(); break
      case 'edit-card': editCard(card); break
      case 'new-purchase': editPurchase(); break
      case 'edit-purchase': if(purchase)editPurchase(purchase); break
      case 'close': dialog.close(); break
      case 'archive':
        await execute(async()=>{
          checked(await client.from(planTable).update({detail:{...card.detail,archived:!card.detail?.archived}})
            .eq('id',card.id).eq('kind','card').eq('updated_at',card.updated_at).select('id').single())
        },card.detail?.archived?'Cartão reativado.':'Cartão arquivado. O histórico continua disponível.')
        break
      case 'pay':
        await execute(async()=>checked(await client.from(billTable).insert({card_id:card.id,bill_month:month,paid_on:today()})),'Fatura marcada como paga.')
        break
      case 'reopen':
        await execute(async()=>checked(await client.from(billTable).delete().eq('card_id',card.id).eq('bill_month',month)),'Fatura reaberta.')
        break
      case 'delete-purchase':
        if(purchase && confirm('Excluir esta compra e suas parcelas do cartão?')) {
          await execute(async()=>checked(await client.from(purchaseTable).delete()
            .eq('id',purchase.id).eq('card_id',card.id).eq('updated_at',purchase.updated_at).select('id').single()),'Compra excluída.')
        }
    }
  })

  load().catch(error=>{
    content.textContent='Não foi possível carregar os cartões.'
    report(message(error),true)
  }).finally(()=>content.setAttribute('aria-busy','false'))
}
