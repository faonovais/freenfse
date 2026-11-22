import { useLayoutEffect, useRef } from 'react'
import { completarDecimal, editarDecimalComCursor } from '../utils/mascaras.js'
import Campo from './Campo.jsx'

const OPCOES_POR_TIPO = {
  moeda: { maximoInteiros: 12, maximoDecimais: 2, prefixoPadrao: 'R$', sufixoPadrao: undefined },
  percentual: { maximoInteiros: 3, maximoDecimais: 2, prefixoPadrao: undefined, sufixoPadrao: '%' },
}

/**
 * Campo numérico PT-BR com preenchimento automático de `,00` nos centavos/decimais e
 * controle de cursor, exibindo `"0,00"` apenas como placeholder enquanto vazio.
 */
export default function CampoDecimal({
  tipo = 'moeda',
  value = '',
  aoMudar,
  placeholder = '0,00',
  prefixo,
  sufixo,
  onBlur,
  onKeyDown,
  ...propriedades
}) {
  const config = OPCOES_POR_TIPO[tipo] ?? OPCOES_POR_TIPO.moeda
  const opcoes = { maximoInteiros: config.maximoInteiros, maximoDecimais: config.maximoDecimais }
  const inputRef = useRef(null)
  const proximoCursorRef = useRef(null)

  useLayoutEffect(() => {
    const pos = proximoCursorRef.current
    if (pos === null) return
    proximoCursorRef.current = null
    const input = inputRef.current
    if (input && document.activeElement === input) {
      input.setSelectionRange(pos, pos)
    }
  })

  function aoTeclar(evento) {
    onKeyDown?.(evento)
    if (evento.defaultPrevented) return

    const atual = String(value ?? '')
    const input = inputRef.current
    const selInicio = input?.selectionStart ?? atual.length
    const selFim = input?.selectionEnd ?? atual.length
    const casas = opcoes.maximoDecimais

    if (evento.key === ',' || evento.key === '.') {
      evento.preventDefault()
      if (!atual) {
        const zeros = '0'.repeat(casas)
        proximoCursorRef.current = 2
        aoMudar(casas > 0 ? `0,${zeros}` : '0')
        return
      }
      const idx = atual.indexOf(',')
      if (idx !== -1 && input) input.setSelectionRange(idx + 1, idx + 1)
      return
    }

    if (selInicio !== selFim) return

    if (evento.key === 'Backspace' && selInicio > 0) {
      const charAnterior = atual[selInicio - 1]
      if (charAnterior === ',') {
        evento.preventDefault()
        input?.setSelectionRange(selInicio - 1, selInicio - 1)
        return
      }
      if (charAnterior === '.' && selInicio >= 2) {
        evento.preventDefault()
        const semDigitoAnterior = `${atual.slice(0, selInicio - 2)}${atual.slice(selInicio - 1)}`
        const resultado = editarDecimalComCursor(semDigitoAnterior, selInicio - 2, atual, opcoes)
        proximoCursorRef.current = resultado.cursor
        aoMudar(resultado.valor)
      }
    } else if (evento.key === 'Delete' && atual[selInicio] === ',') {
      evento.preventDefault()
      input?.setSelectionRange(selInicio + 1, selInicio + 1)
    }
  }

  function aoAlterar(evento) {
    const resultado = editarDecimalComCursor(
      evento.target.value,
      evento.target.selectionStart,
      value,
      opcoes,
    )
    proximoCursorRef.current = resultado.cursor
    aoMudar(resultado.valor)
  }

  function aoSair(evento) {
    if (value) {
      const normalizado = completarDecimal(value, opcoes.maximoDecimais)
      if (normalizado !== value) aoMudar(normalizado)
    }
    onBlur?.(evento)
  }

  return (
    <Campo
      inputRef={inputRef}
      inputMode="decimal"
      placeholder={placeholder}
      prefixo={prefixo ?? config.prefixoPadrao}
      sufixo={sufixo ?? config.sufixoPadrao}
      value={value}
      onKeyDown={aoTeclar}
      onChange={aoAlterar}
      onBlur={aoSair}
      {...propriedades}
    />
  )
}
