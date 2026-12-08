import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { limparEmpresaAtiva, obterEmpresaAtiva } from '../../api/empresaAtiva.js'
import { EMPRESA_A, EMPRESA_B, respostaEu } from '../../testes/apiFalsa.js'
import { montarApp, rotasAutenticado } from '../../testes/montarApp.jsx'

afterEach(() => {
  cleanup()
  limparEmpresaAtiva()
})

const ADMIN = '/api/admin-global'
const eu = respostaEu({ master: true })

const EMPRESAS_API = [
  { id: 1, razao_social: 'Empresa Alfa Ltda', cnpj: '11222333000181', cnpj_formatado: '11.222.333/0001-81', ativo: true },
  { id: 2, razao_social: 'Empresa Beta S.A.', cnpj: '11444777000161', cnpj_formatado: '11.444.777/0001-61', ativo: false },
]
const USUARIOS_API = [
  { id: 7, email: 'ana@example.com', nome: 'Ana', is_active: true, is_master: true, mfa_ativo: true },
  { id: 8, email: 'beto@example.com', nome: 'Beto', is_active: true, is_master: false, mfa_ativo: false },
]
const PERMISSOES_API = {
  permissoes: [
    { nome: 'nfse.consultar', descricao: 'Consultar NFS-e' },
    { nome: 'nfse.emitir', descricao: 'Emitir NFS-e' },
    { nome: 'nfse.cancelar', descricao: 'Cancelar NFS-e' },
  ],
  perfis: [
    { valor: 'emissor', rotulo: 'Emissor', permissoes: ['nfse.consultar', 'nfse.emitir', 'nfse.cancelar'] },
    { valor: 'consulta', rotulo: 'Consulta', permissoes: ['nfse.consultar'] },
  ],
  perfil_master: 'master',
}
const VINCULO_API = {
  id: 30,
  usuario: 8,
  usuario_email: 'beto@example.com',
  empresa: 1,
  empresa_razao_social: 'Empresa Alfa Ltda',
  empresa_cnpj: '11222333000181',
  perfil: 'emissor',
  permissoes_extras: [],
  permissoes_removidas: ['nfse.cancelar'],
  ativo: true,
}

