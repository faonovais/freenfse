import { useEffect, useMemo, useState } from 'react'
import { empresas } from '../../api/admin.js'
import Abas from '../../components/Abas.jsx'
import CabecalhoColuna from '../../components/CabecalhoColuna.jsx'
import Campo from '../../components/Campo.jsx'
import CampoSelecao from '../../components/CampoSelecao.jsx'
import SelectBusca from '../../components/SelectBusca.jsx'
import SelectMultiBusca from '../../components/SelectMultiBusca.jsx'
import SeletorMunicipio from '../../components/SeletorMunicipio.jsx'
import { useConfirmacao } from '../../contexts/ConfirmacaoContext.jsx'
import { useFormularioSujo } from '../../hooks/useFormularioSujo.js'
import { useGridLocal } from '../../hooks/useGridLocal.js'
import { useLista } from '../../hooks/useLista.js'
import { errosPorCampo, mensagemErro } from '../../utils/erros.js'
import { apenasDigitos, mascararCep, mascararCnae, mascararCnpj, mascararTelefone } from '../../utils/mascaras.js'

const PORTES_PADRAO = [
  { valor: 'mei', rotulo: 'MEI (Microempreendedor Individual)' },
  { valor: 'me', rotulo: 'ME (Microempresa)' },
  { valor: 'epp', rotulo: 'EPP (Empresa de Pequeno Porte)' },
  { valor: 'demais', rotulo: 'Demais' },
]

const FORMAS_APURACAO_PADRAO = [
  { valor: 'mei', rotulo: 'MEI (SIMEI)' },
  { valor: 'simples_nacional', rotulo: 'Simples Nacional (ME ou EPP)' },
  { valor: 'lucro_presumido', rotulo: 'Lucro presumido' },
  { valor: 'lucro_real', rotulo: 'Lucro real' },
  { valor: 'imune_isenta', rotulo: 'Imune ou isenta' },
  { valor: 'outro', rotulo: 'Outro' },
]

const REGIMES_SIMPLES_PADRAO = [
  { valor: 1, rotulo: 'Tributos federais e municipal pelo Simples' },
  { valor: 2, rotulo: 'Federais pelo Simples e ISSQN fora do Simples' },
  { valor: 3, rotulo: 'Federais e municipal fora do Simples' },
]

const CAMPOS_POR_ABA = {
  cadastrais: [
    'cnpj',
    'razao_social',
    'nome_fantasia',
    'nome_exibicao',
    'data_abertura',
    'porte',
    'codigo_natureza_juridica',
    'cnae_principal',
    'cnaes_secundarios',
  ],
  endereco: [
    'cep',
    'logradouro',
    'numero',
    'complemento',
    'bairro',
    'codigo_municipio',
    'inscricao_municipal',
    'email',
    'telefone',
  ],
  tributacao: ['optante_simples', 'forma_apuracao', 'regime_apuracao_simples'],
  servicos: ['servicos_oficiais'],
}

const ORDEM_ABAS = ['cadastrais', 'endereco', 'tributacao', 'servicos']

function listasIguais(a, b) {
  if (a.length !== b.length) return false
  return a.every((item, indice) => item === b[indice])
}

