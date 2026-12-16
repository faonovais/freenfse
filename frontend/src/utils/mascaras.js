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

function posicaoParaDigitos(inteiraFormatada, qtdDigitos) {
  if (qtdDigitos <= 0) return 0
  let contados = 0
  for (let i = 0; i < inteiraFormatada.length; i += 1) {
    if (/\d/.test(inteiraFormatada[i])) {
      contados += 1
      if (contados >= qtdDigitos) return i + 1
    }
  }
  return inteiraFormatada.length
}

/** Formata string numérica vinda da API (`"1500"` / `"2.5"` -> `"1.500,00"` / `"2,50"`). */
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
  return maximoDecimais > 0 ? `${inteira},${digitosDec.padEnd(maximoDecimais, '0')}` : inteira
}

/**
 * Máscara PT-BR com preenchimento automático de `,00` (`1500` -> `1.500,00`) e preservação do
 * cursor, mantendo o separador decimal `,` ao apagar até os centavos e limpando quando vazio.
 */
export function editarDecimalComCursor(
  valorBruto,
  cursorBruto,
  valorAnterior = '',
  { maximoInteiros = 12, maximoDecimais = 2 } = {},
) {
  const texto = String(valorBruto ?? '')
  if (!texto) return { valor: '', cursor: 0 }
  const anterior = String(valorAnterior ?? '')
  const cursor = typeof cursorBruto === 'number' ? cursorBruto : null

  const apagouComMilhar =
    anterior.length > texto.length &&
    !anterior.includes(',') &&
    !texto.includes(',') &&
    /\.\d{3}/.test(anterior)
  if (apagouComMilhar) {
    const digitos = apenasDigitos(texto, maximoInteiros)
    if (!digitos) return { valor: '', cursor: 0 }
    const inteira = formatarInteiraComMilhar(digitos)
    const zeros = '0'.repeat(maximoDecimais)
    return {
      valor: maximoDecimais > 0 ? `${inteira},${zeros}` : inteira,
      cursor: inteira.length,
    }
  }

  let bruto = texto.replace(/[^0-9.,]/g, '')
  if (!bruto) return { valor: '', cursor: 0 }

  let separadorIndex = bruto.indexOf(',')
  if (separadorIndex === -1 && bruto.includes('.')) {
    const ocorrenciasPonto = (bruto.match(/\./g) || []).length
    const partes = bruto.split('.')
    if (ocorrenciasPonto === 1 && (bruto.endsWith('.') || partes[1].length <= maximoDecimais)) {
      bruto = `${partes[0]},${partes[1]}`
      separadorIndex = bruto.indexOf(',')
    }
  }

  if (separadorIndex === -1) {
    const semPontos = bruto.replace(/\./g, '')
    const digitosInt = apenasDigitos(semPontos, maximoInteiros)
    if (!digitosInt) return { valor: '', cursor: 0 }
    const limpo = digitosInt.replace(/^0+(?=\d)/, '') || '0'
    const inteira = formatarInteiraComMilhar(limpo)
    const zeros = '0'.repeat(maximoDecimais)
    const valorFinal = maximoDecimais > 0 ? `${inteira},${zeros}` : inteira
    if (cursor === null) return { valor: valorFinal, cursor: inteira.length }
    const digitosAntes = texto.slice(0, cursor).replace(/\D/g, '').length
    const removidosLeadingZero = digitosInt.length - limpo.length
    const alvoDigitos = Math.min(limpo.length, Math.max(0, digitosAntes - removidosLeadingZero))
    return { valor: valorFinal, cursor: posicaoParaDigitos(inteira, alvoDigitos) }
  }

  const parteAntesVirgula = bruto.slice(0, separadorIndex)
  const pulaParaDecimais =
    anterior.includes(',') &&
    parteAntesVirgula.endsWith('.') &&
    cursor !== null &&
    texto.slice(0, cursor).endsWith('.')

  const brutaInt = parteAntesVirgula.replace(/\./g, '').replace(/\D/g, '')
  const digitosInt = apenasDigitos(brutaInt, maximoInteiros)
  const brutaDec = bruto.slice(separadorIndex + 1).replace(/\D/g, '')
  const digitosDec = brutaDec.slice(0, maximoDecimais)

  const limpoAntes = anterior.split(',')[0].replace(/\D/g, '')
  if (!digitosInt && limpoAntes && !/[1-9]/.test(digitosDec)) {
    return { valor: '', cursor: 0 }
  }
  if (!digitosInt && !digitosDec && texto !== ',' && !pulaParaDecimais) {
    return { valor: '', cursor: 0 }
  }

  const limpoInt = digitosInt ? digitosInt.replace(/^0+(?=\d)/, '') || '0' : '0'
  const inteira = formatarInteiraComMilhar(limpoInt)
  const decimais = digitosDec.padEnd(maximoDecimais, '0')
  const valorFinal = maximoDecimais > 0 ? `${inteira},${decimais}` : inteira
  const idxVirgulaFinal = inteira.length

  if (pulaParaDecimais) {
    return { valor: valorFinal, cursor: idxVirgulaFinal + 1 }
  }
  if (cursor === null) {
    return {
      valor: valorFinal,
      cursor: brutaDec.length > 0 || texto.endsWith(',') ? valorFinal.length : idxVirgulaFinal,
    }
  }
  const idxVirgulaRaw = texto.indexOf(',')
  const idxSepRaw = idxVirgulaRaw !== -1 ? idxVirgulaRaw : texto.indexOf('.')
  if (idxSepRaw !== -1 && cursor <= idxSepRaw) {
    const digitosAntes = texto.slice(0, cursor).replace(/\D/g, '').length
    const removidosLeadingZero = digitosInt ? digitosInt.length - limpoInt.length : 0
    const alvoDigitos = Math.min(limpoInt.length, Math.max(0, digitosAntes - removidosLeadingZero))
    return { valor: valorFinal, cursor: posicaoParaDigitos(inteira, alvoDigitos) }
  }
  const decAntes = idxSepRaw !== -1 ? texto.slice(idxSepRaw + 1, cursor).replace(/\D/g, '').length : 0
  return {
    valor: valorFinal,
    cursor: idxVirgulaFinal + 1 + Math.min(decAntes, maximoDecimais),
  }
}

/** Formata valor decimal preenchendo automaticamente os centavos (`"1500"` -> `"1.500,00"`). */
export function mascararDecimal(valor, valorAnterior = '', opcoes = {}) {
  return editarDecimalComCursor(valor, null, valorAnterior, opcoes).valor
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

/** CNAE subclasse (7 dígitos): `0000-0/00`. */
export function mascararCnae(valor) {
  const d = apenasDigitos(valor, 7)
  if (d.length <= 4) return d
  if (d.length === 5) return `${d.slice(0, 4)}-${d.slice(4)}`
  return `${d.slice(0, 4)}-${d.slice(4, 5)}/${d.slice(5)}`
}
