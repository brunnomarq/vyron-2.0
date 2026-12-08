import { getSupabaseClient } from './auth-client.js?v=9'
import { checked, rows } from './library-data.js?v=9'
import { escapeText as esc } from './views.js?v=14'
import { kindLabels, matches } from './evolution-model.js?v=14'

const targets = {
  goal:'#planejamento?aba=goal', event:'#planejamento?aba=event', quick_note:'#rapidas',
  course:'#conhecimento?aba=course', book:'#conhecimento?aba=book', track:'#conhecimento?aba=track',
  knowledge:'#conhecimento?aba=knowledge', vision:'#evolucao?aba=vision',
  task:'#tarefas', notes:'#notas', study:'#estudos', journal:'#diario', file:'#arquivos',
  finance:'#financeiro',
}

export function useGlobalSearch(dialog, context) {
  const input = dialog.querySelector('input')
  const results = dialog.querySelector('[data-search-results]')
  let sources = []
  let request = 0
  let incomplete = false
  let financialSources = []
  let financialExpiry = 0
  let financialTimer
  function render() {
    const query = input.value.trim()
    const financial = financialExpiry > Date.now() ? financialSources : []
    const entries = [...context.tasks().map(task=>({...task,kind:'task'})), ...context.items(), ...sources, ...financial]
      .filter(item=>targets[item.kind] && [item.title,item.category,item.body,item.description,item.detail?.notes].some(value=>matches(value,query))).slice(0,30)
    results.innerHTML = query ? entries.map(item=>`<li><a href="${targets[item.kind]}"><strong>${esc(item.title)}</strong>
      <span>${kindLabels[item.kind] ?? ({ notes:'Nota', study:'Estudo', journal:'Diário',file:'Arquivo',finance:'Financeiro' })[item.kind]}</span></a></li>`).join('')
      || '<li>Nenhum resultado.</li>' : ''
    if (incomplete) results.insertAdjacentHTML('beforeend','<li>Algumas fontes ainda não puderam ser carregadas.</li>')
  }
  async function open() {
    if (dialog.open) return
    financialSources = []
    financialExpiry = 0
    clearTimeout(financialTimer)
    render()
    dialog.showModal()
    input.focus()
    const version = ++request
    results.setAttribute('aria-busy','true')
    try {
      const client = await getSupabaseClient()
      if (!client) return
      const sourcesResult = await Promise.allSettled([
        rows(()=>client.from('personal_entries').select('id,kind,title,body').order('id')),
        rows(()=>client.from('user_files').select('id,file_name,category').eq('state','ready').is('discarded_at',null).order('id'))
          .then(files=>files.map(file=>({...file,kind:'file',title:file.file_name}))),
        context.refresh(),
        (async () => {
          const pin = checked(await client.rpc('vyron_finance_pin_status'))
          if (!pin?.expires_at) return []
          const expires = Date.parse(pin.expires_at)
          const tables = [['vyron_finance_plans','title'],['investments','name']]
          const results = await Promise.all(tables.map(([table,column])=>
            rows(()=>client.from(table).select('id,'+column).order('id')).then(values=>
              values.map(value=>({id:value.id,title:value[column],kind:'finance'})))))
          if (version === request && dialog.open) {
            financialSources = results.flat()
            financialExpiry = expires
            financialTimer = setTimeout(()=>{
              financialSources = []
              financialExpiry = 0
              render()
            }, Math.max(0,expires-Date.now()))
          }
        })(),
      ])
      if (version !== request) return
      sources = sourcesResult.slice(0,2).flatMap(result=>result.status==='fulfilled'?result.value:[])
      incomplete = sourcesResult.some(result=>result.status==='rejected')
    } catch { incomplete = true }
    finally {
      if (version === request) { render(); results.setAttribute('aria-busy','false') }
    }
  }
  input.addEventListener('input',render)
  dialog.addEventListener('close',()=>{
    financialSources = []
    financialExpiry = 0
    clearTimeout(financialTimer)
    results.replaceChildren()
  })
  results.addEventListener('click',event=>{ if(event.target.closest('a')) dialog.close() })
  return open
}
