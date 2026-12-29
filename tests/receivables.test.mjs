import test from 'node:test'
import assert from 'node:assert/strict'
import { summarize, values } from '../dist/js/receivables.js'

const day = '2026-12-28'
test('Status, totais globais, filtro e ordem de vencimento', () => {
  const rows = [{due_on:day,cents:100},{due_on:'2026-12-27',cents:30},{due_on:'2026-12-26',received_on:day,cents:20}]
  assert.deepEqual(summarize(rows,day).visible.map(r=>r.status),['Recebido','Atrasado','Pendente'])
  assert.equal(summarize(rows,day,'Todos',-1).visible[0].due_on,day)
  const result = summarize(rows,day,'Atrasado')
  assert.equal(result.visible.length,1)
  assert.deepEqual(result.totals.map(t=>t[1]),[130,30,20])
})
test('Valor brasileiro, datas e campos obrigatórios', () => {
  const read = change => values(new URLSearchParams({party:'Ana',description:'Venda',cents:'1.234,56',due_on:day,...change}),day)
  assert.equal(read().cents,123456)
  for (const change of [{party:' '},{description:''},{cents:'0'},{cents:'-1'},{cents:'1,234'},{due_on:'2026-02-29'},{received_on:'2026-12-29'}])
    assert.throws(()=>read(change))
})