function FormEmpresa({ empresa, servicosOficiaisDisponiveis = [], referencias, aoSalvar, aoCancelar }) {
  const novo = !empresa.id
  const razaoInicial = empresa.razao_social ?? ''
  const fantasiaInicial = empresa.nome_fantasia ?? empresa.nome_exibicao ?? ''
  const dataAberturaInicial = empresa.data_abertura ?? ''
  const porteInicial = empresa.porte ?? ''
  const naturezaInicial = empresa.codigo_natureza_juridica ?? ''
  const cnaePrincipalInicial = empresa.cnae_principal ?? ''
  const cnaesSecundariosInicial = useMemo(() => empresa.cnaes_secundarios ?? [], [empresa.cnaes_secundarios])
  const cepInicial = mascararCep(empresa.cep ?? '')
  const logradouroInicial = empresa.logradouro ?? ''
  const numeroInicial = empresa.numero ?? ''
  const complementoInicial = empresa.complemento ?? ''
  const bairroInicial = empresa.bairro ?? ''
  const municipioInicial = empresa.codigo_municipio ?? ''
  const inscricaoInicial = empresa.inscricao_municipal ?? ''
  const emailInicial = empresa.email ?? ''
  const telefoneInicial = mascararTelefone(empresa.telefone ?? '')
  const optanteInicial = Boolean(empresa.optante_simples)
  const formaInicial = empresa.forma_apuracao ?? 'outro'
  const regimeInicial = empresa.regime_apuracao_simples != null ? String(empresa.regime_apuracao_simples) : ''
  const servicosIniciais = useMemo(() => empresa.servicos_oficiais ?? [], [empresa.servicos_oficiais])

  const [abaAtiva, setAbaAtiva] = useState('cadastrais')
  const [razaoSocial, setRazaoSocial] = useState(razaoInicial)
  const [nomeFantasia, setNomeFantasia] = useState(fantasiaInicial)
  const [cnpj, setCnpj] = useState(mascararCnpj(empresa.cnpj_formatado ?? empresa.cnpj ?? ''))
  const [dataAbertura, setDataAbertura] = useState(dataAberturaInicial)
  const [porte, setPorte] = useState(porteInicial)
  const [codigoNatureza, setCodigoNatureza] = useState(naturezaInicial)
  const [cnaePrincipal, setCnaePrincipal] = useState(cnaePrincipalInicial)
  const [cnaesSecundarios, setCnaesSecundarios] = useState(cnaesSecundariosInicial)

  const [cep, setCep] = useState(cepInicial)
  const [logradouro, setLogradouro] = useState(logradouroInicial)
  const [numero, setNumero] = useState(numeroInicial)
  const [complemento, setComplemento] = useState(complementoInicial)
  const [bairro, setBairro] = useState(bairroInicial)
  const [codigoMunicipio, setCodigoMunicipio] = useState(municipioInicial)
  const [inscricaoMunicipal, setInscricaoMunicipal] = useState(inscricaoInicial)
  const [email, setEmail] = useState(emailInicial)
  const [telefone, setTelefone] = useState(telefoneInicial)

  const [optanteSimples, setOptanteSimples] = useState(optanteInicial)
  const [formaApuracao, setFormaApuracao] = useState(formaInicial)
  const [regimeApuracaoSimples, setRegimeApuracaoSimples] = useState(regimeInicial)

  const [servicosOficiais, setServicosOficiais] = useState(servicosIniciais)
  const [servicosAlterados, setServicosAlterados] = useState(false)
  const [exibirOutrosCnaes, setExibirOutrosCnaes] = useState(false)

  const [erros, setErros] = useState({})
  const [erroGeral, setErroGeral] = useState('')
  const [salvando, setSalvando] = useState(false)
  const [salvo, setSalvo] = useState(false)

  const opcoesNaturezas = useMemo(() => {
    const lista = (referencias.naturezas_juridicas ?? []).map((item) => ({
      valor: item.codigo,
      rotulo: `${item.codigo_formatado} — ${item.descricao}`,
      detalhe: item.grupo,
      busca: item.codigo,
    }))
    if (codigoNatureza && !lista.some((item) => item.valor === codigoNatureza)) {
      lista.unshift({
        valor: codigoNatureza,
        rotulo: empresa.natureza_juridica_descricao
          ? `${empresa.natureza_juridica_formatada || codigoNatureza} — ${empresa.natureza_juridica_descricao}`
          : empresa.natureza_juridica_formatada || codigoNatureza,
      })
    }
    return lista
  }, [referencias.naturezas_juridicas, codigoNatureza, empresa.natureza_juridica_descricao, empresa.natureza_juridica_formatada])

  const opcoesCnaes = useMemo(() => {
    const lista = (referencias.cnaes ?? []).map((item) => ({
      valor: item.codigo,
      rotulo: `${item.codigo_formatado} — ${item.descricao}`,
      busca: item.codigo,
    }))
    const garantir = (codigo, rotuloExtra = '') => {
      if (codigo && !lista.some((item) => item.valor === codigo)) {
        lista.unshift({
          valor: codigo,
          rotulo: rotuloExtra || mascararCnae(codigo),
        })
      }
    }
    if (empresa.cnae_principal) {
      const rotuloPrincipal = empresa.cnae_principal_descricao
        ? `${empresa.cnae_principal_formatado || mascararCnae(empresa.cnae_principal)} — ${empresa.cnae_principal_descricao}`
        : empresa.cnae_principal_formatado || mascararCnae(empresa.cnae_principal)
      garantir(empresa.cnae_principal, rotuloPrincipal)
    }
    cnaesSecundariosInicial.forEach((codigo) => garantir(codigo))
    return lista
  }, [referencias.cnaes, empresa.cnae_principal, empresa.cnae_principal_descricao, empresa.cnae_principal_formatado, cnaesSecundariosInicial])

  const opcoesCnaesSecundarios = useMemo(
    () => opcoesCnaes.filter((item) => item.valor !== cnaePrincipal),
    [opcoesCnaes, cnaePrincipal],
  )

  const cnaesEmpresa = useMemo(() => {
    const conjunto = new Set()
    const principal = apenasDigitos(cnaePrincipal, 7)
    if (principal) conjunto.add(principal)
    cnaesSecundarios.forEach((cod) => {
      const limpo = apenasDigitos(cod, 7)
      if (limpo) conjunto.add(limpo)
    })
    return conjunto
  }, [cnaePrincipal, cnaesSecundarios])

  const temCnaesDefinidos = cnaesEmpresa.size > 0
  const servicosVisiveis = useMemo(() => {
    if (!temCnaesDefinidos || exibirOutrosCnaes) return servicosOficiaisDisponiveis
    return servicosOficiaisDisponiveis.filter(
      (servico) => cnaesEmpresa.has(servico.codigo_cnae) || servicosOficiais.includes(servico.id),
    )
  }, [temCnaesDefinidos, exibirOutrosCnaes, servicosOficiaisDisponiveis, cnaesEmpresa, servicosOficiais])

  const sujo =
    !salvo &&
    (razaoSocial !== razaoInicial ||
      nomeFantasia !== fantasiaInicial ||
      (novo && cnpj !== '') ||
      dataAbertura !== dataAberturaInicial ||
      porte !== porteInicial ||
      codigoNatureza !== naturezaInicial ||
      cnaePrincipal !== cnaePrincipalInicial ||
      !listasIguais(cnaesSecundarios, cnaesSecundariosInicial) ||
      cep !== cepInicial ||
      logradouro !== logradouroInicial ||
      numero !== numeroInicial ||
      complemento !== complementoInicial ||
      bairro !== bairroInicial ||
      codigoMunicipio !== municipioInicial ||
      inscricaoMunicipal !== inscricaoInicial ||
      email !== emailInicial ||
      telefone !== telefoneInicial ||
      optanteSimples !== optanteInicial ||
      formaApuracao !== formaInicial ||
      regimeApuracaoSimples !== regimeInicial ||
      servicosAlterados)
  useFormularioSujo(sujo)

  function alterarPorte(novoPorte) {
    setPorte(novoPorte)
    if (novoPorte === 'mei') {
      setOptanteSimples(true)
      setFormaApuracao('mei')
      setRegimeApuracaoSimples('')
    }
  }

  function alterarOptanteSimples(valor) {
    const marcado = valor === 'sim'
    setOptanteSimples(marcado)
    if (!marcado && (formaApuracao === 'simples_nacional' || formaApuracao === 'mei')) {
      setFormaApuracao('outro')
      setRegimeApuracaoSimples('')
    } else if (marcado && (formaApuracao === 'outro' || !formaApuracao)) {
      setFormaApuracao(porte === 'mei' ? 'mei' : 'simples_nacional')
    }
  }

  function alterarFormaApuracao(novaForma) {
    setFormaApuracao(novaForma)
    if (novaForma === 'mei') {
      setOptanteSimples(true)
      setPorte('mei')
      setRegimeApuracaoSimples('')
    } else if (novaForma === 'simples_nacional') {
      setOptanteSimples(true)
    } else {
      setRegimeApuracaoSimples('')
      setOptanteSimples(false)
    }
  }

  function alterarCnaePrincipal(novoCnae) {
    setCnaePrincipal(novoCnae)
    if (novoCnae) {
      setCnaesSecundarios((atual) => atual.filter((item) => item !== novoCnae))
    }
  }

  function alternarServicoOficial(id) {
    setServicosAlterados(true)
    setServicosOficiais((atual) => (atual.includes(id) ? atual.filter((item) => item !== id) : [...atual, id]))
  }

  async function salvar(evento) {
    evento.preventDefault()
    setSalvando(true)
    setErros({})
    setErroGeral('')

    const fantasiaLimpo = nomeFantasia.trim()
    const corpo = novo ? { razao_social: razaoSocial.trim(), cnpj } : { razao_social: razaoSocial.trim() }

    if (novo ? fantasiaLimpo !== '' : fantasiaLimpo !== fantasiaInicial.trim()) {
      corpo.nome_fantasia = fantasiaLimpo
    }
    const aberturaValor = dataAbertura || null
    const aberturaInicialValor = dataAberturaInicial || null
    if (aberturaValor !== aberturaInicialValor) corpo.data_abertura = aberturaValor
    if (porte !== porteInicial) corpo.porte = porte
    if (codigoNatureza !== naturezaInicial) corpo.codigo_natureza_juridica = codigoNatureza
    if (cnaePrincipal !== cnaePrincipalInicial) corpo.cnae_principal = cnaePrincipal
    if (!listasIguais(cnaesSecundarios, cnaesSecundariosInicial)) corpo.cnaes_secundarios = cnaesSecundarios

    if (apenasDigitos(cep, 8) !== apenasDigitos(cepInicial, 8)) corpo.cep = cep.trim()
    if (logradouro.trim() !== logradouroInicial.trim()) corpo.logradouro = logradouro.trim()
    if (numero.trim() !== numeroInicial.trim()) corpo.numero = numero.trim()
    if (complemento.trim() !== complementoInicial.trim()) corpo.complemento = complemento.trim()
    if (bairro.trim() !== bairroInicial.trim()) corpo.bairro = bairro.trim()
    if (codigoMunicipio !== municipioInicial) corpo.codigo_municipio = codigoMunicipio
    if (inscricaoMunicipal.trim() !== inscricaoInicial.trim()) corpo.inscricao_municipal = inscricaoMunicipal.trim()
    if (email.trim() !== emailInicial.trim()) corpo.email = email.trim()
    if (apenasDigitos(telefone, 11) !== apenasDigitos(telefoneInicial, 11)) corpo.telefone = telefone.trim()

    if (optanteSimples !== optanteInicial) corpo.optante_simples = optanteSimples
    if (formaApuracao !== formaInicial) corpo.forma_apuracao = formaApuracao

    const regimeValor = formaApuracao === 'simples_nacional' && regimeApuracaoSimples ? Number(regimeApuracaoSimples) : null
    const regimeInicialValor = empresa.regime_apuracao_simples ?? null
    if (regimeValor !== regimeInicialValor) corpo.regime_apuracao_simples = regimeValor

    if (novo ? servicosOficiais.length > 0 : servicosAlterados) {
      corpo.servicos_oficiais = servicosOficiais
    }

    const resposta = novo ? await empresas.criar(corpo) : await empresas.alterar(empresa.id, corpo)
    setSalvando(false)
    if (!resposta.ok) {
      const errosRecebidos = errosPorCampo(resposta)
      setErros(errosRecebidos)
      setErroGeral(mensagemErro(resposta))
      const abaComErro = ORDEM_ABAS.find((aba) => CAMPOS_POR_ABA[aba].some((campo) => Boolean(errosRecebidos[campo])))
      if (abaComErro) setAbaAtiva(abaComErro)
      return
    }
    setSalvo(true)
    aoSalvar()
  }

  const abasFormulario = [
    {
      id: 'cadastrais',
      rotulo: 'Dados cadastrais',
      conteudo: (
        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <Campo
              rotulo="CNPJ"
              required={novo}
              disabled={!novo}
              maxLength={18}
              value={cnpj}
              onChange={(evento) => setCnpj(mascararCnpj(evento.target.value))}
              erro={erros.cnpj}
              dica={
                novo
                  ? 'O CNPJ não poderá ser alterado depois. Aceita CNPJ alfanumérico.'
                  : 'O CNPJ não pode ser alterado.'
              }
            />
            <Campo
              rotulo="Data de abertura"
              type="date"
              value={dataAbertura}
              onChange={(evento) => setDataAbertura(evento.target.value)}
              erro={erros.data_abertura}
            />
          </div>
          <Campo
            rotulo="Razão social"
            required
            value={razaoSocial}
            onChange={(evento) => setRazaoSocial(evento.target.value)}
            erro={erros.razao_social}
            dica="Nome empresarial conforme o Cartão CNPJ."
          />
          <div className="grid gap-3 sm:grid-cols-2">
            <Campo
              rotulo="Nome fantasia"
              value={nomeFantasia}
              onChange={(evento) => setNomeFantasia(evento.target.value)}
              erro={erros.nome_fantasia || erros.nome_exibicao}
              dica="Se preenchido, aparece como nome principal no seletor de empresa."
            />
            <CampoSelecao
              rotulo="Porte"
              vazio="— Não informado —"
              opcoes={referencias.portes}
              value={porte}
              onChange={(evento) => alterarPorte(evento.target.value)}
              erro={erros.porte}
            />
          </div>
          <SelectBusca
            rotulo="Natureza jurídica"
            opcoes={opcoesNaturezas}
            valor={codigoNatureza}
            aoMudar={setCodigoNatureza}
            limpavel
            maxVisiveis={200}
            erro={erros.codigo_natureza_juridica}
            placeholder="Busque pelo código ou descrição CONCLA/RFB…"
          />
          <SelectBusca
            rotulo="CNAE principal"
            opcoes={opcoesCnaes}
            valor={cnaePrincipal}
            aoMudar={alterarCnaePrincipal}
            limpavel
            maxVisiveis={200}
            erro={erros.cnae_principal}
            placeholder="Busque pelo código 0000-0/00 ou descrição IBGE…"
          />
          <div className="text-sm">
            <span className="mb-1 block">CNAEs secundários</span>
            <SelectMultiBusca
              rotulo="CNAEs secundários"
              opcoes={opcoesCnaesSecundarios}
              valores={cnaesSecundarios}
              aoMudar={setCnaesSecundarios}
              placeholder="Selecionar CNAEs secundários…"
            />
            {erros.cnaes_secundarios && <p className="mt-1 text-xs text-estado-erro">{erros.cnaes_secundarios}</p>}
          </div>
        </div>
      ),
    },
    {
      id: 'endereco',
      rotulo: 'Endereço e contato',
      conteudo: (
        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-3">
            <Campo
              rotulo="CEP"
              maxLength={9}
              value={cep}
              onChange={(evento) => setCep(mascararCep(evento.target.value))}
              erro={erros.cep}
            />
            <div className="sm:col-span-2">
              <Campo
                rotulo="Logradouro"
                value={logradouro}
                onChange={(evento) => setLogradouro(evento.target.value)}
                erro={erros.logradouro}
              />
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <Campo
              rotulo="Número"
              value={numero}
              onChange={(evento) => setNumero(evento.target.value)}
              erro={erros.numero}
            />
            <Campo
              rotulo="Complemento"
              value={complemento}
              onChange={(evento) => setComplemento(evento.target.value)}
              erro={erros.complemento}
            />
            <Campo
              rotulo="Bairro"
              value={bairro}
              onChange={(evento) => setBairro(evento.target.value)}
              erro={erros.bairro}
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <SeletorMunicipio
              rotulo="Município"
              valor={codigoMunicipio}
              aoMudar={setCodigoMunicipio}
              apiMunicipios={empresas.municipios}
              erro={erros.codigo_municipio}
              dica="Sincronizado automaticamente com o Município emissor nos parâmetros fiscais."
            />
            <Campo
              rotulo="Inscrição municipal"
              value={inscricaoMunicipal}
              onChange={(evento) => setInscricaoMunicipal(evento.target.value)}
              erro={erros.inscricao_municipal}
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Campo
              rotulo="E-mail"
              type="email"
              value={email}
              onChange={(evento) => setEmail(evento.target.value)}
              erro={erros.email}
            />
            <Campo
              rotulo="Telefone"
              maxLength={15}
              value={telefone}
              onChange={(evento) => setTelefone(mascararTelefone(evento.target.value))}
              erro={erros.telefone}
            />
          </div>
        </div>
      ),
    },
    {
      id: 'tributacao',
      rotulo: 'Tributação',
      conteudo: (
        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <CampoSelecao
              rotulo="Optante pelo Simples Nacional"
              opcoes={[
                { valor: 'nao', rotulo: 'Não' },
                { valor: 'sim', rotulo: 'Sim' },
              ]}
              value={optanteSimples ? 'sim' : 'nao'}
              onChange={(evento) => alterarOptanteSimples(evento.target.value)}
              erro={erros.optante_simples}
            />
            <CampoSelecao
              rotulo="Forma de apuração de imposto"
              opcoes={referencias.formas_apuracao}
              value={formaApuracao}
              onChange={(evento) => alterarFormaApuracao(evento.target.value)}
              erro={erros.forma_apuracao}
              dica="Sincronizada automaticamente com os parâmetros fiscais da empresa."
            />
          </div>
          {formaApuracao === 'simples_nacional' && (
            <CampoSelecao
              rotulo="Regime de apuração do Simples"
              vazio="— Selecione —"
              opcoes={referencias.regimes_apuracao_simples.map((item) => ({
                valor: String(item.valor),
                rotulo: item.rotulo,
              }))}
              value={regimeApuracaoSimples}
              onChange={(evento) => setRegimeApuracaoSimples(evento.target.value)}
              erro={erros.regime_apuracao_simples}
              dica="Define como tributos federais e ISSQN são recolhidos (regApTribSN)."
            />
          )}
        </div>
      ),
    },
    {
      id: 'servicos',
      rotulo: 'Serviços oficiais',
      conteudo: (
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium text-gray-900 dark:text-gray-100">Serviços oficiais vinculados</legend>
          {temCnaesDefinidos && (
            <label className="flex items-center gap-2 text-xs text-gray-700 dark:text-gray-300">
              <input
                type="checkbox"
                checked={exibirOutrosCnaes}
                onChange={(evento) => setExibirOutrosCnaes(evento.target.checked)}
              />
              <span>Exibir serviços oficiais de outros CNAEs</span>
            </label>
          )}
          {servicosVisiveis.length === 0 ? (
            <p className="text-xs text-gray-600 dark:text-gray-400">
              {temCnaesDefinidos
                ? 'Nenhum serviço oficial compatível com os CNAEs da empresa. Marque a opção acima para exibir outros CNAEs.'
                : 'Nenhum serviço oficial cadastrado para vínculo direto ainda.'}
            </p>
          ) : (
            <div className="max-h-60 space-y-1.5 overflow-y-auto rounded border border-gray-200 p-2.5 dark:border-gray-800">
              {servicosVisiveis.map((servico) => (
                <label key={servico.id} className="flex items-start gap-2 text-xs">
                  <input
                    type="checkbox"
                    checked={servicosOficiais.includes(servico.id)}
                    onChange={() => alternarServicoOficial(servico.id)}
                  />
                  <span>
                    {servico.codigo_cnae ? (
                      <>
                        CNAE <strong>{servico.cnae_formatado || servico.codigo_cnae}</strong> ·{' '}
                      </>
                    ) : null}
                    LC 116 <strong>{servico.codigo_tributacao_nacional}</strong> · NBS <strong>{servico.nbs}</strong> ·
                    cClassTrib <strong>{servico.c_class_trib}</strong> · cIndOp{' '}
                    <strong>{servico.codigo_indicador_operacao}</strong>
                    {servico.descricao_item_lc116 ? ` — ${servico.descricao_item_lc116}` : ''}
                  </span>
                </label>
              ))}
            </div>
          )}
          {erros.servicos_oficiais && <p className="text-xs text-estado-erro">{erros.servicos_oficiais}</p>}
        </fieldset>
      ),
    },
  ]

  return (
    <form
      onSubmit={salvar}
      noValidate
      aria-label={novo ? 'Nova empresa' : 'Editar empresa'}
      className="mt-4 space-y-4 rounded border border-gray-200 bg-white p-4 dark:border-gray-800 dark:bg-gray-900"
    >
      <h2 className="text-lg text-gray-900 dark:text-gray-100">{novo ? 'Nova empresa' : 'Editar empresa'}</h2>
      <Abas
        abaAtiva={abaAtiva}
        aoMudarAba={setAbaAtiva}
        ariaLabel="Seções da empresa"
        abas={abasFormulario}
      />
      {erroGeral && Object.keys(erros).length === 0 && (
        <p role="alert" className="text-sm text-estado-erro">
          {erroGeral}
        </p>
      )}
      <div className="flex gap-2">
        <button type="submit" className="botao" disabled={salvando}>
          {novo ? 'Criar empresa' : 'Salvar'}
        </button>
        <button type="button" className="botao-leve" onClick={aoCancelar}>
          Cancelar
        </button>
      </div>
    </form>
  )
}

