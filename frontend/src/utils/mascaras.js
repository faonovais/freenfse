// Máscaras de entrada e normalização para valores monetários, percentuais, documentos e códigos fiscais.

export function apenasDigitos(valor, limite = Infinity) {
  return String(valor ?? '')
    .replace(/\D/g, '')
    .slice(0, limite)
}

function formatarInteiraComMilhar(digitos) {
  const limpo = digitos.replace(/^0+(?=\d)/, '') || '0'
  return limpo.replace(/\B(?=(\d{3})+(?!\d))/g, '.')
}

/** Formata string numérica vinda da API (`"1500.00"`) para entrada PT-BR (`"1.500,00"`). */
export function formatarDecimalParaEntrada(valor, { maximoDecimais = 2 } = {}) {
  if (valor === null || valor === undefined || valor === '') return ''
  let texto = String(valor).trim()
  if (!texto) return ''
  const temVirgula = texto.includes(',')
  const temPonto = texto.includes('.')
  if (temVirgula && temPonto) {
    texto = texto.replace(/\./g, '')
  } else if (temPonto && !temVirgula) {
    const partes = texto.split('.')
    if (partes.length === 2 && partes[1].length <= maximoDecimais) {
      texto = `${partes[0]},${partes[1]}`
    } else {
      texto = texto.replace(/\./g, '')
    }
  }
  const [inteiraBruta = '', ...restoDecimais] = texto.split(',')
  const digitosInt = inteiraBruta.replace(/\D/g, '')
  const digitosDec = restoDecimais.join('').replace(/\D/g, '').slice(0, maximoDecimais)
  if (!digitosInt && !digitosDec) return ''
  const inteira = formatarInteiraComMilhar(digitosInt || '0')
  return restoDecimais.length > 0 ? `${inteira},${digitosDec}` : inteira
}

/**
 * Máscara PT-BR para decimais (`1.500,00`), aceitando `,` ou `.` como separador decimal e
 * evitando que apagar após `.` de milhar (`1.500` -> `1.50`) transforme milhar em centavos.
 */
export function mascararDecimal(
  valor,
  valorAnterior = '',
  { maximoInteiros = 12, maximoDecimais = 2 } = {},
) {
  const texto = String(valor ?? '')
  if (!texto) return ''
  const anterior = String(valorAnterior ?? '')

  const apagouComMilhar =
    anterior.length > texto.length &&
    !anterior.includes(',') &&
    !texto.includes(',') &&
    /\.\d{3}/.test(anterior)
  if (apagouComMilhar) {
    const digitos = apenasDigitos(texto, maximoInteiros)
    return digitos ? formatarInteiraComMilhar(digitos) : ''
  }

  let filtrado = texto.replace(/[^0-9.,]/g, '')
  if (!filtrado) return ''

  if (!filtrado.includes(',') && filtrado.includes('.')) {
    const ocorrenciasPonto = (filtrado.match(/\./g) || []).length
    const partes = filtrado.split('.')
    if (ocorrenciasPonto === 1 && (filtrado.endsWith('.') || partes[1].length <= maximoDecimais)) {
      filtrado = `${partes[0]},${partes[1]}`
    } else {
      filtrado = filtrado.replace(/\./g, '')
    }
  } else {
    filtrado = filtrado.replace(/\./g, '')
  }

  const temVirgula = filtrado.includes(',')
  const [brutaInt = '', ...restoDec] = filtrado.split(',')
  const digitosInt = apenasDigitos(brutaInt, maximoInteiros)
  const digitosDec = apenasDigitos(restoDec.join(''), maximoDecimais)

  if (!digitosInt && !temVirgula) return ''
  const inteira = formatarInteiraComMilhar(digitosInt || '0')
  return temVirgula ? `${inteira},${digitosDec}` : inteira
}

export function mascararMoeda(valor, valorAnterior = '') {
  return mascararDecimal(valor, valorAnterior, { maximoInteiros: 12, maximoDecimais: 2 })
}

export function mascararPercentual(valor, valorAnterior = '') {
  return mascararDecimal(valor, valorAnterior, { maximoInteiros: 3, maximoDecimais: 2 })
}

