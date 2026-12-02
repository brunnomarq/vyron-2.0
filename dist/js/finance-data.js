const tables = {
  accounts: 'financial_accounts',
  transactions: 'financial_transactions',
  transfers: 'financial_transfers',
  investments: 'investments',
  flows: 'investment_transactions',
  performance: 'investment_performance',
}

function check(result) {
  if (result.error) throw result.error
  return result.data
}

export async function fetchFinance(client) {
  const pageSize = 500
  const entries = await Promise.all(Object.entries(tables).map(async ([key, table]) => {
    const rows = []
    for (let offset = 0; ; offset += pageSize) {
      const page = check(await client.from(table).select().order('id').range(offset, offset + pageSize - 1))
      rows.push(...page)
      if (page.length < pageSize) return [key, rows]
    }
  }))
  return Object.fromEntries(entries)
}

export async function saveFinance(client, key, values, id, editing) {
  const table = client.from(tables[key])
  const query = editing ? table.update(values).eq('id', id) : table.upsert({ ...values, id }, { defaultToNull: false })
  return check(await query.select('id').single())
}

export async function removeFinance(client, key, id) {
  return check(await client.from(tables[key]).delete().eq('id', id).select('id').single())
}

export function financeError(error) {
  if (['PGRST205', '42P01'].includes(error.code)) return 'O Financeiro ainda precisa ser ativado no banco de dados.'
  if (error.code === '23503') return 'O registro está ligado a outro lançamento. Confira os vínculos e tente novamente.'
  if (error.code === '23505') return 'Já existe uma atualização para este investimento nesta data. Edite o registro no histórico.'
  if (error.code === '42501' || error.code === 'PGRST301') return 'Você não tem acesso a este registro. Entre novamente e tente de novo.'
  if (error.code === '23514') return 'Confira os valores, as datas e as contas vinculadas.'
  if (error instanceof Error && !(error instanceof TypeError)) return error.message
  return 'Não foi possível concluir a operação. Confira a conexão e tente novamente.'
}
