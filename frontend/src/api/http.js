import { obterEmpresaAtiva } from './empresaAtiva.js'

const METODOS_SEM_ESCRITA = new Set(['GET', 'HEAD', 'OPTIONS'])

function lerCookie(nome) {
  const par = document.cookie.split('; ').find((item) => item.startsWith(`${nome}=`))
  return par ? decodeURIComponent(par.slice(nome.length + 1)) : null
}

/**
 * Cliente HTTP único da SPA. NUNCA lança: devolve `{ ok, status, dados }`.
 *
 * - envia o token CSRF (cookie `csrftoken`) nas escritas;
 * - envia a empresa ativa desta aba em `X-Empresa` (a menos que `semEmpresa`);
 * - `status` 0 indica falha de rede.
 */
export async function http(url, { metodo = 'GET', corpo, cabecalhos = {}, semEmpresa = false } = {}) {
  const headers = { Accept: 'application/json', ...cabecalhos }
  if (!METODOS_SEM_ESCRITA.has(metodo)) {
    const csrf = lerCookie('csrftoken')
    if (csrf) headers['X-CSRFToken'] = csrf
  }
  const empresa = obterEmpresaAtiva()
  if (empresa && !semEmpresa) headers['X-Empresa'] = String(empresa)

  let body
  if (corpo instanceof FormData) {
    body = corpo // envio de arquivo: o navegador define o Content-Type com o limite (boundary)
  } else if (corpo !== undefined) {
    headers['Content-Type'] = 'application/json'
    body = JSON.stringify(corpo)
  }

  try {
    const resposta = await fetch(url, { method: metodo, headers, body, credentials: 'same-origin' })
    let dados = null
    try {
      dados = await resposta.json()
    } catch {
      // resposta sem corpo JSON (ex.: 204)
    }
    return { ok: resposta.ok, status: resposta.status, dados }
  } catch {
    return { ok: false, status: 0, dados: null }
  }
}

/**
 * Baixa um arquivo binário (por exemplo, o logo ou um PDF) com os mesmos cabeçalhos do `http()`.
 * Um `<img src>` não enviaria o X-Empresa, por isso o arquivo é buscado aqui e aberto por URL local.
 * Aceita escrita (`POST` com corpo JSON e token CSRF) e tenta ler JSON de erro quando `!resposta.ok`.
 * NUNCA lança: devolve `{ ok, status, blob }` (e `dados` quando o servidor envia JSON de erro).
 */
export async function baixarBinario(url, { metodo = 'GET', corpo, cabecalhos = {} } = {}) {
  const headers = { ...cabecalhos }
  if (!METODOS_SEM_ESCRITA.has(metodo)) {
    const csrf = lerCookie('csrftoken')
    if (csrf) headers['X-CSRFToken'] = csrf
  }
  const empresa = obterEmpresaAtiva()
  if (empresa) headers['X-Empresa'] = String(empresa)

  let body
  if (corpo instanceof FormData) {
    body = corpo
  } else if (corpo !== undefined) {
    headers['Content-Type'] = 'application/json'
    body = JSON.stringify(corpo)
  }

  try {
    const resposta = await fetch(url, { method: metodo, headers, body, credentials: 'same-origin' })
    if (resposta.ok) {
      return { ok: true, status: resposta.status, blob: await resposta.blob() }
    }
    let dados = null
    try {
      dados = await resposta.json()
    } catch {
      // erro sem corpo JSON
    }
    return {
      ok: false,
      status: resposta.status,
      blob: null,
      ...(dados !== null ? { dados } : {}),
    }
  } catch {
    return { ok: false, status: 0, blob: null }
  }
}
