import { supabaseUrl, supabasePublishableKey } from './auth-config.js?v=4'

export const authConfigured = Boolean(supabaseUrl || supabasePublishableKey)
const protectedRoutes = new Set(['#dashboard', '#tarefas', '#agenda', '#financeiro', '#arquivos', '#caderno', '#planejamento', '#rapidas', '#evolucao', '#conhecimento', '#sistema', '#colunas', '#notas', '#estudos', '#diario', '#configuracoes'])
let databaseName = 'vyron'
let supabaseClient

export function dashboardUrl(route = '#dashboard') {
  const url = new URL('../', import.meta.url)
  url.hash = typeof route === 'string' && protectedRoutes.has(route.split('?')[0]) ? route : '#dashboard'
  return url
}

export function loginUrl({ mode, route, reason } = {}) {
  const url = new URL('../login.html', import.meta.url)
  if (mode) url.searchParams.set('modo', mode)
  if (typeof route === 'string' && protectedRoutes.has(route.split('?')[0])) url.searchParams.set('voltar', route)
  if (reason) url.searchParams.set('motivo', reason)
  return url
}

export function useAccountDatabase(accountId) {
  databaseName = `vyron-account-${accountId}`
}

export function getDatabaseName() {
  return databaseName
}

export function getSupabaseClient() {
  if (!authConfigured) return Promise.resolve(null)
  if (!supabaseClient) supabaseClient = initializeClient()
  return supabaseClient
}

export async function loadAuth() {
  return (await getSupabaseClient())?.auth ?? null
}

async function initializeClient() {
  const url = new URL(supabaseUrl)
  if (url.protocol !== 'https:' || !supabasePublishableKey.startsWith('sb_publishable_')) {
    throw new Error('Configuração inválida para o login.')
  }
  const script = document.createElement('script')
  script.src = new URL('../vendor/supabase-2.120.0.js', import.meta.url).href
  await new Promise((resolve, reject) => {
    script.onload = resolve
    script.onerror = () => reject(new Error('O módulo de login não pôde ser carregado.'))
    document.head.append(script)
  })
  return window.supabase.createClient(url.href, supabasePublishableKey, {
    auth: { flowType: 'pkce', detectSessionInUrl: false, persistSession: true, autoRefreshToken: true },
  })
}
