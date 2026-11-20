import { describe, expect, it } from 'vitest'
import {
  apenasDigitos,
  completarDecimal,
  desmascararDecimal,
  formatarDecimalParaEntrada,
  mascararCep,
  mascararCnpj,
  mascararCodigoNacional,
  mascararCpf,
  mascararMoeda,
  mascararNbs,
  mascararPercentual,
  mascararTelefone,
} from './mascaras.js'

describe('máscaras decimais (moeda e percentual)', () => {
  it('formata valores de API para entrada PT-BR e desmascara de volta para string canônica', () => {
    expect(formatarDecimalParaEntrada('1500.00')).toBe('1.500,00')
    expect(formatarDecimalParaEntrada('2.5')).toBe('2,5')
    expect(formatarDecimalParaEntrada('')).toBe('')
    expect(desmascararDecimal('1.500,25')).toBe('1500.25')
    expect(desmascararDecimal('2,5')).toBe('2.5')
    expect(desmascararDecimal('')).toBe('')
  })

  it('trata Backspace após separador de milhar sem interpretar ponto restante como decimal', () => {
    expect(mascararMoeda('1500', '')).toBe('1.500')
    expect(mascararMoeda('1.50', '1.500')).toBe('150')
    expect(mascararMoeda('1500.75', '')).toBe('1.500,75')
    expect(mascararMoeda(',5', '')).toBe('0,5')
    expect(mascararPercentual('2.5', '')).toBe('2,5')
    expect(completarDecimal('1.500')).toBe('1.500,00')
    expect(completarDecimal('2,5')).toBe('2,50')
  })
})

describe('máscaras de códigos fiscais e documentos', () => {
  it('formata código nacional, NBS e limita apenasDigitos', () => {
    expect(apenasDigitos('01.02-3x', 5)).toBe('01023')
    expect(mascararCodigoNacional('170101')).toBe('17.01.01')
    expect(mascararNbs('106084000')).toBe('1.0608.40.00')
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