describe('administração de empresas', () => {
  it('lista as empresas com a situação de cada uma', async () => {
    montarApp({
      rota: '/admin/empresas',
      rotasApi: rotasAutenticado({ eu, extras: { [`GET ${ADMIN}/empresas/`]: { status: 200, dados: EMPRESAS_API } } }),
    })

    const tabela = await screen.findByRole('table', { name: 'Empresas cadastradas' })
    expect(await within(tabela).findByText('11.222.333/0001-81')).toBeInTheDocument()
    expect(within(tabela).getByText('Ativa')).toBeInTheDocument()
    expect(within(tabela).getByText('Inativa')).toBeInTheDocument()
  })

  it('mostra o erro de validação do CNPJ junto do campo e não fecha o formulário', async () => {
    montarApp({
      rota: '/admin/empresas',
      rotasApi: rotasAutenticado({
        eu,
        extras: {
          [`GET ${ADMIN}/empresas/`]: { status: 200, dados: [] },
          [`POST ${ADMIN}/empresas/`]: { status: 400, dados: { cnpj: ['CNPJ inválido.'] } },
        },
      }),
    })
    fireEvent.click(await screen.findByRole('button', { name: 'Nova empresa' }))
    const formulario = screen.getByRole('form', { name: 'Nova empresa' })

    fireEvent.change(within(formulario).getByLabelText('Razão social'), { target: { value: 'Gama ME' } })
    fireEvent.change(within(formulario).getByLabelText('CNPJ'), { target: { value: '11.111.111/0001-11' } })
    fireEvent.click(within(formulario).getByRole('button', { name: 'Criar empresa' }))

    expect(await within(formulario).findByText('CNPJ inválido.')).toBeInTheDocument()
    expect(within(formulario).getByLabelText('CNPJ')).toHaveAttribute('aria-invalid', 'true')
  })

  it('cria a empresa, fecha o formulário e recarrega a lista', async () => {
    let criada = false
    const { chamadas } = montarApp({
      rota: '/admin/empresas',
      rotasApi: rotasAutenticado({
        eu,
        extras: {
          [`GET ${ADMIN}/empresas/`]: () => ({ status: 200, dados: criada ? EMPRESAS_API : [] }),
          [`POST ${ADMIN}/empresas/`]: () => {
            criada = true
            return { status: 201, dados: EMPRESAS_API[0] }
          },
        },
      }),
    })
    fireEvent.click(await screen.findByRole('button', { name: 'Nova empresa' }))
    const formulario = screen.getByRole('form', { name: 'Nova empresa' })

    fireEvent.change(within(formulario).getByLabelText('Razão social'), { target: { value: ' Empresa Alfa Ltda ' } })
    fireEvent.change(within(formulario).getByLabelText('CNPJ'), { target: { value: '11.222.333/0001-81' } })
    fireEvent.click(within(formulario).getByRole('button', { name: 'Criar empresa' }))

    const tabela = await screen.findByRole('table', { name: 'Empresas cadastradas' })
    await waitFor(() => expect(tabela).toHaveTextContent('Empresa Alfa Ltda'))
    await waitFor(() => expect(screen.queryByRole('form', { name: 'Nova empresa' })).not.toBeInTheDocument())
    const envio = chamadas.find((chamada) => chamada.metodo === 'POST')
    expect(envio.corpo).toEqual({ razao_social: 'Empresa Alfa Ltda', cnpj: '11.222.333/0001-81' })
    expect(envio.cabecalhos).not.toHaveProperty('X-Empresa') // administração é global
  })

  it('na edição o CNPJ fica bloqueado e só a razão social é enviada', async () => {
    const { chamadas } = montarApp({
      rota: '/admin/empresas',
      rotasApi: rotasAutenticado({
        eu,
        extras: {
          [`GET ${ADMIN}/empresas/`]: { status: 200, dados: EMPRESAS_API },
          [`PATCH ${ADMIN}/empresas/1/`]: { status: 200, dados: EMPRESAS_API[0] },
        },
      }),
    })
    fireEvent.click(await screen.findByRole('button', { name: 'Editar Empresa Alfa Ltda' }))
    const formulario = screen.getByRole('form', { name: 'Editar empresa' })
    expect(within(formulario).getByLabelText('CNPJ')).toBeDisabled()

    fireEvent.change(within(formulario).getByLabelText('Razão social'), { target: { value: 'Alfa Agro Ltda' } })
    fireEvent.click(within(formulario).getByRole('button', { name: 'Salvar' }))

    await waitFor(() => expect(chamadas.some((chamada) => chamada.metodo === 'PATCH')).toBe(true))
    expect(chamadas.find((chamada) => chamada.metodo === 'PATCH').corpo).toEqual({ razao_social: 'Alfa Agro Ltda' })
  })

  it('permite cadastrar e alterar o Nome fantasia da empresa', async () => {
    const comFantasia = { ...EMPRESAS_API[0], nome_fantasia: 'Grupo Alfa' }
    const { chamadas } = montarApp({
      rota: '/admin/empresas',
      rotasApi: rotasAutenticado({
        eu,
        extras: {
          [`GET ${ADMIN}/empresas/`]: { status: 200, dados: [comFantasia] },
          [`POST ${ADMIN}/empresas/`]: { status: 201, dados: comFantasia },
          [`PATCH ${ADMIN}/empresas/1/`]: { status: 200, dados: comFantasia },
        },
      }),
    })

    const tabela = await screen.findByRole('table', { name: 'Empresas cadastradas' })
    expect(await within(tabela).findByText('Grupo Alfa')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Nova empresa' }))
    const formNovo = screen.getByRole('form', { name: 'Nova empresa' })
    fireEvent.change(within(formNovo).getByLabelText('Razão social'), { target: { value: 'Empresa Nova Ltda' } })
    fireEvent.change(within(formNovo).getByLabelText('Nome fantasia'), { target: { value: '  Nova Matriz  ' } })
    fireEvent.change(within(formNovo).getByLabelText('CNPJ'), { target: { value: '11.222.333/0001-81' } })
    fireEvent.click(within(formNovo).getByRole('button', { name: 'Criar empresa' }))

    await waitFor(() => expect(chamadas.some((chamada) => chamada.metodo === 'POST')).toBe(true))
    expect(chamadas.find((chamada) => chamada.metodo === 'POST').corpo).toEqual({
      razao_social: 'Empresa Nova Ltda',
      nome_fantasia: 'Nova Matriz',
      cnpj: '11.222.333/0001-81',
    })

    fireEvent.click(await screen.findByRole('button', { name: 'Editar Empresa Alfa Ltda' }))
    const formEditar = screen.getByRole('form', { name: 'Editar empresa' })
    expect(within(formEditar).getByLabelText('Nome fantasia')).toHaveValue('Grupo Alfa')
    fireEvent.change(within(formEditar).getByLabelText('Nome fantasia'), { target: { value: 'Alfa Matriz' } })
    fireEvent.click(within(formEditar).getByRole('button', { name: 'Salvar' }))

    await waitFor(() => expect(chamadas.some((chamada) => chamada.metodo === 'PATCH')).toBe(true))
    expect(chamadas.find((chamada) => chamada.metodo === 'PATCH').corpo).toEqual({
      razao_social: 'Empresa Alfa Ltda',
      nome_fantasia: 'Alfa Matriz',
    })
  })

  it('desativar pede confirmação; cancelar não altera nada', async () => {
    const { chamadas } = montarApp({
      rota: '/admin/empresas',
      rotasApi: rotasAutenticado({
        eu,
        extras: {
          [`GET ${ADMIN}/empresas/`]: { status: 200, dados: EMPRESAS_API },
          [`PATCH ${ADMIN}/empresas/1/`]: { status: 200, dados: EMPRESAS_API[0] },
        },
      }),
    })

    fireEvent.click(await screen.findByRole('button', { name: 'Desativar Empresa Alfa Ltda' }))
    const dialogo = await screen.findByRole('dialog', { name: 'Desativar empresa?' })
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Cancelar' }))
    await waitFor(() => expect(dialogo).not.toBeInTheDocument())
    expect(chamadas.some((chamada) => chamada.metodo === 'PATCH')).toBe(false)

    fireEvent.click(screen.getByRole('button', { name: 'Desativar Empresa Alfa Ltda' }))
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Desativar' }))

    await waitFor(() => expect(chamadas.find((chamada) => chamada.metodo === 'PATCH')?.corpo).toEqual({ ativo: false }))
  })

  it('trocar de empresa com formulário alterado pede confirmação e mantém a empresa se cancelar', async () => {
    montarApp({
      rota: '/admin/empresas',
      rotasApi: rotasAutenticado({
        eu,
        extras: { [`GET ${ADMIN}/empresas/`]: { status: 200, dados: EMPRESAS_API } },
      }),
    })
    fireEvent.click(await screen.findByRole('button', { name: 'Nova empresa' }))
    fireEvent.change(screen.getByLabelText('Razão social'), { target: { value: 'Rascunho' } })

    fireEvent.click(screen.getByRole('combobox', { name: 'Empresa ativa' }))
    fireEvent.mouseDown(await screen.findByRole('option', { name: /Empresa Beta/ }))
    const dialogo = await screen.findByRole('dialog', { name: 'Trocar de empresa?' })
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Continuar editando' }))

    await waitFor(() => expect(dialogo).not.toBeInTheDocument())
    expect(obterEmpresaAtiva()).toBe(EMPRESA_A.id)
    expect(screen.getByLabelText('Razão social')).toHaveValue('Rascunho')

    fireEvent.click(screen.getByRole('combobox', { name: 'Empresa ativa' }))
    fireEvent.mouseDown(await screen.findByRole('option', { name: /Empresa Beta/ }))
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Trocar e descartar' }))

    await waitFor(() => expect(obterEmpresaAtiva()).toBe(EMPRESA_B.id))
  })

  it('lista e vincula serviços oficiais ao criar e editar empresa', async () => {
    const servicoOficial = {
      id: 7,
      codigo_cnae: '6201501',
      cnae_formatado: '6201-5/01',
      codigo_tributacao_nacional: '010101',
      descricao_item_lc116: 'Análise e desenvolvimento de sistemas',
      nbs: '115021000',
      cst_ibs_cbs: '000',
      c_class_trib: '000001',
      codigo_indicador_operacao: '100301',
    }
    const { chamadas } = montarApp({
      rota: '/admin/empresas',
      rotasApi: rotasAutenticado({
        eu,
        extras: {
          [`GET ${ADMIN}/empresas/`]: { status: 200, dados: [{ ...EMPRESAS_API[0], servicos_oficiais: [] }] },
          [`GET ${ADMIN}/empresas/servicos-oficiais/`]: { status: 200, dados: [servicoOficial] },
          [`POST ${ADMIN}/empresas/`]: { status: 201, dados: { ...EMPRESAS_API[0], servicos_oficiais: [7] } },
          [`PATCH ${ADMIN}/empresas/1/`]: { status: 200, dados: { ...EMPRESAS_API[0], servicos_oficiais: [7] } },
        },
      }),
    })

    fireEvent.click(await screen.findByRole('button', { name: 'Nova empresa' }))
    const formNovo = screen.getByRole('form', { name: 'Nova empresa' })
    fireEvent.click(within(formNovo).getByRole('tab', { name: 'Serviços oficiais' }))
    const caixa = await within(formNovo).findByRole('checkbox', { name: /115021000/ })
    fireEvent.click(caixa)
    fireEvent.click(within(formNovo).getByRole('tab', { name: 'Dados cadastrais' }))
    fireEvent.change(within(formNovo).getByLabelText('Razão social'), { target: { value: 'Empresa Serviços Ltda' } })
    fireEvent.change(within(formNovo).getByLabelText('CNPJ'), { target: { value: '11.222.333/0001-81' } })
    fireEvent.click(within(formNovo).getByRole('button', { name: 'Criar empresa' }))

    await waitFor(() => expect(chamadas.some((chamada) => chamada.metodo === 'POST')).toBe(true))
    expect(chamadas.find((chamada) => chamada.metodo === 'POST').corpo).toEqual({
      razao_social: 'Empresa Serviços Ltda',
      cnpj: '11.222.333/0001-81',
      servicos_oficiais: [7],
    })

    fireEvent.click(await screen.findByRole('button', { name: 'Editar Empresa Alfa Ltda' }))
    const formEditar = screen.getByRole('form', { name: 'Editar empresa' })
    fireEvent.click(within(formEditar).getByRole('tab', { name: 'Serviços oficiais' }))
    fireEvent.click(within(formEditar).getByRole('checkbox', { name: /115021000/ }))
    fireEvent.click(within(formEditar).getByRole('button', { name: 'Salvar' }))

    await waitFor(() => expect(chamadas.some((chamada) => chamada.metodo === 'PATCH')).toBe(true))
    expect(chamadas.find((chamada) => chamada.metodo === 'PATCH').corpo).toEqual({
      razao_social: 'Empresa Alfa Ltda',
      servicos_oficiais: [7],
    })
  })

  it('preenche dados completos do Cartão CNPJ nas abas, filtra serviços por CNAE e muda para aba com erro', async () => {
    const referencias = {
      portes: [
        { valor: 'mei', rotulo: 'MEI (Microempreendedor Individual)' },
        { valor: 'me', rotulo: 'ME (Microempresa)' },
      ],
      formas_apuracao: [
        { valor: 'simples_nacional', rotulo: 'Simples Nacional (ME ou EPP)' },
        { valor: 'outro', rotulo: 'Outro' },
      ],
      regimes_apuracao_simples: [{ valor: 1, rotulo: 'Tributos federais e municipal pelo Simples' }],
      naturezas_juridicas: [{ codigo: '2062', codigo_formatado: '206-2', descricao: 'Sociedade Empresária Limitada', grupo: 'Entidades Empresariais' }],
      cnaes: [
        { codigo: '6201501', codigo_formatado: '6201-5/01', descricao: 'Desenvolvimento de programas de computador sob encomenda' },
        { codigo: '6202300', codigo_formatado: '6202-3/00', descricao: 'Desenvolvimento e licenciamento de programas de computador customizáveis' },
      ],
    }
    const servicosCatalogo = [
      {
        id: 7,
        codigo_cnae: '6201501',
        cnae_formatado: '6201-5/01',
        codigo_tributacao_nacional: '010101',
        descricao_item_lc116: 'Desenvolvimento sob encomenda',
        nbs: '115021000',
        c_class_trib: '000001',
        codigo_indicador_operacao: '100301',
      },
      {
        id: 8,
        codigo_cnae: '6920601',
        cnae_formatado: '6920-6/01',
        codigo_tributacao_nacional: '171901',
        descricao_item_lc116: 'Contabilidade',
        nbs: '113019000',
        c_class_trib: '000001',
        codigo_indicador_operacao: '100301',
      },
    ]
    let tentativa = 0
    const { chamadas } = montarApp({
      rota: '/admin/empresas',
      rotasApi: rotasAutenticado({
        eu,
        extras: {
          [`GET ${ADMIN}/empresas/`]: { status: 200, dados: [] },
          [`GET ${ADMIN}/empresas/referencias-cadastrais/`]: { status: 200, dados: referencias },
          [`GET ${ADMIN}/empresas/servicos-oficiais/`]: { status: 200, dados: servicosCatalogo },
          [`GET ${ADMIN}/empresas/municipios/`]: {
            status: 200,
            dados: [{ codigo: '2903201', nome: 'Barreiras', uf: 'BA' }],
          },
          [`POST ${ADMIN}/empresas/`]: () => {
            tentativa += 1
            if (tentativa === 1) return { status: 400, dados: { cep: ['O CEP deve ter 8 dígitos.'] } }
            return { status: 201, dados: EMPRESAS_API[0] }
          },
        },
      }),
    })

    fireEvent.click(await screen.findByRole('button', { name: 'Nova empresa' }))
    const form = screen.getByRole('form', { name: 'Nova empresa' })
    await waitFor(() => expect(within(form).getByRole('option', { name: /ME \(Microempresa\)/ })).toBeInTheDocument())

    fireEvent.change(within(form).getByLabelText('CNPJ'), { target: { value: '11222333000181' } })
    fireEvent.change(within(form).getByLabelText('Data de abertura'), { target: { value: '2020-03-15' } })
    fireEvent.change(within(form).getByLabelText('Razão social'), { target: { value: 'Alfa Software Ltda' } })
    fireEvent.change(within(form).getByLabelText('Nome fantasia'), { target: { value: 'Alfa Tech' } })
    fireEvent.change(within(form).getByLabelText('Porte'), { target: { value: 'me' } })

    fireEvent.click(within(form).getByRole('combobox', { name: 'Natureza jurídica' }))
    fireEvent.mouseDown(await screen.findByRole('option', { name: /206-2/ }))

    fireEvent.click(within(form).getByRole('combobox', { name: 'CNAE principal' }))
    fireEvent.mouseDown(await screen.findByRole('option', { name: /6201-5\/01/ }))

    fireEvent.click(within(form).getByRole('combobox', { name: 'CNAEs secundários' }))
    fireEvent.mouseDown(await screen.findByRole('option', { name: /6202-3\/00/ }))

    // Aba Serviços oficiais filtra pelo CNAE principal/secundário por padrão e permite exibir outros CNAEs.
    fireEvent.click(within(form).getByRole('tab', { name: 'Serviços oficiais' }))
    expect(within(form).getByRole('checkbox', { name: /010101/ })).toBeInTheDocument()
    expect(within(form).queryByRole('checkbox', { name: /171901/ })).not.toBeInTheDocument()
    fireEvent.click(within(form).getByRole('checkbox', { name: 'Exibir serviços oficiais de outros CNAEs' }))
    expect(within(form).getByRole('checkbox', { name: /171901/ })).toBeInTheDocument()
    fireEvent.click(within(form).getByRole('checkbox', { name: /010101/ }))

    // Aba Tributação marca Simples Nacional e regime 1.
    fireEvent.click(within(form).getByRole('tab', { name: 'Tributação' }))
    fireEvent.change(within(form).getByLabelText('Forma de apuração de imposto'), { target: { value: 'simples_nacional' } })
    expect(within(form).getByLabelText('Optante pelo Simples Nacional')).toHaveValue('sim')
    fireEvent.change(within(form).getByLabelText('Regime de apuração do Simples'), { target: { value: '1' } })

    // Volta para Dados cadastrais e submete com erro na aba Endereço e contato (CEP inválido) para checar troca de aba.
    fireEvent.click(within(form).getByRole('tab', { name: 'Dados cadastrais' }))
    fireEvent.click(within(form).getByRole('button', { name: 'Criar empresa' }))

    expect(await within(form).findByText('O CEP deve ter 8 dígitos.')).toBeInTheDocument()
    expect(within(form).getByRole('tab', { name: 'Endereço e contato' })).toHaveAttribute('aria-selected', 'true')

    fireEvent.change(within(form).getByLabelText('CEP'), { target: { value: '47800000' } })
    fireEvent.change(within(form).getByLabelText('Logradouro'), { target: { value: 'Rua Central' } })
    fireEvent.change(within(form).getByLabelText('Inscrição municipal'), { target: { value: '12345' } })
    fireEvent.change(within(form).getByLabelText('Município'), { target: { value: 'Barreiras' } })
    fireEvent.mouseDown(await within(form).findByRole('option', { name: /Barreiras\/BA/ }, { timeout: 2000 }))
    fireEvent.click(within(form).getByRole('button', { name: 'Criar empresa' }))

    await waitFor(() => expect(chamadas.filter((c) => c.metodo === 'POST')).toHaveLength(2))
    const ultimoEnvio = chamadas.filter((c) => c.metodo === 'POST')[1].corpo
    expect(ultimoEnvio).toEqual({
      razao_social: 'Alfa Software Ltda',
      cnpj: '11.222.333/0001-81',
      nome_fantasia: 'Alfa Tech',
      data_abertura: '2020-03-15',
      porte: 'me',
      codigo_natureza_juridica: '2062',
      cnae_principal: '6201501',
      cnaes_secundarios: ['6202300'],
      cep: '47800-000',
      logradouro: 'Rua Central',
      codigo_municipio: '2903201',
      inscricao_municipal: '12345',
      optante_simples: true,
      forma_apuracao: 'simples_nacional',
      regime_apuracao_simples: 1,
      servicos_oficiais: [7],
    })
  })
})

describe('administração de usuários', () => {
  const rotasUsuarios = (extras = {}) =>
    rotasAutenticado({ eu, extras: { [`GET ${ADMIN}/usuarios/`]: { status: 200, dados: USUARIOS_API }, ...extras } })

  it('lista usuários com papel, 2FA e situação', async () => {
    montarApp({ rota: '/admin/usuarios', rotasApi: rotasUsuarios() })

    const tabela = await screen.findByRole('table', { name: 'Usuários cadastrados' })
    expect(await within(tabela).findByText('beto@example.com')).toBeInTheDocument()
    expect(within(tabela).getByText('Não configurado')).toBeInTheDocument()
  })

  it('o Master não consegue desativar o próprio usuário pela tela', async () => {
    montarApp({ rota: '/admin/usuarios', rotasApi: rotasUsuarios() })

    const proprio = await screen.findByRole('button', { name: 'Desativar ana@example.com' })

    expect(proprio).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Desativar beto@example.com' })).toBeEnabled()
  })

  it('cria usuário sem enviar senha quando ela fica em branco', async () => {
    const { chamadas } = montarApp({
      rota: '/admin/usuarios',
      rotasApi: rotasUsuarios({ [`POST ${ADMIN}/usuarios/`]: { status: 201, dados: USUARIOS_API[1] } }),
    })
    fireEvent.click(await screen.findByRole('button', { name: 'Novo usuário' }))
    const formulario = screen.getByRole('form', { name: 'Novo usuário' })

    fireEvent.change(within(formulario).getByLabelText('E-mail'), { target: { value: ' Carla@Example.com ' } })
    fireEvent.change(within(formulario).getByLabelText('Nome'), { target: { value: 'Carla' } })
    fireEvent.click(within(formulario).getByRole('button', { name: 'Criar usuário' }))

    await waitFor(() => expect(chamadas.some((chamada) => chamada.metodo === 'POST')).toBe(true))
    expect(chamadas.find((chamada) => chamada.metodo === 'POST').corpo).toEqual({
      email: 'Carla@Example.com',
      nome: 'Carla',
      is_master: false,
    })
  })

  it('mostra o erro de e-mail duplicado junto do campo', async () => {
    montarApp({
      rota: '/admin/usuarios',
      rotasApi: rotasUsuarios({
        [`POST ${ADMIN}/usuarios/`]: { status: 400, dados: { email: ['Já existe um usuário com este e-mail.'] } },
      }),
    })
    fireEvent.click(await screen.findByRole('button', { name: 'Novo usuário' }))
    const formulario = screen.getByRole('form', { name: 'Novo usuário' })

    fireEvent.change(within(formulario).getByLabelText('E-mail'), { target: { value: 'ana@example.com' } })
    fireEvent.click(within(formulario).getByRole('button', { name: 'Criar usuário' }))

    expect(await within(formulario).findByText('Já existe um usuário com este e-mail.')).toBeInTheDocument()
  })
})

describe('administração de vínculos', () => {
  const rotasVinculos = (extras = {}) =>
    rotasAutenticado({
      eu,
      extras: {
        [`GET ${ADMIN}/vinculos/`]: { status: 200, dados: [VINCULO_API] },
        [`GET ${ADMIN}/usuarios/`]: { status: 200, dados: USUARIOS_API },
        [`GET ${ADMIN}/empresas/`]: { status: 200, dados: EMPRESAS_API },
        [`GET ${ADMIN}/permissoes/`]: { status: 200, dados: PERMISSOES_API },
        ...extras,
      },
    })

  it('lista os vínculos com o perfil de cada um', async () => {
    montarApp({ rota: '/admin/vinculos', rotasApi: rotasVinculos() })

    const tabela = await screen.findByRole('table', { name: 'Vínculos entre usuários e empresas' })
    expect(await within(tabela).findByText('beto@example.com')).toBeInTheDocument()
    expect(within(tabela).getByText('Emissor')).toBeInTheDocument()
  })

  it('filtrar por empresa envia o filtro à API', async () => {
    const { chamadas } = montarApp({ rota: '/admin/vinculos', rotasApi: rotasVinculos() })
    await screen.findByRole('table', { name: 'Vínculos entre usuários e empresas' })

    fireEvent.click(screen.getByRole('combobox', { name: 'Filtrar por empresa' }))
    fireEvent.mouseDown(await screen.findByRole('option', { name: /Empresa Alfa/ }))

    await waitFor(() =>
      expect(chamadas.some((chamada) => chamada.caminho === `${ADMIN}/vinculos/` && chamada.url.includes('empresa=1'))).toBe(true),
    )
  })

  it('concede acesso escolhendo usuário, empresa, perfil e removendo uma permissão do perfil', async () => {
    const { chamadas } = montarApp({
      rota: '/admin/vinculos',
      rotasApi: rotasVinculos({ [`POST ${ADMIN}/vinculos/`]: { status: 201, dados: VINCULO_API } }),
    })
    await screen.findByRole('table', { name: 'Vínculos entre usuários e empresas' })
    await waitFor(() => expect(screen.getByRole('button', { name: 'Novo vínculo' })).toBeEnabled())
    fireEvent.click(screen.getByRole('button', { name: 'Novo vínculo' }))
    const formulario = screen.getByRole('form', { name: 'Novo vínculo' })

    fireEvent.click(within(formulario).getByRole('combobox', { name: 'Usuário' }))
    fireEvent.mouseDown(await screen.findByRole('option', { name: /beto@example.com/ }))
    fireEvent.click(within(formulario).getByRole('combobox', { name: 'Empresa' }))
    fireEvent.mouseDown(await screen.findByRole('option', { name: /Empresa Alfa/ }))
    fireEvent.change(within(formulario).getByLabelText('Perfil'), { target: { value: 'emissor' } })
    fireEvent.click(within(formulario).getByRole('combobox', { name: 'Permissões removidas' }))
    fireEvent.mouseDown(await screen.findByRole('option', { name: /nfse.cancelar/ })) // retira do perfil
    fireEvent.click(within(formulario).getByRole('button', { name: 'Conceder acesso' }))

    await waitFor(() => expect(chamadas.some((chamada) => chamada.metodo === 'POST')).toBe(true))
    expect(chamadas.find((chamada) => chamada.metodo === 'POST').corpo).toEqual({
      usuario: 8,
      empresa: 1,
      perfil: 'emissor',
      permissoes_extras: [],
      permissoes_removidas: ['nfse.cancelar'],
    })
  })

  it('exige escolher usuário e empresa antes de enviar', async () => {
    const { chamadas } = montarApp({ rota: '/admin/vinculos', rotasApi: rotasVinculos() })
    await screen.findByRole('table', { name: 'Vínculos entre usuários e empresas' })
    await waitFor(() => expect(screen.getByRole('button', { name: 'Novo vínculo' })).toBeEnabled())
    fireEvent.click(screen.getByRole('button', { name: 'Novo vínculo' }))

    fireEvent.click(screen.getByRole('button', { name: 'Conceder acesso' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Escolha o usuário e a empresa.')
    expect(chamadas.some((chamada) => chamada.metodo === 'POST')).toBe(false)
  })

  it('ao trocar o perfil, descarta ajustes que deixam de fazer sentido', async () => {
    montarApp({ rota: '/admin/vinculos', rotasApi: rotasVinculos() })
    fireEvent.click(await screen.findByRole('button', { name: /Editar vínculo de beto@example.com/ }))
    const formulario = screen.getByRole('form', { name: 'Editar vínculo' })
    expect(within(formulario).getByRole('button', { name: 'Remover nfse.cancelar' })).toBeInTheDocument()

    fireEvent.change(within(formulario).getByLabelText('Perfil'), { target: { value: 'consulta' } })

    // No perfil Consulta, nfse.cancelar nunca vinha do perfil: não há mais o que remover dele.
    expect(within(formulario).queryByRole('button', { name: 'Remover nfse.cancelar' })).not.toBeInTheDocument()
    // E passa a ser oferecida como permissão extra.
    fireEvent.click(within(formulario).getByRole('combobox', { name: 'Permissões extras' }))
    expect(await screen.findByRole('option', { name: /nfse.cancelar/ })).toBeInTheDocument()
  })

  it('oferece como extras só o que o perfil não inclui, e como remoção só o que ele inclui', async () => {
    montarApp({ rota: '/admin/vinculos', rotasApi: rotasVinculos() })
    fireEvent.click(await screen.findByRole('button', { name: /Editar vínculo de beto@example.com/ }))
    const formulario = screen.getByRole('form', { name: 'Editar vínculo' })

    fireEvent.click(within(formulario).getByRole('combobox', { name: 'Permissões removidas' }))

    const lista = await screen.findByRole('listbox', { name: 'Permissões removidas' })
    expect(within(lista).getAllByRole('option')).toHaveLength(3) // emissor tem as três do catálogo de teste
  })

  it('revogar acesso pede confirmação e envia ativo=false', async () => {
    const { chamadas } = montarApp({
      rota: '/admin/vinculos',
      rotasApi: rotasVinculos({ [`PATCH ${ADMIN}/vinculos/30/`]: { status: 200, dados: VINCULO_API } }),
    })

    fireEvent.click(await screen.findByRole('button', { name: /Revogar vínculo de beto@example.com/ }))
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Revogar acesso?' })).getByRole('button', { name: 'Revogar acesso' }))

    await waitFor(() => expect(chamadas.find((chamada) => chamada.metodo === 'PATCH')?.corpo).toEqual({ ativo: false }))
  })
})
