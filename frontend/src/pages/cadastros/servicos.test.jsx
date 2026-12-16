import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { limparEmpresaAtiva } from '../../api/empresaAtiva.js'
import { EMPRESA_ADMIN, EMPRESA_SO_CONSULTA, respostaEu } from '../../testes/apiFalsa.js'
import { montarApp, rotasAutenticado } from '../../testes/montarApp.jsx'

afterEach(() => {
  cleanup()
  limparEmpresaAtiva()
})

const SERVICOS = '/api/cadastros/servicos/'
const OFICIAIS = `${SERVICOS}oficiais-disponiveis/`
const OFICIAL_CONSULTORIA = {
  id: 9,
  codigo_cnae: '7490199',
  cnae_formatado: '7490-1/99',
  codigo_tributacao_nacional: '170101',
  descricao_item_lc116: '17.01.01 (estabelecimento do prestador)',
  nbs: '106084000',
  cst_ibs_cbs: '000',
  c_class_trib: '000001',
  codigo_indicador_operacao: '100301',
  local_fornecimento: 'Domicílio principal do adquirente',
  ativo: true,
}
const CONSULTORIA = {
  id: 3, nome: 'Consultoria agrícola', descricao: 'Consultoria.', servico_oficial_id: 9,
  servico_oficial_detalhes: OFICIAL_CONSULTORIA, codigo_tributacao_nacional: '170101',
  codigo_tributacao_municipal: '001', nbs: '106084000', cst_ibs_cbs: '000', c_class_trib: '000001',
  codigo_indicador_operacao: '100301', aliquota_iss: '3.00', iss_retido: false, retencao_irrf: null,
  retencao_csll: null, retencao_pis: null, retencao_cofins: null, retencao_inss: null,
  vigencia_inicio: '2026-01-01', vigencia_fim: '2026-06-30', ativo: true,
}  // fmt: skip

const abrir = (extras = {}, empresas = [EMPRESA_ADMIN]) =>
  montarApp({
    rota: '/cadastros/servicos',
    rotasApi: rotasAutenticado({
      eu: respostaEu({ empresas }),
      extras: {
        [`GET ${SERVICOS}`]: { status: 200, dados: [CONSULTORIA] },
        [`GET ${OFICIAIS}`]: { status: 200, dados: [OFICIAL_CONSULTORIA] },
        ...extras,
      },
    }),
  })
const digitar = (rotulo, valor) => fireEvent.change(screen.getByLabelText(rotulo), { target: { value: valor } })

