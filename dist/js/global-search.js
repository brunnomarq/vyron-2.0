import { getSupabaseClient } from './auth-client.js?v=9'
import { rows } from './library-data.js?v=9'
import { escapeText as esc } from './views.js?v=14'
import { kindLabels, matches } from './evolution-model.js?v=14'

const targets = {
  goal:'#tarefas?aba=planejamento&secao=goal', event:'#tarefas?aba=planejamento&secao=event', quick_note:'#caderno?aba=notas&modo=rapidas',
  course:'#caderno?aba=estudos&modo=conhecimento&secao=course', book:'#caderno?aba=estudos&modo=conhecimento&secao=book', track:'#caderno?aba=estudos&modo=conhecimento&secao=track',
  knowledge:'#caderno?aba=estudos&modo=conhecimento&secao=knowledge', vision:'#dashboard?aba=evolucao&secao=vision',
  task:'#tarefas', notes:'#caderno?aba=notas', study:'#caderno?aba=estudos', journal:'#caderno?aba=diario', file:'#arquivos',
  finance:'#financeiro',
}

export function useGlobalSearch(dialog, context) {
  const input = dialog.querySelector('input')
  const results = dialog.querySelector('[data-search-results]')
  let sources = []
  let request = 0
  let incomplete = false
  function render() {
    const query = input.value.trim()
    const entries = [...context.tasks().map(task=>({...task,kind:'task'})), ...context.items(), ...sources]
      .filter(item=>targets[item.kind] && [item.title,item.category,item.body,item.reflection,item.description,item.detail?.notes].some(value=>matches(value,query))).slice(0,30)
    results.innerHTML = query ? entries.map(item=>`<li><a href="${targets[item.kind]}"><strong>${esc(item.title)}</strong>
      <span>${kindLabels[item.kind] ?? ({ notes:'Nota', study:'Estudo', journal:'Diário',file:'Arquivo',finance:'Financeiro' })[item.kind]}</span></a></li>`).join('')
      || '<li>Nenhum resultado.</li>' : ''
    if (incomplete) results.insertAdjacentHTML('beforeend','<li>Algumas fontes ainda não puderam ser carregadas.</li>')
  }
  async function open() {
    if (dialog.open) return
    sources = []
    incomplete = false
    render()
    dialog.showModal()
    input.focus()
    const version = ++request
    results.setAttribute('aria-busy','true')
    try {
      const client = await getSupabaseClient()
      if (!client) return
      const sourcesResult = await Promise.allSettled([
        rows(()=>client.from('personal_entries').select('id,kind,title,body,reflection').order('id')),
        rows(()=>client.from('user_files').select('id,file_name,category').eq('state','ready').is('discarded_at',null).order('id'))
          .then(files=>files.map(file=>({...file,kind:'file',title:file.file_name}))),
        context.refresh(),
        ...[['vyron_finance_plans','title'],['investments','name'],['financial_transactions','description']].map(([table,column])=>
          rows(()=>client.from(table).select('id,'+column).order('id')).then(values=>
            values.map(value=>({id:value.id,title:value[column],kind:'finance'})))),
      ])
      if (version !== request || !dialog.open) return
      sources = sourcesResult.flatMap(result=>result.status==='fulfilled' && Array.isArray(result.value) ? result.value : [])
      incomplete = sourcesResult.some(result=>result.status==='rejected')
    } catch { incomplete = true }
    finally {
      if (version === request) { render(); results.setAttribute('aria-busy','false') }
    }
  }
  input.addEventListener('input',render)
  dialog.addEventListener('close',()=>{
    request++
    sources = []
    results.replaceChildren()
  })
  results.addEventListener('click',event=>{ if(event.target.closest('a')) dialog.close() })
  return open
}
