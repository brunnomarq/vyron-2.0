import { getSupabaseClient } from './auth-client.js?v=9'
import { checked } from './library-data.js?v=9'
import { mountFinance } from './finance.js?v=9'
import { mountFinancePlans } from './finance-plans.js?v=14'

export const pinStatus = async client => checked(await client.rpc('vyron_finance_pin_status'))

const pinField = (name,title) => `<label>${title}<input name="${name}" type="password" inputmode="numeric"
  pattern="[0-9]{4}" minlength="4" maxlength="4" required autocomplete="off"></label>`
const timeOptions = [5,15,30,60]

function pinForm(body,client,status,{change=false,done}) {
  const editing = change && status.configured
  const setting = change || !status.configured
  body.innerHTML = `<section class="module-panel evo-card">
    <h2>${setting?'Configurar PIN financeiro':'Financeiro bloqueado'}</h2>
    <form class="module-form">
      ${!setting || editing ? pinField('prior','PIN atual') : ''}
      ${setting ? pinField('next','Novo PIN de quatro dígitos') + pinField('confirm','Confirme o novo PIN') : ''}
      ${setting ? '<label>Tempo até bloquear <select name="minutes">' + timeOptions.map(minutes=>`<option value="${minutes}" ${status.timeout_minutes===minutes?'selected':''}>${minutes} min</option>`).join('') + '</select></label>' : ''}
      <p role="status"></p><button class="primary">${setting?'Salvar PIN':'Desbloquear'}</button>
    </form></section>`
  const form = body.querySelector('form')
  const information = form.querySelector('[role=status]')
  form.addEventListener('submit', async event=>{
    event.preventDefault()
    const values = new FormData(form)
    if (setting && values.get('next')!==values.get('confirm')) {
      information.textContent = 'Os dois PINs precisam ser iguais.'
      return
    }
    const button = form.querySelector('button')
    button.disabled = true
    information.textContent = ''
    try {
      const result = checked(await client.rpc('vyron_finance_pin_submit',{
        prior_pin:values.get('prior'),new_pin:values.get('next'),minutes:setting?Number(values.get('minutes')):15,
      }))
      form.reset()
      if (result.state==='open') done(result)
      else information.textContent = ({
        blocked:'Muitas tentativas. Tente novamente em 15 minutos.',incorrect:'PIN incorreto.',
        invalid:'Use quatro dígitos e selecione um tempo de bloqueio.',setup:'Reabra o Financeiro para cadastrar um PIN.',
      })[result.state] ?? 'Não foi possível confirmar o PIN.'
    } catch { information.textContent = 'Não foi possível confirmar o PIN. Confira a conexão.' }
    finally { button.disabled = false }
  })
}

export function mountProtectedFinance(view) {
  const wrapper=document.createElement('div')
  wrapper.className='finance-shell workspace-module'
  wrapper.innerHTML='<div data-pin-controls></div><div data-finance-private><p>Verificando proteção do Financeiro…</p></div>'
  view.replaceChildren(wrapper)
  const top=wrapper.querySelector('[data-pin-controls]')
  const body=wrapper.querySelector('[data-finance-private]')
  let endTimer, client, checkRequest=0, open=false
  let watcher
  function dispose() { clearTimeout(endTimer); watcher?.disconnect();window.removeEventListener('focus',verify) }

  async function verify() {
    if (!wrapper.isConnected) {dispose();return}
    const version=++checkRequest
    try {
      client ??= await getSupabaseClient()
      if (!client) {
        body.textContent='Entre na conta para acessar o Financeiro.'
        return
      }
      const state=await pinStatus(client)
      if (version!==checkRequest || !wrapper.isConnected) return
      if (state.expires_at) reveal(state.expires_at)
      else {
        if (!open && body.querySelector('form')) return
        open=false
        top.replaceChildren()
        pinForm(body,client,state,{done:result=>reveal(result.expires_at)})
      }
    } catch {
      open=false
      top.replaceChildren()
      body.textContent='Não foi possível verificar o PIN. Reabra o Financeiro e tente novamente.'
    }
  }

  function reveal(expiration) {
    if (!wrapper.isConnected) return
    clearTimeout(endTimer)
    const remaining=Date.parse(expiration)-Date.now()
    if (remaining<=0) {verify();return}
    endTimer=setTimeout(()=>{
      open=false
      body.replaceChildren()
      top.replaceChildren()
      verify()
    },remaining)
    if (open) return
    open=true
    top.innerHTML='<div class="module-actions"><button class="secondary" type="button" data-lock-finance>Bloquear Financeiro</button><button class="secondary" type="button" data-change-finance-pin>Alterar PIN</button><button class="secondary" type="button" data-toggle-plans>Planejamento financeiro</button></div>'
    mountFinance(body)
    top.querySelector('[data-change-finance-pin]').addEventListener('click',()=>{
      const dialog=document.createElement('dialog')
      dialog.className='workspace-dialog'
      dialog.setAttribute('aria-label','Alterar PIN financeiro')
      dialog.innerHTML='<div class="workspace-dialog-body"><button class="secondary" type="button">Fechar</button><div data-pin-form></div></div>'
      top.append(dialog)
      dialog.querySelector('button').addEventListener('click',()=>dialog.close())
      dialog.addEventListener('close',()=>dialog.remove(),{once:true})
      dialog.showModal()
      mountPinSettings(dialog.querySelector('[data-pin-form]'),client,result=>reveal(result.expires_at))
    })
    const toolbar=top.querySelector('[data-toggle-plans]')
    let plans=false
    toolbar.addEventListener('click',()=>{
      plans=!plans
      toolbar.textContent=plans?'Voltar ao Financeiro':'Planejamento financeiro'
      if (plans) mountFinancePlans(body,client)
      else mountFinance(body)
    })
    top.querySelector('[data-lock-finance]').addEventListener('click',async()=>{
      ++checkRequest
      open=false
      body.replaceChildren()
      top.replaceChildren()
      try { checked(await client.rpc('vyron_finance_pin_lock')); await verify() }
      catch {body.textContent='Bloqueio local ativado. A sessão do banco se encerrará no tempo configurado.'}
    })
  }
  watcher=new MutationObserver(()=>{if(!wrapper.isConnected)dispose()})
  watcher.observe(view,{childList:true})
  window.addEventListener('focus',verify)
  verify()
}

async function mountPinSettings(panel,client,renew) {
  try {
    async function show(saved = false) {
      const state=await pinStatus(client)
      if (!panel.isConnected) return
      pinForm(panel,client,state,{ change:true, done:result => {
        renew(result)
        show(true).catch(()=>{
          panel.textContent='PIN atualizado. Reabra o Financeiro para consultar o tempo de bloqueio.'
        })
      } })
      if (saved) panel.querySelector('[role=status]').textContent='PIN atualizado.'
    }
    await show()
  } catch { if(panel.isConnected)panel.textContent='Não foi possível carregar a configuração do PIN financeiro.' }
}