export default function Empresas() {
  const confirmar = useConfirmacao()
  const [filtros, setFiltros] = useState({ busca: '', ativo: '' })
  const [busca, setBusca] = useState('')
  const { itens, carregando, erro, recarregar } = useLista(empresas.listar, filtros)
  const { itensOrdenados, ordenacao, ordenarPor } = useGridLocal(itens, { colunaInicial: 'razao_social' })
  const [edicao, setEdicao] = useState(null)
  const [erroAcao, setErroAcao] = useState('')
  const [servicosOficiaisDisponiveis, setServicosOficiaisDisponiveis] = useState([])
  const [referencias, setReferencias] = useState({
    portes: PORTES_PADRAO,
    formas_apuracao: FORMAS_APURACAO_PADRAO,
    regimes_apuracao_simples: REGIMES_SIMPLES_PADRAO,
    naturezas_juridicas: [],
    cnaes: [],
  })

  useEffect(() => {
    let ativo = true
    Promise.all([empresas.servicosOficiais(), empresas.referenciasCadastrais()]).then(
      ([respServicos, respRefs]) => {
        if (!ativo) return
        if (respServicos.ok && Array.isArray(respServicos.dados)) {
          setServicosOficiaisDisponiveis(respServicos.dados)
        }
        if (respRefs.ok && respRefs.dados) {
          setReferencias((atual) => ({ ...atual, ...respRefs.dados }))
        }
      },
    )
    return () => {
      ativo = false
    }
  }, [])

  async function alternarAtivo(empresa) {
    if (empresa.ativo) {
      const desativar = await confirmar({
        titulo: 'Desativar empresa?',
        mensagem: `Os usuários perdem o acesso a "${empresa.razao_social}" imediatamente. Os dados são mantidos.`,
        variante: 'perigo',
        textoConfirmar: 'Desativar',
      })
      if (!desativar) return
    }
    setErroAcao('')
    const resposta = await empresas.alterar(empresa.id, { ativo: !empresa.ativo })
    if (!resposta.ok) setErroAcao(mensagemErro(resposta))
    recarregar()
  }

  function aoSalvar() {
    setEdicao(null)
    recarregar()
  }

  return (
    <section>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl text-gray-900 dark:text-gray-100">Empresas</h1>
        <button type="button" className="botao" onClick={() => setEdicao({})}>
          Nova empresa
        </button>
      </div>

      <form
        role="search"
        className="mt-4 flex flex-wrap items-end gap-2"
        onSubmit={(evento) => {
          evento.preventDefault()
          setFiltros((atual) => ({ ...atual, busca: busca.trim() }))
        }}
      >
        <div className="w-64">
          <Campo rotulo="Buscar" value={busca} onChange={(evento) => setBusca(evento.target.value)} />
        </div>
        <div className="text-sm">
          <label htmlFor="filtro-situacao-empresa">Situação</label>
          <select
            id="filtro-situacao-empresa"
            className="campo mt-1"
            value={filtros.ativo}
            onChange={(evento) => setFiltros((atual) => ({ ...atual, ativo: evento.target.value }))}
          >
            <option value="">Todas</option>
            <option value="true">Ativas</option>
            <option value="false">Inativas</option>
          </select>
        </div>
        <button type="submit" className="botao-leve">
          Filtrar
        </button>
      </form>

      {edicao && (
        <FormEmpresa
          key={edicao.id ?? 'nova'}
          empresa={edicao}
          servicosOficiaisDisponiveis={servicosOficiaisDisponiveis}
          referencias={referencias}
          aoSalvar={aoSalvar}
          aoCancelar={() => setEdicao(null)}
        />
      )}

      {erroAcao && (
        <p role="alert" className="mt-4 text-sm text-estado-erro">
          {erroAcao}
        </p>
      )}
      {erro && (
        <p role="alert" className="mt-4 text-sm text-estado-erro">
          {erro}
        </p>
      )}

      <div className="mt-4 overflow-x-auto rounded border border-gray-200 bg-white dark:border-gray-800 dark:bg-gray-900">
        <table className="w-full text-left text-sm">
          <caption className="sr-only">Empresas cadastradas</caption>
          <thead className="border-b border-gray-200 dark:border-gray-800">
            <tr>
              <CabecalhoColuna rotulo="Razão social" coluna="razao_social" ordenacao={ordenacao} aoOrdenar={ordenarPor} />
              <CabecalhoColuna rotulo="Nome fantasia" coluna="nome_fantasia" ordenacao={ordenacao} aoOrdenar={ordenarPor} />
              <CabecalhoColuna rotulo="CNPJ" coluna="cnpj" ordenacao={ordenacao} aoOrdenar={ordenarPor} />
              <CabecalhoColuna rotulo="Situação" coluna="ativo" ordenacao={ordenacao} aoOrdenar={ordenarPor} />
              <th className="px-3 py-2 text-right">Ações</th>
            </tr>
          </thead>
          <tbody>
            {carregando && (
              <tr>
                <td colSpan={5} className="px-3 py-4 text-gray-600 dark:text-gray-400">
                  Carregando…
                </td>
              </tr>
            )}
            {!carregando && itensOrdenados.length === 0 && (
              <tr>
                <td colSpan={5} className="px-3 py-4 text-gray-600 dark:text-gray-400">
                  Nenhuma empresa encontrada.
                </td>
              </tr>
            )}
            {itensOrdenados.map((empresa) => (
              <tr key={empresa.id} className="border-b border-gray-100 last:border-0 dark:border-gray-800/60">
                <td className="px-3 py-2">{empresa.razao_social}</td>
                <td className="px-3 py-2">{empresa.nome_fantasia || empresa.nome_exibicao || '—'}</td>
                <td className="px-3 py-2 font-mono">{empresa.cnpj_formatado}</td>
                <td className={`px-3 py-2 ${empresa.ativo ? 'text-estado-sucesso' : 'text-estado-neutro'}`}>
                  {empresa.ativo ? 'Ativa' : 'Inativa'}
                </td>
                <td className="px-3 py-2">
                  <div className="celula-acoes">
                    <button
                      type="button"
                      className="botao-acao-grid"
                      aria-label={`Editar ${empresa.razao_social}`}
                      onClick={() => setEdicao(empresa)}
                    >
                      Editar
                    </button>
                    <button
                      type="button"
                      className="botao-acao-grid"
                      aria-label={`${empresa.ativo ? 'Desativar' : 'Reativar'} ${empresa.razao_social}`}
                      onClick={() => alternarAtivo(empresa)}
                    >
                      {empresa.ativo ? 'Desativar' : 'Reativar'}
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}