/** Completa casas decimais ao perder foco (ex.: `"1.500"` -> `"1.500,00"`). */
export function completarDecimal(valor, casas = 2) {
  const texto = String(valor ?? '').trim()
  if (!texto) return ''
  const canonico = desmascararDecimal(texto)
  if (!canonico) return ''
  const [intParte = '0', decParte = ''] = canonico.split('.')
  const inteira = formatarInteiraComMilhar(intParte)
  const decimal = decParte.slice(0, casas).padEnd(casas, '0')
  return casas > 0 ? `${inteira},${decimal}` : inteira
}

/** Converte entrada PT-BR (`"1.500,25"`) para string decimal da API (`"1500.25"`). */
export function desmascararDecimal(valor) {
  if (valor === null || valor === undefined) return ''
  const texto = String(valor).trim()
  if (!texto) return ''
  const limpo = texto.replace(/\./g, '').replace(',', '.').replace(/[^0-9.]/g, '')
  if (!limpo || limpo === '.') return ''
  const [intParte = '', ...decRest] = limpo.split('.')
  const decParte = decRest.join('')
  if (!intParte && !decParte) return ''
  return decParte ? `${intParte || '0'}.${decParte}` : intParte
}

/** Código de tributação nacional LC 116: `00.00.00`. */
export function mascararCodigoNacional(valor) {
  const d = apenasDigitos(valor, 6)
  if (d.length <= 2) return d
  if (d.length <= 4) return `${d.slice(0, 2)}.${d.slice(2)}`
  return `${d.slice(0, 2)}.${d.slice(2, 4)}.${d.slice(4)}`
}

/** Código NBS (9 dígitos): `0.0000.00.00`. */
export function mascararNbs(valor) {
  const d = apenasDigitos(valor, 9)
  if (d.length <= 1) return d
  if (d.length <= 5) return `${d.slice(0, 1)}.${d.slice(1)}`
  if (d.length <= 7) return `${d.slice(0, 1)}.${d.slice(1, 5)}.${d.slice(5)}`
  return `${d.slice(0, 1)}.${d.slice(1, 5)}.${d.slice(5, 7)}.${d.slice(7)}`
}

/** CPF: `000.000.000-00`. */
export function mascararCpf(valor) {
  const d = apenasDigitos(valor, 11)
  if (d.length <= 3) return d
  if (d.length <= 6) return `${d.slice(0, 3)}.${d.slice(3)}`
  if (d.length <= 9) return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6)}`
  return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}`
}

/** CNPJ alfanumérico (12 posições [0-9A-Z] + 2 dígitos verificadores [0-9]): `XX.XXX.XXX/XXXX-00`. */
export function mascararCnpj(valor) {
  const alnum = String(valor ?? '')
    .toUpperCase()
    .replace(/[^0-9A-Z]/g, '')
  const raiz = alnum.slice(0, 12)
  const dv = alnum.slice(12).replace(/\D/g, '').slice(0, 2)
  const limpo = `${raiz}${dv}`
  if (limpo.length <= 2) return limpo
  if (limpo.length <= 5) return `${limpo.slice(0, 2)}.${limpo.slice(2)}`
  if (limpo.length <= 8) return `${limpo.slice(0, 2)}.${limpo.slice(2, 5)}.${limpo.slice(5)}`
  if (limpo.length <= 12) return `${limpo.slice(0, 2)}.${limpo.slice(2, 5)}.${limpo.slice(5, 8)}/${limpo.slice(8)}`
  return `${limpo.slice(0, 2)}.${limpo.slice(2, 5)}.${limpo.slice(5, 8)}/${limpo.slice(8, 12)}-${limpo.slice(12)}`
}

/** CEP: `00000-000`. */
export function mascararCep(valor) {
  const d = apenasDigitos(valor, 8)
  if (d.length <= 5) return d
  return `${d.slice(0, 5)}-${d.slice(5)}`
}

/** Telefone brasileiro fixo ou celular: `(00) 0000-0000` ou `(00) 00000-0000`. */
export function mascararTelefone(valor) {
  const d = apenasDigitos(valor, 11)
  if (!d) return ''
  if (d.length <= 2) return `(${d}`
  if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`
  if (d.length <= 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`
  return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`
}
