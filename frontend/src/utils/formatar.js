// Formatação de datas e documentos para exibição (pt-BR).

// Datas e horas são sempre mostradas no horário de Brasília, qualquer que seja o fuso do navegador
// (o instante é guardado em UTC; entre 21h e 0h de Brasília o dia UTC já é o seguinte).
const FUSO = 'America/Sao_Paulo'

/** Data `AAAA-MM-DD` (competência, vigência) ou instante com hora (vira a data de Brasília). */
export function formatarData(valor) {
  if (!valor) return '—'
  const texto = String(valor)
  if (texto.length > 10 && texto.includes('T')) {
    const instante = new Date(texto)
    if (Number.isNaN(instante.getTime())) return '—'
    return instante.toLocaleDateString('pt-BR', { timeZone: FUSO })
  }
  const [ano, mes, dia] = texto.slice(0, 10).split('-')
  return `${dia}/${mes}/${ano}`
}

/** Primeiro dia do mês corrente **em Brasília** (`AAAA-MM-01`): a competência que a nota sugere. */
export function primeiroDiaDoMes(agora = new Date()) {
  const partes = new Intl.DateTimeFormat('en-CA', { timeZone: FUSO, year: 'numeric', month: '2-digit' })
    .formatToParts(agora)
  const ano = partes.find((p) => p.type === 'year').value
  const mes = partes.find((p) => p.type === 'month').value
  return `${ano}-${mes}-01`
}

export function formatarDataHora(valor) {
  if (!valor) return '—'
  const data = new Date(valor)
  if (Number.isNaN(data.getTime())) return '—'
  return data.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: FUSO })
}

/** Data atual em Brasília no formato ISO (`AAAA-MM-DD`). */
export function dataHojeIso(agora = new Date()) {
  const partes = new Intl.DateTimeFormat('en-CA', {
    timeZone: FUSO,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(agora)
  const ano = partes.find((p) => p.type === 'year').value
  const mes = partes.find((p) => p.type === 'month').value
  const dia = partes.find((p) => p.type === 'day').value
  return `${ano}-${mes}-${dia}`
}

/** Primeiro dia do mês anterior em Brasília (`AAAA-MM-01`). */
export function primeiroDiaDoMesAnterior(agora = new Date()) {
  const atual = primeiroDiaDoMes(agora)
  const ano = Number(atual.slice(0, 4))
  const mes = Number(atual.slice(5, 7))
  if (mes === 1) return `${ano - 1}-12-01`
  return `${ano}-${String(mes - 1).padStart(2, '0')}-01`
}

/** Substitui `{competencia}`, `{mes}`, `{ano}` e `{data_execucao}` no texto do modelo. */
export function renderizarTextoModelo(texto, { competencia, dataExecucao = dataHojeIso() } = {}) {
  if (!texto) return ''
  const comp = String(competencia || primeiroDiaDoMes())
  const ano = comp.slice(0, 4)
  const mes = comp.slice(5, 7)
  const valores = {
    competencia: `${mes}/${ano}`,
    mes,
    ano,
    data_execucao: formatarData(dataExecucao),
  }
  return String(texto).replace(/\{(competencia|mes|ano|data_execucao)\}/g, (match, chave) => valores[chave] ?? match)
}
