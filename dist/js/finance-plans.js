import { dateKey, fromKey, dayLabel } from './dates.js'
import { brl, cashBalances, cashSummary, portfolio, readCents } from './finance-model.js'
import { fetchFinance } from './finance-data.js?v=8'
import { escapeText as esc } from './views.js?v=14'
import { checked, rows } from './library-data.js?v=9'

const kinds = {
  subscription:['Assinaturas','assinatura','Valor',true],
  card:['Cartões','cartão','Limite',false],
  purchase:['Compras planejadas','compra','Preço estimado',true],
  asset:['Bens e ativos','ativo','Valor',false],
  debt:['Dívidas','dívida','Saldo a pagar',true],
  goal:['Metas financeiras','meta','Valor desejado',true],
  recurring:['Contas recorrentes','conta recorrente','Valor',true],
}
const monthName = date => dayLabel(fromKey(date),{month:'long',year:'numeric'})
const tableName = 'vyron_finance_plans'
const button = (key,label,id='')=>`<button class="secondary" type="button" data-plan-action="${key}" data-id="${id}">${label}</button>`
const select = (key,label,options,value)=>`<label>${label}<select name="${key}">${options.map(([key,label])=>`<option value="${key}" ${value===key?'selected':''}>${label}</option>`).join('')}</select></label>`
const periods = [['month','Mensal'],['quarter','Trimestral'],['year','Anual']]
const money = (key,label,value,required=true)=>`<label>${label}<input name="${key}" inputmode="decimal" value="${esc(value)}" placeholder="0,00" ${required?'required':''}></label>`
const days = (key,label,value)=>`<label>${label}<input name="${key}" type="number" min="1" max="31" required value="${esc(value)}"></label>`
const localDate = value => value ? dayLabel(fromKey(value),{dateStyle:'short'}) : 'Sem vencimento'

function shiftMonth(date, months) {
  const original=fromKey(date)
  const base=new Date(original.getFullYear(),original.getMonth()+months,1,12)
  const last=new Date(base.getFullYear(),base.getMonth()+1,0,12).getDate()
  base.setDate(Math.min(original.getDate(), last))
  return dateKey(base)
}

function nextDue(item, today=dateKey()) {
  if (!item.due) return null
  const step=({month:1,quarter:3,year:12})[item.detail.interval] ?? 1
  let date=item.due, index=0
  while (date<today && index<1200) date=shiftMonth(item.due,++index*step)
  return date
}

function detailsForm(kind,detail={}) {
  if (kind==='subscription' || kind==='recurring') return select('interval','Periodicidade',periods,detail.interval) +
    (kind==='recurring'?select('direction','Tipo',[['expense','Despesa'],['income','Entrada']],detail.direction):'') +
    select('active','Situação',[['yes','Ativa'],['no','Cancelada']],detail.active)
  if (kind==='card') return `<label>Instituição<input name="institution" maxlength="80" value="${esc(detail.institution)}"></label>` +
    days('closing','Dia de fechamento',detail.closing)+days('paymentDay','Dia de vencimento',detail.paymentDay)+money('used','Valor utilizado',detail.used!=null?detail.used/100:'')
  if (kind==='purchase') return select('priority','Prioridade',[['normal','Média'],['high','Alta'],['low','Baixa']],detail.priority) +
    select('acquired','Situação',[['no','Planejada'],['yes','Adquirida']],detail.acquired)
  if (kind==='goal') return money('saved','Valor acumulado',detail.saved!=null?detail.saved/100:'')
  return ''
}

function cardDetails(item) {
  const d=item.detail
  if (item.kind==='card') return `Instituição ${esc(d.institution || '—')} · Fecha dia ${esc(d.closing)} · Vence dia ${esc(d.paymentDay)}<br>Usado ${brl(d.used || 0)} · Disponível ${brl(item.cents-(d.used || 0))}`
  if (item.kind==='subscription' || item.kind==='recurring') {
    if(d.active==='no') return 'Cancelada'
    const date=nextDue(item)
    const paid=date && d.paid?.includes(date)
    return `${d.direction==='income'?'Entrada':'Despesa'} · ${periods.find(([key])=>key===d.interval)?.[1]??'Mensal'} · ${localDate(date)} · ${paid?'Registrada':'Pendente'}`
  }
  if (item.kind==='purchase') return `${({high:'Alta',normal:'Média',low:'Baixa'})[d.priority]??'Média'} · ${d.acquired==='yes'?'Adquirida':'Planejada'} · ${localDate(item.due)}`
  if (item.kind==='goal') return `${brl(d.saved ?? 0)} acumulado · ${localDate(item.due)}`
  return localDate(item.due)
}

function project(initial, monthly, months, annual) {
  const rate=Math.pow(1+annual/100,1/12)-1
  let balance=initial
  for(let month=0;month<months;month++) balance=balance*(1+rate)+monthly
  return Math.round(balance)
}

