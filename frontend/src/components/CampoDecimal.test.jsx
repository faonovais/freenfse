import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import CampoDecimal from './CampoDecimal.jsx'

afterEach(cleanup)

function Exemplo({ tipo = 'moeda', rotulo = 'Valor (R$)', inicial = '' }) {
  const [valor, setValor] = useState(inicial)
  return <CampoDecimal tipo={tipo} rotulo={rotulo} value={valor} aoMudar={setValor} />
}

describe('CampoDecimal', () => {
  it('exibe placeholder 0,00 quando vazio e preenche ,00 automaticamente ao digitar', () => {
    render(<Exemplo />)
    const campo = screen.getByLabelText('Valor (R$)')
    expect(campo).toHaveAttribute('placeholder', '0,00')
    expect(campo).toHaveValue('')

    campo.focus()
    fireEvent.change(campo, { target: { value: '1500', selectionStart: 4 } })
    expect(campo).toHaveValue('1.500,00')
    expect(campo.selectionStart).toBe(5)
  })

  it('salta para os centavos ao pressionar vírgula ou ponto e formata sem perder o cursor', () => {
    render(<Exemplo inicial="1.500,00" />)
    const campo = screen.getByLabelText('Valor (R$)')
    campo.focus()
    campo.setSelectionRange(5, 5)

    fireEvent.keyDown(campo, { key: ',' })
    expect(campo.selectionStart).toBe(6)

    fireEvent.change(campo, { target: { value: '1.500,700', selectionStart: 7 } })
    expect(campo).toHaveValue('1.500,70')
    expect(campo.selectionStart).toBe(7)

    fireEvent.change(campo, { target: { value: '1.500,750', selectionStart: 8 } })
    expect(campo).toHaveValue('1.500,75')
    expect(campo.selectionStart).toBe(8)
  })

  it('atravessa a vírgula ao usar Backspace e limpa o campo quando o último dígito é apagado', () => {
    render(<Exemplo inicial="1,00" />)
    const campo = screen.getByLabelText('Valor (R$)')
    campo.focus()
    campo.setSelectionRange(2, 2)

    fireEvent.keyDown(campo, { key: 'Backspace' })
    expect(campo).toHaveValue('1,00')
    expect(campo.selectionStart).toBe(1)

    fireEvent.change(campo, { target: { value: ',00', selectionStart: 0 } })
    expect(campo).toHaveValue('')
  })

  it('suporta campo percentual (%) incluindo preenchimento de ,00 para Simples Nacional', () => {
    render(<Exemplo tipo="percentual" rotulo="Simples (%)" />)
    const campo = screen.getByLabelText('Simples (%)')
    expect(campo).toHaveAttribute('placeholder', '0,00')

    campo.focus()
    fireEvent.change(campo, { target: { value: '6', selectionStart: 1 } })
    expect(campo).toHaveValue('6,00')
  })
})
