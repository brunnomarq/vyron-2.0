import { escapeText as esc, priorities } from './views.js?v=14'

const presets = [{ id:'inbox', title:'A fazer' }, { id:'doing', title:'Em andamento' }, { id:'done', title:'Concluídas' }]
export const boardColumns = items => [presets[0],presets[1],...items.filter(item=>item.kind==='column')
  .sort((a,b)=>a.created_at.localeCompare(b.created_at)),presets[2]]

function placement(task, columns) {
  if (task.completedAt) return 'done'
  return columns.some(column=>column.id===task.kanbanColumn) ? task.kanbanColumn : 'inbox'
}

export function taskPlacement(task, value) {
  return { kanbanColumn: ['inbox','done'].includes(value) ? null : value,
    completedAt: value==='done' ? task.completedAt || Date.now() : null }
}

export function kanban(tasks, items) {
  const columns = boardColumns(items)
  return `<section aria-label="Quadro Kanban">
      <div class="module-heading"><h2>Quadro Kanban</h2><a class="secondary" href="#tarefas?aba=colunas">Personalizar colunas</a></div>
      <div class="evo-board">
        ${columns.map(column=>{
          const cards=tasks.filter(task=>placement(task,columns)===column.id)
          return `<section class="module-panel" data-kanban-column="${column.id}">
          <header><h3>${esc(column.title)}</h3><span class="pill">${cards.length}</span></header>
          ${cards.map(task=>`<article class="evo-task-card" draggable="true" data-kanban-task="${task.id}">
             <strong>${esc(task.title)}</strong><p class="evo-muted">${[priorities[task.priority],task.due,task.category].filter(Boolean).map(esc).join(' · ')}</p>
             <button class="text-link" type="button" data-edit="${task.id}">Editar</button>
             <label>Mover <select aria-label="Mover ${esc(task.title)}" data-kanban-select="${task.id}">
             ${columns.map(option=>`<option value="${option.id}" ${option.id===column.id?'selected':''}>${esc(option.title)}</option>`).join('')}
             </select></label></article>`).join('')}
          ${cards.length?'':'<p class="evo-muted">Sem tarefas nesta coluna.</p>'}</section>`
        }).join('')}
      </div></section>`
}
