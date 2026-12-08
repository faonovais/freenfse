import { describe, expect, it } from 'vitest'
import {
  apenasDigitos,
  completarDecimal,
  desmascararDecimal,
  editarDecimalComCursor,
  formatarDecimalParaEntrada,
  mascararCep,
  mascararCnae,
  mascararCnpj,
  mascararCodigoNacional,
  mascararCpf,
  mascararMoeda,
  mascararNbs,
  mascararPercentual,
  mascararTelefone,
} from './mascaras.js'

describe('máscaras decimais (moeda e percentual)', () => {
  it('formata valores de API sempre com casas decimais e desmascara para string canônica', () => {
    expect(formatarDecimalParaEntrada('1500.00')).toBe('1.500,00')
    expect(formatarDecimalParaEntrada('2.5')).toBe('2,50')
    expect(formatarDecimalParaEntrada('6')).toBe('6,00')
    expect(formatarDecimalParaEntrada('')).toBe('')
    expect(desmascararDecimal('1.500,25')).toBe('1500.25')
    expect(desmascararDecimal('2,50')).toBe('2.50')
    expect(desmascararDecimal('')).toBe('')
  })

  it('preenche ,00 automaticamente ao digitar valores e percentuais e preserva centavos e Backspace', () => {
    expect(mascararMoeda('1500', '')).toBe('1.500,00')
    expect(mascararMoeda('1.50', '1.500')).toBe('150,00')
    expect(mascararMoeda('1500.75', '')).toBe('1.500,75')
    expect(mascararMoeda(',5', '')).toBe('0,50')
    expect(mascararPercentual('2.5', '')).toBe('2,50')
    expect(mascararPercentual('6', '')).toBe('6,00')
    expect(completarDecimal('1.500')).toBe('1.500,00')
    expect(completarDecimal('2,5')).toBe('2,50')
  })

  it('calcula valor e posição do cursor ao editar inteiros e centavos sem mesclar partes', () => {
    expect(editarDecimalComCursor('1500', 4, '')).toEqual({ valor: '1.500,00', cursor: 5 })
    expect(editarDecimalComCursor('1.500,700', 7, '1.500,00')).toEqual({ valor: '1.500,70', cursor: 7 })
    expect(editarDecimalComCursor('1.500,750', 8, '1.500,70')).toEqual({ valor: '1.500,75', cursor: 8 })
    expect(editarDecimalComCursor('1.500,7', 7, '1.500,75')).toEqual({ valor: '1.500,70', cursor: 7 })
    expect(editarDecimalComCursor(',00', 0, '1,00')).toEqual({ valor: '', cursor: 0 })
    expect(editarDecimalComCursor(',50', 0, '0,50')).toEqual({ valor: '0,50', cursor: 0 })
  })
})

describe('máscaras de códigos fiscais e documentos', () => {
  it('formata código nacional, NBS, CNAE e limita apenasDigitos', () => {
    expect(apenasDigitos('01.02-3x', 5)).toBe('01023')
    expect(mascararCodigoNacional('170101')).toBe('17.01.01')
    expect(mascararNbs('106084000')).toBe('1.0608.40.00')
    expect(mascararCnae('6201501')).toBe('6201-5/01')
  })

  it('formata CPF, CNPJ numérico/alfanumérico, CEP e telefone', () => {
    expect(mascararCpf('52998224725')).toBe('529.982.247-25')
    expect(mascararCnpj('11222333000181')).toBe('11.222.333/0001-81')
    expect(mascararCnpj('12abc34500019x9')).toBe('12.ABC.345/0001-99')
    expect(mascararCep('65800000')).toBe('65800-000')
    expect(mascararTelefone('9935412345')).toBe('(99) 3541-2345')
    expect(mascararTelefone('99981234567')).toBe('(99) 98123-4567')
  })
})