describe('Serviços', () => {
  it('lista os serviços com código, ISS e a vigência em formato brasileiro', async () => {
    abrir()

    const tabela = await screen.findByRole('table', { name: 'Linhas de serviço cadastradas' })
    expect(await within(tabela).findByText('Consultoria agrícola')).toBeInTheDocument()
    expect(within(tabela).getByText('170101')).toBeInTheDocument()
    expect(within(tabela).getByText('municipal 001')).toBeInTheDocument()
    expect(within(tabela).getByText('3.00%')).toBeInTheDocument()
    expect(within(tabela).getByText('01/01/2026 a 30/06/2026')).toBeInTheDocument()
  })

  it('cadastra um serviço: preenche e trava os 5 códigos fiscais pelo serviço oficial selecionado', async () => {
    const { chamadas } = abrir({ [`POST ${SERVICOS}`]: { status: 201, dados: CONSULTORIA } })
    fireEvent.click(await screen.findByRole('button', { name: 'Nova linha de serviço' }))

    await screen.findByRole('option', { name: /170101 · NBS 106084000/ })
    digitar('Nome (uso interno)', 'Assessoria')
    digitar('Descrição que sai na nota', 'Assessoria técnica.')
    digitar('Serviço oficial vinculado', '9')

    for (const rotulo of [
      'Código de tributação nacional',
      'NBS',
      'CST do IBS/CBS',
      'Classificação tributária (cClassTrib)',
      'Indicador da operação (cIndOp)',
    ]) {
      expect(screen.getByLabelText(rotulo)).toHaveAttribute('readonly')
    }
    expect(screen.getByLabelText('Código de tributação nacional')).toHaveValue('170101')
    expect(screen.getByLabelText('NBS')).toHaveValue('106084000')
    expect(screen.getByLabelText('Indicador da operação (cIndOp)')).toHaveValue('100301')

    digitar('Alíquota do ISS (%)', '2.5')
    digitar('Início da vigência', '2026-07-01')
    fireEvent.click(screen.getByRole('button', { name: 'Cadastrar linha de serviço' }))

    await waitFor(() => expect(chamadas.some((c) => c.metodo === 'POST')).toBe(true))
    expect(chamadas.find((c) => c.metodo === 'POST').corpo).toMatchObject({
      nome: 'Assessoria',
      servico_oficial_id: 9,
      codigo_tributacao_nacional: '170101',
      nbs: '106084000',
      cst_ibs_cbs: '000',
      c_class_trib: '000001',
      codigo_indicador_operacao: '100301',
      aliquota_iss: '2.50',
      retencao_irrf: null,
      retencao_inss: null,
      vigencia_inicio: '2026-07-01',
      vigencia_fim: null,
      iss_retido: false,
    })
  })

  it('mostra a recusa por sobreposição de vigência junto do campo', async () => {
    abrir({
      [`POST ${SERVICOS}`]: {
        status: 400,
        dados: { vigencia_inicio: ['A vigência se sobrepõe à versão de 01/01/2026 até aberta deste serviço.'] },
      },
    })
    fireEvent.click(await screen.findByRole('button', { name: 'Nova linha de serviço' }))
    await screen.findByRole('option', { name: /170101 · NBS 106084000/ })
    digitar('Nome (uso interno)', 'Assessoria')
    digitar('Descrição que sai na nota', 'Assessoria técnica.')
    digitar('Serviço oficial vinculado', '9')
    digitar('Início da vigência', '2026-03-01')

    fireEvent.click(screen.getByRole('button', { name: 'Cadastrar linha de serviço' }))

    expect(await screen.findByText(/se sobrepõe à versão de 01\/01\/2026/)).toBeInTheDocument()
    expect(screen.getByLabelText('Início da vigência')).toHaveAttribute('aria-invalid', 'true')
  })

  it('os campos fiscais têm ajuda explicando o que preencher', async () => {
    abrir()
    fireEvent.click(await screen.findByRole('button', { name: 'Nova linha de serviço' }))

    for (const tema of ['classificação do serviço', 'IBS e CBS', 'ISS e retenções', 'vigência']) {
      expect(screen.getByRole('button', { name: `Ajuda: ${tema}` })).toBeInTheDocument()
    }
    fireEvent.click(screen.getByRole('button', { name: 'Ajuda: vigência' }))
    expect(screen.getByRole('note')).toHaveTextContent(/não podem se sobrepor/)
  })

  it('editar abre o formulário com os valores e envia a alteração', async () => {
    const { chamadas } = abrir({ [`PATCH ${SERVICOS}3/`]: { status: 200, dados: CONSULTORIA } })

    fireEvent.click(await screen.findByRole('button', { name: 'Editar Consultoria agrícola de 01/01/2026' }))
    const formulario = screen.getByRole('form', { name: 'Editar linha de serviço' })
    expect(within(formulario).getByLabelText('Nome (uso interno)')).toHaveValue('Consultoria agrícola')
    expect(within(formulario).getByLabelText('Fim da vigência')).toHaveValue('2026-06-30')
    digitar('Fim da vigência', '2026-05-31')
    fireEvent.click(within(formulario).getByRole('button', { name: 'Salvar' }))

    await waitFor(() => expect(chamadas.find((c) => c.metodo === 'PATCH')?.corpo.vigencia_fim).toBe('2026-05-31'))
  })

  describe('IBS/CBS do serviço (issue #29)', () => {
    const REFERENCIAS = `${SERVICOS}referencias-ibs-cbs/`
    const SUGESTAO = {
      indop: {
        encontrado: true, sugestao: '100301', opcoes: ['100301'], item: '01.01',
        locais: { 100301: 'Domicílio principal do adquirente' }, classes_possiveis: ['000001'],
      },
      classificacao: {
        codigo: '000001', consta: true, vigente: true, aceita_nfse: true, exige_grupo_ibs_cbs: true,
        mensagem: 'A classificação 000001 exige o grupo de IBS/CBS: a nota precisa do indicador da operação (cIndOp).',
      },
    }  // fmt: skip

    it('o serviço herda o indicador da operação (cIndOp) do serviço oficial e o envia no corpo', async () => {
      const { chamadas } = abrir({ [`POST ${SERVICOS}`]: { status: 201, dados: CONSULTORIA } })
      fireEvent.click(await screen.findByRole('button', { name: 'Nova linha de serviço' }))
      await screen.findByRole('option', { name: /170101 · NBS 106084000/ })

      digitar('Nome (uso interno)', 'Análise')
      digitar('Descrição que sai na nota', 'Análise de sistemas.')
      digitar('Serviço oficial vinculado', '9')
      digitar('Início da vigência', '2026-07-01')
      fireEvent.click(screen.getByRole('button', { name: 'Cadastrar linha de serviço' }))

      await waitFor(() => expect(chamadas.some((c) => c.metodo === 'POST')).toBe(true))
      expect(chamadas.find((c) => c.metodo === 'POST').corpo).toMatchObject({ codigo_indicador_operacao: '100301' })
    })

    it('mostra a sugestão do Anexo VIII e a situação da classificação do serviço selecionado', async () => {
      const { chamadas } = abrir({ [`GET ${REFERENCIAS}`]: { status: 200, dados: SUGESTAO } })
      fireEvent.click(await screen.findByRole('button', { name: 'Nova linha de serviço' }))
      await screen.findByRole('option', { name: /170101 · NBS 106084000/ })
      digitar('Serviço oficial vinculado', '9')

      fireEvent.click(screen.getByRole('button', { name: 'Ver sugestão do indicador e situação da classificação' }))

      expect(await screen.findByText(/A classificação 000001 exige o grupo de IBS\/CBS/)).toBeInTheDocument()
      const consulta = chamadas.find((c) => c.caminho === REFERENCIAS)
      expect(consulta.url).toContain('codigo_nacional=170101')
      expect(consulta.url).toContain('c_class_trib=000001')
      expect(screen.getByText('(Domicílio principal do adquirente)')).toBeInTheDocument()
      expect(screen.getByLabelText('Indicador da operação (cIndOp)')).toHaveValue('100301')
    })

    it('com mais de uma opção no anexo, lista as opções sem alterar o campo travado', async () => {
      abrir({
        [`GET ${REFERENCIAS}`]: {
          status: 200,
          dados: { indop: { encontrado: true, sugestao: null, opcoes: ['050101', '050102', '100301'], item: '01.07', locais: {}, classes_possiveis: [] }, classificacao: null },
        },
      })
      fireEvent.click(await screen.findByRole('button', { name: 'Nova linha de serviço' }))

      fireEvent.click(screen.getByRole('button', { name: 'Ver sugestão do indicador e situação da classificação' }))

      expect(await screen.findByText(/mais de um indicador para esta operação/)).toBeInTheDocument()
      expect(screen.getByText('050101')).toBeInTheDocument()
      expect(screen.getByText('050102')).toBeInTheDocument()
      expect(screen.getByLabelText('Indicador da operação (cIndOp)')).toHaveValue('')
    })

    it('classificação fora da tabela oficial aparece como atenção, com a mensagem do servidor', async () => {
      abrir({
        [`GET ${REFERENCIAS}`]: {
          status: 200,
          dados: { indop: null, classificacao: { codigo: '999999', consta: false, vigente: false, mensagem: 'A classificação 999999 não consta da tabela oficial da calculadora.' } },
        },
      })
      fireEvent.click(await screen.findByRole('button', { name: 'Nova linha de serviço' }))

      fireEvent.click(screen.getByRole('button', { name: 'Ver sugestão do indicador e situação da classificação' }))

      expect(await screen.findByText('A classificação 999999 não consta da tabela oficial da calculadora.')).toBeInTheDocument()
    })

    it('mostra o erro do indicador junto do campo (E0902)', async () => {
      abrir({
        [`POST ${SERVICOS}`]: { status: 400, dados: { codigo_indicador_operacao: ['Para o código 99.03 o indicador deve ser do grupo 02XXXX. Regra E0902 da Sefin.'] } },
      })
      fireEvent.click(await screen.findByRole('button', { name: 'Nova linha de serviço' }))
      await screen.findByRole('option', { name: /170101 · NBS 106084000/ })
      digitar('Nome (uso interno)', 'Locação')
      digitar('Descrição que sai na nota', 'Locação de imóvel.')
      digitar('Serviço oficial vinculado', '9')
      digitar('Início da vigência', '2026-07-01')

      fireEvent.click(screen.getByRole('button', { name: 'Cadastrar linha de serviço' }))

      expect(await screen.findByText(/Regra E0902 da Sefin/)).toBeInTheDocument()
    })
  })

  it('desativar uma versão pede confirmação', async () => {
    const { chamadas } = abrir({ [`PATCH ${SERVICOS}3/`]: { status: 200, dados: CONSULTORIA } })

    fireEvent.click(await screen.findByRole('button', { name: 'Desativar Consultoria agrícola de 01/01/2026' }))
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Desativar' }))

    await waitFor(() => expect(chamadas.find((c) => c.metodo === 'PATCH')?.corpo).toEqual({ ativo: false }))
  })

  it('consulta a versão vigente numa data', async () => {
    const { chamadas } = abrir({ [`GET ${SERVICOS}vigente/`]: { status: 200, dados: CONSULTORIA } })
    await screen.findByText('Consultoria agrícola')

    digitar('Código nacional', '170101')
    digitar('Data', '2026-03-10')
    fireEvent.click(screen.getByRole('button', { name: 'Consultar' }))

    expect(await screen.findByText(/ISS 3\.00%, vigente de 01\/01\/2026 a 30\/06\/2026/)).toBeInTheDocument()
    const consulta = chamadas.find((c) => c.caminho === `${SERVICOS}vigente/`)
    expect(consulta.url).toContain('codigo_nacional=170101')
    expect(consulta.url).toContain('data=2026-03-10')
  })

  it('avisa na consulta vigente quando há outros serviços ativos com o mesmo código', async () => {
    abrir({ [`GET ${SERVICOS}vigente/`]: { status: 200, dados: { ...CONSULTORIA, outros_vigentes: 1 } } })
    await screen.findByText('Consultoria agrícola')

    digitar('Código nacional', '170101')
    digitar('Data', '2026-03-10')
    fireEvent.click(screen.getByRole('button', { name: 'Consultar' }))

    expect(await screen.findByText(/\+1 outro serviço vigente com este código/)).toBeInTheDocument()
  })

  it('sem versão vigente na data mostra a mensagem do servidor', async () => {
    abrir({
      [`GET ${SERVICOS}vigente/`]: { status: 404, dados: { detalhe: 'Nenhuma versão deste serviço vigente em 31/12/2025.' } },
    })
    await screen.findByText('Consultoria agrícola')
    digitar('Código nacional', '170101')

    fireEvent.click(screen.getByRole('button', { name: 'Consultar' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Nenhuma versão deste serviço vigente em 31/12/2025.')
  })

  it('quem só consulta não vê os botões de alteração', async () => {
    abrir({}, [EMPRESA_SO_CONSULTA])
    await screen.findByText('Consultoria agrícola')

    expect(screen.queryByRole('button', { name: 'Nova linha de serviço' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Editar/ })).not.toBeInTheDocument()
  })
})
