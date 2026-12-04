const storageKey = 'vyron-theme'
const options = [
  { value: 'light', label: 'Claro' },
  { value: 'dark', label: 'Escuro' },
  { value: 'system', label: 'Sistema' },
]
const systemTheme = window.matchMedia('(prefers-color-scheme: light)')

function storedTheme(value) {
  return options.some(theme => theme.value === value) ? value : 'dark'
}

let accountTheme = false
let currentTheme = 'dark'
try {
  currentTheme = storedTheme(localStorage.getItem(storageKey))
} catch {
  // Browsers that block local storage can still change the theme for this tab.
}

function applyTheme() {
  const actual = currentTheme === 'system' ? (systemTheme.matches ? 'light' : 'dark') : currentTheme
  document.documentElement.dataset.theme = actual
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', actual === 'light' ? '#edf2fa' : '#090d16')
  const selection = document.querySelector('input[name="vyron-theme"][value="' + currentTheme + '"]')
  if (selection) selection.checked = true
}

applyTheme()
systemTheme.addEventListener('change', () => {
  if (currentTheme === 'system') applyTheme()
})
window.addEventListener('storage', event => {
  if (accountTheme || event.key !== storageKey && event.key !== null) return
  currentTheme = storedTheme(event.newValue)
  applyTheme()
})

export function readLegacyTheme() {
  try {
    const value = localStorage.getItem(storageKey)
    return options.find(option => option.value === value)?.value
  } catch {
    return undefined
  }
}

export function useAccountTheme(value) {
  accountTheme = true
  currentTheme = storedTheme(value)
  applyTheme()
}

export function mountThemeSettings(view, saveAccountTheme) {
  const page = document.createElement('div')
  page.className = 'theme-settings workspace-module'
  page.innerHTML = `<header class="module-heading"><h1>Configurações</h1></header>
    <section class="module-panel theme-panel" aria-labelledby="theme-heading">
      <h2 id="theme-heading">Aparência</h2>
      <form><fieldset>
        <legend>Tema do VYRON</legend>
        <div class="theme-options">
          ${options.map(({ value, label }) => `<label class="theme-option">
            <span class="theme-sample theme-sample--${value}" aria-hidden="true"><i></i><i></i><i></i></span>
            <span class="theme-choice"><input type="radio" name="vyron-theme" value="${value}" ${value === currentTheme ? 'checked' : ''}>${label}</span>
          </label>`).join('')}
        </div>
        <p class="theme-hint">O tema Sistema acompanha a aparência do seu dispositivo.</p>
      </fieldset></form>
      <p class="module-status" role="status"></p>
    </section>`
  view.replaceChildren(page)
  const status = page.querySelector('[role="status"]')
  page.addEventListener('change', async event => {
    if (event.target.name !== 'vyron-theme') return
    const choice = storedTheme(event.target.value)
    if (saveAccountTheme) {
      const fieldset = page.querySelector('fieldset')
      fieldset.disabled = true
      try {
        await saveAccountTheme(choice)
        status.textContent = 'Tema salvo na sua conta.'
      } catch {
        status.textContent = 'Não foi possível salvar o tema. Confira a conexão e tente novamente.'
      } finally {
        fieldset.disabled = false
        applyTheme()
      }
      return
    }
    currentTheme = choice
    applyTheme()
    try {
      localStorage.setItem(storageKey, currentTheme)
      status.textContent = 'Tema salvo neste navegador.'
    } catch {
      status.textContent = 'Tema aplicado nesta aba. O navegador não permitiu salvar a escolha.'
    }
  })
}