export function mountFinancePlans(view, client, initial) {
  const root=document.createElement('section')
  root.className='workspace-module evo-workspace'
  root.innerHTML=`<div class="page-heading"><h1>Planejamento financeiro<span>.</span></h1></div>
    <div class="evo-tabs" role="group" aria-label="Planejamento financeiro">
      ${[['net','Patrimônio e relatórios'],...Object.entries(kinds).map(([key,value])=>[key,value[0]]),['simulate','Comparar simulações']].map(([key,label])=>button('tab',label,key)).join('')}
    </div><p class="module-status" role="status"></p><div data-plan-body><p>Carregando…</p></div>
    <dialog class="workspace-dialog"><div class="workspace-dialog-body">
      <div class="module-heading"><h2></h2>${button('close','Fechar')}</div>
      <form class="module-form" data-plan-form></form></div></dialog>`
  view.replaceChildren(root)
  const body=root.querySelector('[data-plan-body]')
  const feedback=root.querySelector('[role=status]')
  const dialog=root.querySelector('dialog')
  const editor=dialog.querySelector('form')
  let mode=Object.hasOwn(kinds,initial) ? initial : 'net', records=[], data, editing, pending=false
  const alertWindow = 7
  function render() {
    if(!root.isConnected || !data) return
    root.querySelectorAll('[data-plan-action=tab]').forEach(tab=>tab.setAttribute('aria-pressed',String(tab.dataset.id===mode)))
    const today=dateKey()
    if(mode==='net'){
      const cash=[...cashBalances(data,today).values()].reduce((sum,amount)=>sum+amount,0)
      const invested=portfolio(data,today,today.slice(0,7)+'-01').value
      const assets=records.filter(item=>item.kind==='asset').reduce((sum,item)=>sum+Number(item.cents),0)
      const debts=records.filter(item=>item.kind==='debt').reduce((sum,item)=>sum+Number(item.cents),0)
      const dueSoon=records.filter(item=>['subscription','recurring'].includes(item.kind) && item.detail.active!=='no')
        .filter(item=>{const due=nextDue(item,today);const days=due?(fromKey(due)-fromKey(today))/86400000:Infinity;return days>=0&&days<=alertWindow&&!item.detail.paid?.includes(due)})
      const months=Array.from({length:6},(_,index)=>shiftMonth(today.slice(0,7)+'-01',-index))
      body.innerHTML=`<dl class="evo-stats">${[['Patrimônio líquido',cash+invested+assets-debts],['Contas',cash],['Investimentos',invested],['Outros ativos',assets],['Dívidas',debts]]
        .map(([label,value])=>`<div class="module-panel"><dt>${label}</dt><dd>${brl(value)}</dd></div>`).join('')}</dl>
        <section class="module-panel evo-card"><h2>Vencimentos nos próximos 7 dias</h2><ul class="evo-mini-list">${dueSoon.map(item=>`<li>${esc(item.title)}<span>${localDate(nextDue(item))} · ${brl(item.cents)}</span></li>`).join('')||'<li>Sem contas pendentes no período.</li>'}</ul></section>
        <section class="module-panel evo-card"><h2>Comparação mensal</h2><div class="evo-table"><table><thead><tr><th>Mês</th><th>Entradas</th><th>Saídas</th></tr></thead>
        <tbody>${months.map(date=>{const totals=cashSummary(data.transactions.filter(item=>item.date?.slice(0,7)===date.slice(0,7)));return `<tr><th>${monthName(date)}</th><td>${brl(totals.income)}</td><td>${brl(totals.expenses)}</td></tr>`}).join('')}</tbody></table></div></section>`
    }else if(mode==='simulate'){
      body.innerHTML=`<section class="module-panel evo-card"><h2>Comparar aportes e juros compostos</h2>
      <form class="module-form" data-scenario>
      ${money('initial','Valor inicial','0')}${money('monthly','Aporte mensal','0')}
      <label>Prazo em meses<input name="duration" required type="number" min="1" max="600" value="12"></label>
      <label>Taxa anual do cenário A (%)<input name="rateA" required type="number" step="0.01" min="-99" max="100" value="5"></label>
      <label>Taxa anual do cenário B (%)<input name="rateB" required type="number" step="0.01" min="-99" max="100" value="8"></label>
      <p>Projeção com aportes no fim do mês, antes de impostos, taxas e inflação. Rendimentos não são garantidos.</p>
      <button class="primary">Calcular cenários</button><p role="status" data-scenario-result></p></form></section>`
    }else{
      const active=records.filter(item=>item.kind===mode)
      body.innerHTML=`<div class="module-heading"><h2>${kinds[mode][0]}</h2>${button('new','Adicionar '+kinds[mode][1])}</div>
        <div class="evo-grid">${active.map(item=>`<article class="module-panel evo-card"><h3>${esc(item.title)}</h3><strong>${brl(item.cents)}</strong><p>${cardDetails(item)}</p>
          ${mode==='goal' && item.cents>0?`<progress value="${Math.min(item.cents,Number(item.detail.saved)||0)}" max="${item.cents}" aria-label="Progresso financeiro"></progress>`:''}
          <div class="module-actions">${button('edit','Editar',item.id)}${button('delete','Excluir',item.id)}
          ${['subscription','recurring'].includes(mode)&&item.detail.active!=='no'&&item.due?button('pay',item.detail.paid?.includes(nextDue(item))?'Desmarcar pagamento':'Marcar pagamento',item.id):''}
          </div></article>`).join('') || '<p class="module-panel">Nenhum registro cadastrado.</p>'}</div>`
    }
  }
  async function refresh() {
    ;[records,data]=await Promise.all([rows(()=>client.from(tableName).select().order('id')),fetchFinance(client)])
    render()
  }
  function edit(item) {
    editing=item
    const config=kinds[mode]
    const detail=item?.detail
    editor.innerHTML=`<label>Nome<input name="title" maxlength="120" required value="${esc(item?.title)}"></label>
      ${money('amount',config[2],item?item.cents/100:'')}
      ${config[3]?`<label>${mode==='subscription'||mode==='recurring'?'Primeiro vencimento':'Prazo'}<input name="due" type="date" value="${esc(item?.due)}" ${['subscription','recurring'].includes(mode)?'required':''}></label>`:''}
      ${detailsForm(mode,detail)}<p role="status"></p><button class="primary">Salvar</button>`
    dialog.querySelector('h2').textContent=(item?'Editar ':'Adicionar ')+config[1]
    dialog.showModal()
  }
  function nonNegative(input) {
    const amount=readCents(String(input ?? ''))
    if(!Number.isSafeInteger(amount)||amount<0||amount>9999999999999)throw new Error('Informe um valor válido, sem sinal negativo.')
    return amount
  }
  root.addEventListener('submit', async event=>{
    event.preventDefault()
    const form=event.target
    const values=Object.fromEntries(new FormData(form))
    if(form.hasAttribute('data-scenario')){
      const result=form.querySelector('[data-scenario-result]')
      try{
        const initial=nonNegative(values.initial), monthly=nonNegative(values.monthly)
        const a=project(initial,monthly,Number(values.duration),Number(values.rateA)),b=project(initial,monthly,Number(values.duration),Number(values.rateB))
        if(!Number.isSafeInteger(a)||!Number.isSafeInteger(b))throw new Error('Reduza o prazo ou a taxa para comparar estes cenários.')
        result.textContent='Cenário A '+brl(a)+' · Cenário B '+brl(b)+' · Total aportado '+brl(initial+monthly*Number(values.duration))
      }catch(error){result.textContent=error.message}
      return
    }
    if(pending)return
    pending=true
    const submit=form.querySelector('button')
    submit.disabled=true
    try{
      const {title,amount,due,...detail}=values
      if(!title.trim())throw new Error('Informe o nome.')
      if('used' in detail)detail.used=nonNegative(detail.used)
      if('saved' in detail)detail.saved=nonNegative(detail.saved)
      if(editing?.detail.paid)detail.paid=editing.detail.paid
      const row={title:title.trim(),cents:nonNegative(amount),due:due||null,detail}
      const query=editing?client.from(tableName).update(row).eq('id',editing.id).eq('updated_at',editing.updated_at):client.from(tableName).insert({...row,kind:mode})
      checked(await query.select('id').single())
      dialog.close()
      await refresh()
      feedback.textContent='Registro salvo.'
    }catch(error){const message=error instanceof Error?error.message:'Não foi possível salvar. Confira a conexão e o bloqueio do Financeiro.'; (dialog.open?form.querySelector('[role=status]'):feedback).textContent=message}
    finally{pending=false;submit.disabled=false}
  })
  root.addEventListener('click',async event=>{
    const control=event.target.closest('[data-plan-action]')
    if(!control)return
    const {planAction,id}=control.dataset
    const record=records.find(item=>item.id===id)
    if(planAction==='tab'){mode=id;render()}
    if(planAction==='close')dialog.close()
    if(planAction==='new'||planAction==='edit')edit(record)
    if(!record||!['pay','delete'].includes(planAction)||pending)return
    if(planAction==='delete'&&!confirm('Excluir este registro do planejamento financeiro?'))return
    control.disabled=true
    pending=true
    try{
      if(planAction==='delete')checked(await client.from(tableName).delete().eq('id',id).eq('updated_at',record.updated_at).select('id').single())
      else{
        const date=nextDue(record),paid=new Set(record.detail.paid??[])
        if(paid.has(date))paid.delete(date)
        else paid.add(date)
        checked(await client.from(tableName).update({detail:{...record.detail,paid:[...paid]}}).eq('id',id).eq('updated_at',record.updated_at).select('id').single())
      }
      await refresh()
    }catch{feedback.textContent='Não foi possível atualizar. Confira a conexão e o bloqueio do Financeiro.'}
    finally{pending=false;control.disabled=false}
  })
  refresh().catch(()=>{body.textContent='Não foi possível carregar o planejamento financeiro.'})
}
