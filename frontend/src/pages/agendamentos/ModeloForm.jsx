import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { modelos as api, opcoes as apiOpcoes } from '../../api/agendamentos.js'
import { pessoas as apiPessoas, servicos as apiServicos } from '../../api/cadastros.js'
import Aviso from '../../components/Aviso.jsx'
import BotaoAjuda from '../../components/BotaoAjuda.jsx'
import Campo from '../../components/Campo.jsx'
import CampoDecimal from '../../components/CampoDecimal.jsx'
import CampoSelecao from '../../components/CampoSelecao.jsx'
import NomeDoMunicipio from '../../components/NomeDoMunicipio.jsx'
import PainelColapsavel from '../../components/PainelColapsavel.jsx'
import SelectBusca from '../../components/SelectBusca.jsx'
import SeletorMunicipio from '../../components/SeletorMunicipio.jsx'
import { useAuth } from '../../contexts/AuthContext.jsx'
import { useFormularioSujo } from '../../hooks/useFormularioSujo.js'
import { errosPorCampo, mensagemErro } from '../../utils/erros.js'
import { formatarData } from '../../utils/formatar.js'
import {
  apenasDigitos,
  desmascararDecimal,
  formatarDecimalParaEntrada,
} from '../../utils/mascaras.js'
import { dinheiro } from '../fiscal/situacoes.js'

const VAZIO = {
  nome: '',
  ativo: true,
  tomador: null,
  servico: null,
  discriminacao: '',
  valor: '',
  desconto_incondicionado: '',
  desconto_condicionado: '',
  deducao_valor: '',
  deducao_percentual: '',
  informacoes: '',
  percentual_simples: '',
  competencia_padrao: 'mes_da_execucao',
  email_envio_automatico: '',
  email_avisar_cancelamento: '',
  email_anexar_pdf: '',
  email_anexar_xml: '',
  email_assunto: '',
  email_corpo: '',
  copias_proprias: false,
  email_copias: '',
  // IBS/CBS do modelo: só ajustes de exceção; vazio = herda do serviço (cIndOp) ou da empresa (indDest).
  ibs_indicador: '',
  ibs_destinatario: '',
  // Município da prestação (código IBGE): vazio = herda o padrão, o município do emissor de quando o rascunho é gerado.
  municipio_prestacao: '',
  // Destinatário (pessoa do cadastro): usado quando o destinatário é outra pessoa (indDest = 1); vazio = a nota escolhe.
  destinatario: null,
}

const listaDe = (dados) => (Array.isArray(dados) ? dados : (dados?.results ?? []))
const tristate = (valor) => (valor === null || valor === undefined ? '' : valor ? 'sim' : 'nao')
const deTristate = (valor) => (valor === '' ? null : valor === 'sim')
const comoLista = (texto) =>
  texto
    .split(/[,;\n]/)
    .map((item) => item.trim())
    .filter(Boolean)
const ORIGEM = { nota: 'ajuste da nota', modelo: 'do modelo', servico: 'do serviço', empresa: 'da empresa' }
const OPCOES_TRI = [
  { valor: 'sim', rotulo: 'Sim' },
  { valor: 'nao', rotulo: 'Não' },
]

function formularioDe(m) {
  const valores = m.valores ?? {}
  return {
    nome: m.nome,
    ativo: m.ativo,
    tomador: m.tomador,
    servico: m.servico,
    discriminacao: m.discriminacao_servico ?? '',
    valor: formatarDecimalParaEntrada(valores.servico ?? ''),
    desconto_incondicionado: formatarDecimalParaEntrada(valores.desconto_incondicionado ?? ''),
    desconto_condicionado: formatarDecimalParaEntrada(valores.desconto_condicionado ?? ''),
    deducao_valor: formatarDecimalParaEntrada(valores.deducao_valor ?? ''),
    deducao_percentual: formatarDecimalParaEntrada(valores.deducao_percentual ?? ''),
    informacoes: m.informacoes_complementares ?? '',
    percentual_simples: formatarDecimalParaEntrada(m.percentual_total_tributos_simples ?? ''),
    competencia_padrao: m.competencia_padrao,
    email_envio_automatico: tristate(m.email_envio_automatico),
    email_avisar_cancelamento: tristate(m.email_avisar_cancelamento),
    email_anexar_pdf: tristate(m.email_anexar_pdf),
    email_anexar_xml: tristate(m.email_anexar_xml),
    email_assunto: m.email_assunto_modelo ?? '',
    email_corpo: m.email_corpo_modelo ?? '',
    copias_proprias: m.email_copias_fixas !== null && m.email_copias_fixas !== undefined,
    email_copias: (m.email_copias_fixas ?? []).join(', '),
    ibs_indicador: m.ibs_cbs_indicador_operacao ?? '',
    ibs_destinatario:
      m.ibs_cbs_indicador_destinatario === null || m.ibs_cbs_indicador_destinatario === undefined
        ? ''
        : String(m.ibs_cbs_indicador_destinatario),
    municipio_prestacao: m.codigo_municipio_prestacao ?? '',
    destinatario: m.destinatario ?? null,
  }
}

function corpoDe(f, limparMunicipioPrestacao = false) {
  const numero = (valor) => {
    const limpo = desmascararDecimal(valor)
    return limpo === '' ? null : limpo
  }
  return {
    nome: f.nome,
    ativo: f.ativo,
    tomador: f.tomador,
    servico: f.servico,
    discriminacao_servico: f.discriminacao,
    valores: {
      servico: numero(f.valor),
      desconto_incondicionado: numero(f.desconto_incondicionado),
      desconto_condicionado: numero(f.desconto_condicionado),
      deducao_valor: numero(f.deducao_valor),
      deducao_percentual: numero(f.deducao_percentual),
    },
    informacoes_complementares: f.informacoes,
    percentual_total_tributos_simples: numero(f.percentual_simples),
    competencia_padrao: f.competencia_padrao,
    email_envio_automatico: deTristate(f.email_envio_automatico),
    email_avisar_cancelamento: deTristate(f.email_avisar_cancelamento),
    email_anexar_pdf: deTristate(f.email_anexar_pdf),
    email_anexar_xml: deTristate(f.email_anexar_xml),
    email_assunto_modelo: f.email_assunto,
    email_corpo_modelo: f.email_corpo,
    email_copias_fixas: f.copias_proprias ? comoLista(f.email_copias) : null,
    ibs_cbs_indicador_operacao: apenasDigitos(f.ibs_indicador, 6),
    ibs_cbs_indicador_destinatario: f.ibs_destinatario === '' ? null : Number(f.ibs_destinatario),
    codigo_municipio_prestacao: limparMunicipioPrestacao ? '' : f.municipio_prestacao,
    destinatario: f.destinatario,
  }
}

function Previa({ previa }) {
  if (!previa.ok) {
    return (
      <Aviso tipo="erro">
        {`Se o rascunho fosse gerado hoje, falharia: ${Object.values(previa.erros).join(' ')}`}
      </Aviso>
    )
  }
  return (
    <section aria-label="Como ficaria o rascunho" className="space-y-2 rounded border border-gray-200 p-3 text-sm dark:border-gray-800">
      <h3 className="text-base text-gray-900 dark:text-gray-100">Um rascunho gerado hoje ficaria assim</h3>
      <dl>
        <p className="flex justify-between gap-4"><dt>Tomador</dt><dd>{previa.tomador}</dd></p>
        <p className="flex justify-between gap-4"><dt>Competência</dt><dd>{formatarData(previa.competencia)}</dd></p>
        {previa.discriminacao_servico && (
          <p className="flex justify-between gap-4"><dt>Discriminação do serviço</dt><dd className="text-right">{previa.discriminacao_servico}</dd></p>
        )}
        {previa.local_prestacao?.codigo && (
          <p className="flex justify-between gap-4">
            <dt>Município da prestação</dt>
            <dd><NomeDoMunicipio codigo={previa.local_prestacao.codigo} /> ({previa.local_prestacao.origem === 'modelo' ? 'do modelo' : 'padrão: município do emissor'})</dd>
          </p>
        )}
        {previa.totais ? (
          <>
            <p className="flex justify-between gap-4"><dt>Valor do serviço</dt><dd>{dinheiro(previa.totais.valor_servico)}</dd></p>
            <p className="flex justify-between gap-4"><dt>ISS</dt><dd>{dinheiro(previa.totais.valor_iss)}</dd></p>
            <p className="flex justify-between gap-4"><dt>Valor líquido</dt><dd><strong>{dinheiro(previa.totais.valor_liquido)}</strong></dd></p>
          </>
        ) : (
          <p className="flex justify-between gap-4"><dt>Valor do serviço</dt><dd>Definido ao criar a nota fiscal</dd></p>
        )}
        {previa.ibs_cbs && (
          <p className="flex justify-between gap-4">
            <dt>IBS/CBS na DPS</dt>
            <dd className="text-right">
              {previa.ibs_cbs.na_dps
                ? `Indicador ${previa.ibs_cbs.codigo_indicador_operacao} (${ORIGEM[previa.ibs_cbs.origens.codigo_indicador_operacao]}) · destinatário ${previa.ibs_cbs.indicador_destinatario === 0 ? 'é o próprio tomador' : 'é outra pessoa'} (${ORIGEM[previa.ibs_cbs.origens.indicador_destinatario]})`
                : `Não vai na nota. ${previa.ibs_cbs.motivo}`}
            </dd>
          </p>
        )}
        {previa.informacoes_complementares && (
          <p className="mt-1"><dt className="inline font-medium">Texto na nota: </dt><dd className="inline">{previa.informacoes_complementares}</dd></p>
        )}
      </dl>
      {previa.avisos.map((aviso) => (
        <Aviso key={aviso} tipo="atencao">{aviso}</Aviso>
      ))}
    </section>
  )
}

export default function ModeloForm() {
  const { id } = useParams()
  const navegar = useNavigate()
  const { temPermissao } = useAuth()
  const podeEditar = temPermissao('agendamento.editar')
  const [f, setF] = useState(VAZIO)
  const [inicial, setInicial] = useState(VAZIO)
  const [pessoas, setPessoas] = useState([])
  const [servicos, setServicos] = useState([])
  const [variaveis, setVariaveis] = useState({})
  const [empresaIbs, setEmpresaIbs] = useState(null) // o padrão de IBS/CBS da empresa de agora
  const [municipioPadrao, setMunicipioPadrao] = useState(null) // município do emissor, de agora
  const [carregando, setCarregando] = useState(Boolean(id))
  const [falha, setFalha] = useState('')
  const [erros, setErros] = useState({})
  const [erroGeral, setErroGeral] = useState('')
  const [salvando, setSalvando] = useState(false)
  const [previa, setPrevia] = useState(null)
  const [concluido, setConcluido] = useState(false)
  const discriminacaoRef = useRef(null)
  const textoRef = useRef(null)

  useEffect(() => {
    let ativo = true
    apiPessoas.listar({ ativo: 'true', tamanho: 200 }).then((r) => ativo && r.ok && setPessoas(listaDe(r.dados)))
    apiServicos.listar({ ativo: 'true', tamanho: 200 }).then((r) => ativo && r.ok && setServicos(listaDe(r.dados)))
    apiOpcoes().then((r) => {
      if (!ativo || !r.ok) return
      setVariaveis(r.dados.variaveis_do_texto)
      setEmpresaIbs(r.dados.ibs_cbs_empresa ?? null)
      setMunicipioPadrao(r.dados.municipio_prestacao_padrao ?? null)
    })
    if (id) {
      api.obter(id).then((r) => {
        if (!ativo) return
        if (r.ok) {
          setF(formularioDe(r.dados))
          setInicial(formularioDe(r.dados))
        } else {
          setFalha(mensagemErro(r, 'Não foi possível abrir o modelo.'))
        }
        setCarregando(false)
      })
    }
    return () => {
      ativo = false
    }
  }, [id])

  const sujo = useMemo(() => JSON.stringify(f) !== JSON.stringify(inicial), [f, inicial])
  useFormularioSujo(sujo && !concluido)
  useEffect(() => {
    if (concluido && !sujo) navegar('/agendamentos/modelos')
  }, [concluido, sujo, navegar])

  const opcoesPessoas = useMemo(
    () => pessoas.map((p) => ({ valor: p.id, rotulo: p.nome, detalhe: p.documento_formatado ?? p.documento })),
    [pessoas],
  )
  const opcoesServicos = useMemo(
    () =>
      servicos.map((s) => ({
        valor: s.id,
        rotulo: s.nome,
        detalhe: `${s.codigo_tributacao_nacional} · desde ${formatarData(s.vigencia_inicio)}${s.vigencia_fim ? ` até ${formatarData(s.vigencia_fim)}` : ''}`,
      })),
    [servicos],
  )

  const servicoEscolhido = useMemo(() => servicos.find((s) => s.id === f.servico), [servicos, f.servico])
  const permiteEditarMunicipioPrestacao = servicoEscolhido?.regra_incidencia === 'LP'
  const servicoConhecidoNaoLp = Boolean(servicoEscolhido && servicoEscolhido.regra_incidencia !== 'LP')

  const mudar = (campo) => (evento) => setF((atual) => ({ ...atual, [campo]: evento.target.value }))
  const alterarCampo = (campo) => (valor) => {
    setF((atual) => {
      const proximo = { ...atual, [campo]: valor }
      if (campo === 'servico') {
        const selecionado = servicos.find((s) => s.id === valor)
        if (!valor || (selecionado && selecionado.regra_incidencia !== 'LP')) proximo.municipio_prestacao = ''
      }
      return proximo
    })
  }
  const marcar = (campo) => (evento) => setF((atual) => ({ ...atual, [campo]: evento.target.checked }))

  function inserirVariavel(nome, campo = 'informacoes') {
    const area = campo === 'discriminacao' ? discriminacaoRef.current : textoRef.current
    setF((atual) => {
      const atualTexto = atual[campo] ?? ''
      const inicio = area?.selectionStart ?? atualTexto.length
      const fim = area?.selectionEnd ?? atualTexto.length
      return { ...atual, [campo]: `${atualTexto.slice(0, inicio)}{${nome}}${atualTexto.slice(fim)}` }
    })
  }

  async function salvar(evento) {
    evento.preventDefault()
    setErros({})
    setErroGeral('')
    setSalvando(true)
    const corpo = corpoDe(f, servicoConhecidoNaoLp)
    const resposta = id ? await api.alterar(id, corpo) : await api.criar(corpo)
    setSalvando(false)
    if (!resposta.ok) {
      setErros(errosPorCampo(resposta))
      setErroGeral(mensagemErro(resposta))
      return
    }
    setInicial(f)
    setConcluido(true)
  }

  async function conferir() {
    setPrevia(null)
    const resposta = await api.previa(id)
    if (resposta.ok) setPrevia(resposta.dados)
    else setErroGeral(mensagemErro(resposta))
  }

  if (falha) return <Aviso tipo="erro">{falha}</Aviso>
  if (carregando) return <p role="status" className="text-sm">Carregando…</p>

  const erroValor = erros['valores.servico']
  const erroGeralPanel = Boolean(
    erros.nome || erros.tomador || erros.servico || erros.competencia_padrao || erros.discriminacao_servico,
  )
  const erroValoresPanel = Boolean(
    erroValor ||
      erros['valores.desconto_incondicionado'] ||
      erros['valores.desconto_condicionado'] ||
      erros['valores.deducao_valor'] ||
      erros['valores.deducao_percentual'],
  )
  const erroFiscalPanel = Boolean(
    erros.codigo_municipio_prestacao ||
      erros.percentual_total_tributos_simples ||
      erros.ibs_cbs_indicador_operacao ||
      erros.ibs_cbs_indicador_destinatario ||
      erros.destinatario ||
      erros.ibs_cbs,
  )
  const erroTextoEmailPanel = Boolean(
    erros.informacoes_complementares ||
      erros.email_assunto_modelo ||
      erros.email_corpo_modelo ||
      erros.email_copias_fixas ||
      erros.email_envio_automatico,
  )

  return (
    <section>
      <h1 className="text-2xl text-gray-900 dark:text-gray-100">{id ? 'Modelo de NFS-e' : 'Novo modelo de NFS-e'}</h1>
      <form
        onSubmit={salvar}
        noValidate
        aria-label="Modelo de NFS-e"
        className="mt-4 space-y-4"
      >
        <fieldset disabled={!podeEditar} className="space-y-4">
          <PainelColapsavel titulo="Geral" abertoInicial={true} forcarAberto={erroGeralPanel}>
            <div className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <Campo rotulo="Nome do modelo" required value={f.nome} onChange={mudar('nome')} erro={erros.nome} />
                <label className="flex items-end gap-2 pb-2 text-sm">
                  <input type="checkbox" checked={f.ativo} onChange={marcar('ativo')} />
                  <span>
                    Modelo ativo{' '}
                    <BotaoAjuda rotulo="modelo ativo">
                      Só modelo ativo gera rascunhos. Um modelo inativo pode ficar incompleto, até você terminar de preenchê-lo.
                    </BotaoAjuda>
                  </span>
                </label>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <SelectBusca
                    rotulo="Tomador"
                    obrigatorio={f.ativo}
                    opcoes={opcoesPessoas}
                    valor={f.tomador}
                    aoMudar={(valor) => setF((atual) => ({ ...atual, tomador: valor }))}
                    vazio="Nenhuma pessoa encontrada"
                  />
                  {erros.tomador && <p className="mt-1 text-xs text-estado-erro">{erros.tomador}</p>}
                </div>
                <div>
                  <SelectBusca
                    rotulo="Linha de serviço"
                    obrigatorio={f.ativo}
                    opcoes={opcoesServicos}
                    valor={f.servico}
                    aoMudar={alterarCampo('servico')}
                    vazio="Nenhuma linha de serviço encontrada"
                  />
                  <p className="mt-1 text-xs text-gray-600 dark:text-gray-400">
                    A cada rascunho vale a versão do serviço vigente na competência, com o mesmo código de tributação.
                  </p>
                  {erros.servico && <p className="mt-1 text-xs text-estado-erro">{erros.servico}</p>}
                </div>
              </div>

              <div className="sm:max-w-sm">
                <CampoSelecao
                  rotulo="Competência do rascunho"
                  required
                  opcoes={[
                    { valor: 'mes_da_execucao', rotulo: 'Mês da execução (padrão)' },
                    { valor: 'mes_anterior', rotulo: 'Mês anterior ao da execução' },
                  ]}
                  value={f.competencia_padrao}
                  onChange={mudar('competencia_padrao')}
                  erro={erros.competencia_padrao}
                  dica="Dá para trocar a competência em cada rascunho."
                />
              </div>

              <div className="space-y-1 text-sm">
                <label htmlFor="modelo-discriminacao">Discriminação do serviço</label>
                <textarea
                  id="modelo-discriminacao"
                  ref={discriminacaoRef}
                  className="campo mt-1"
                  rows={3}
                  value={f.discriminacao}
                  onChange={mudar('discriminacao')}
                  aria-invalid={erros.discriminacao_servico ? 'true' : undefined}
                />
                {erros.discriminacao_servico && <p className="text-xs text-estado-erro">{erros.discriminacao_servico}</p>}
                <p className="text-xs text-gray-600 dark:text-gray-400">
                  Deixe em branco para herdar a descrição padrão do serviço. Variáveis (clique para inserir):
                </p>
                <ul className="flex flex-wrap gap-2" aria-label="Variáveis da discriminação do serviço">
                  {Object.entries(variaveis).map(([nome, descricao]) => (
                    <li key={nome}>
                      <button
                        type="button"
                        className="botao-leve text-xs"
                        title={descricao}
                        onClick={() => inserirVariavel(nome, 'discriminacao')}
                      >
                        {`{${nome}}`}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </PainelColapsavel>

          <PainelColapsavel titulo="Valores" abertoInicial={true} forcarAberto={erroValoresPanel}>
            <div className="space-y-3">
              <div className="sm:max-w-sm">
                <CampoDecimal
                  tipo="moeda"
                  rotulo="Valor do serviço (R$)"
                  value={f.valor}
                  aoMudar={alterarCampo('valor')}
                  erro={erroValor}
                  dica="Deixe em branco para informar o valor ao usar este modelo em uma nota. (Para agendamentos automáticos, o valor é obrigatório.)"
                />
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <CampoDecimal
                  tipo="moeda"
                  rotulo="Desconto incondicionado (R$)"
                  value={f.desconto_incondicionado}
                  aoMudar={alterarCampo('desconto_incondicionado')}
                  erro={erros['valores.desconto_incondicionado']}
                />
                <CampoDecimal
                  tipo="moeda"
                  rotulo="Desconto condicionado (R$)"
                  value={f.desconto_condicionado}
                  aoMudar={alterarCampo('desconto_condicionado')}
                  erro={erros['valores.desconto_condicionado']}
                />
                <CampoDecimal
                  tipo="moeda"
                  rotulo="Dedução (R$)"
                  value={f.deducao_valor}
                  aoMudar={alterarCampo('deducao_valor')}
                  erro={erros['valores.deducao_valor']}
                />
                <CampoDecimal
                  tipo="percentual"
                  rotulo="Dedução (%)"
                  value={f.deducao_percentual}
                  aoMudar={alterarCampo('deducao_percentual')}
                  erro={erros['valores.deducao_percentual']}
                />
              </div>
            </div>
          </PainelColapsavel>

          <PainelColapsavel
            titulo="Fiscal e local da prestação"
            abertoInicial={false}
            forcarAberto={erroFiscalPanel}
          >
            <div className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <section aria-label="Município da prestação do modelo" className="space-y-2 text-sm">
                  <SeletorMunicipio
                    rotulo="Município da prestação"
                    valor={servicoConhecidoNaoLp ? '' : f.municipio_prestacao}
                    aoMudar={(codigo) => setF((atual) => ({ ...atual, municipio_prestacao: codigo }))}
                    desabilitado={!permiteEditarMunicipioPrestacao}
                    erro={erros.codigo_municipio_prestacao}
                    padrao={municipioPadrao}
                    textoDoPadrao="Em branco, vale o município do emissor"
                    dica="Onde o serviço é prestado nas notas deste modelo. Editável apenas quando o ISSQN incide no local da prestação (LP); cada rascunho ainda pode ajustar."
                  />
                </section>
                <CampoDecimal
                  tipo="percentual"
                  rotulo="Percentual total de tributos do Simples (%)"
                  value={f.percentual_simples}
                  aoMudar={alterarCampo('percentual_simples')}
                  erro={erros.percentual_total_tributos_simples}
                />
              </div>

              <section aria-label="IBS e CBS do modelo" className="space-y-2 text-sm">
                <h3 className="text-base text-gray-900 dark:text-gray-100">IBS e CBS</h3>
                <p className="text-xs text-gray-600 dark:text-gray-400">
                  Se a nota leva o grupo de IBS/CBS é decidido pela classificação do serviço. O indicador da operação (cIndOp) é
                  do serviço e o destinatário padrão é o da empresa. Preencha aqui só o que for uma exceção para as notas deste
                  modelo; cada rascunho ainda pode ajustar.
                </p>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Campo
                    rotulo="Ajustar o indicador da operação (cIndOp)"
                    inputMode="numeric"
                    maxLength={6}
                    value={f.ibs_indicador}
                    onChange={(evento) =>
                      setF((atual) => ({ ...atual, ibs_indicador: apenasDigitos(evento.target.value, 6) }))
                    }
                    erro={erros.ibs_cbs_indicador_operacao}
                    dica="Vazio: herda o do serviço."
                  />
                  <CampoSelecao
                    rotulo="O destinatário é o próprio tomador?"
                    vazio={`Herdar da empresa (hoje: ${(empresaIbs?.indicador_destinatario ?? 0) === 0 ? 'sim' : 'não'})`}
                    opcoes={[
                      { valor: '0', rotulo: 'Sim' },
                      { valor: '1', rotulo: 'Não' },
                    ]}
                    value={f.ibs_destinatario}
                    onChange={mudar('ibs_destinatario')}
                    erro={erros.ibs_cbs_indicador_destinatario}
                  />
                </div>
                {podeEditar && (f.ibs_indicador || f.ibs_destinatario) && (
                  <button
                    type="button"
                    className="botao-leve"
                    onClick={() => setF((atual) => ({ ...atual, ibs_indicador: '', ibs_destinatario: '' }))}
                  >
                    Voltar a herdar do serviço e da empresa
                  </button>
                )}
              </section>

              <section aria-label="Destinatário do modelo" className="space-y-2 text-sm">
                <SelectBusca
                  rotulo="Destinatário (quando é outra pessoa)"
                  opcoes={opcoesPessoas}
                  valor={f.destinatario}
                  aoMudar={(valor) => setF((atual) => ({ ...atual, destinatario: valor }))}
                  placeholder="Selecione quando outra pessoa recebe o serviço…"
                  vazio="Nenhuma pessoa encontrada"
                />
                <p className="text-xs text-gray-600 dark:text-gray-400">
                  Só vale nas notas em que o destinatário do serviço é outra pessoa (não o próprio tomador) e a nota leva o grupo de
                  IBS/CBS. Em branco, cada nota escolhe o seu.
                </p>
                {erros.destinatario && <p className="text-xs text-estado-erro">{erros.destinatario}</p>}
                {podeEditar && f.destinatario && (
                  <button type="button" className="botao-leve" onClick={() => setF((atual) => ({ ...atual, destinatario: null }))}>
                    Limpar o destinatário
                  </button>
                )}
              </section>
            </div>
          </PainelColapsavel>

          <PainelColapsavel
            titulo="Texto complementar e e-mail"
            abertoInicial={false}
            forcarAberto={erroTextoEmailPanel}
          >
            <div className="space-y-4">
              <div className="space-y-1 text-sm">
                <label htmlFor="modelo-informacoes">Informações complementares na nota</label>
                <textarea
                  id="modelo-informacoes"
                  ref={textoRef}
                  className="campo mt-1"
                  rows={3}
                  value={f.informacoes}
                  onChange={mudar('informacoes')}
                  aria-invalid={erros.informacoes_complementares ? 'true' : undefined}
                />
                {erros.informacoes_complementares && <p className="text-xs text-estado-erro">{erros.informacoes_complementares}</p>}
                <p className="text-xs text-gray-600 dark:text-gray-400">Variáveis (clique para inserir):</p>
                <ul className="flex flex-wrap gap-2" aria-label="Variáveis das informações complementares">
                  {Object.entries(variaveis).map(([nome, descricao]) => (
                    <li key={nome}>
                      <button
                        type="button"
                        className="botao-leve text-xs"
                        title={descricao}
                        onClick={() => inserirVariavel(nome, 'informacoes')}
                      >
                        {`{${nome}}`}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="space-y-2 border-t border-gray-200 pt-3 text-sm dark:border-gray-800">
                <h3 className="text-base text-gray-900 dark:text-gray-100">E-mail das notas deste modelo</h3>
                <p className="text-xs text-gray-600 dark:text-gray-400">
                  Por padrão vale a configuração de e-mail da empresa. Aqui você muda só o que for diferente para as notas deste modelo.
                </p>
                <div className="mt-2 grid gap-3 sm:grid-cols-2">
                  <CampoSelecao rotulo="Enviar automaticamente ao autorizar" vazio="Igual à empresa" opcoes={OPCOES_TRI} value={f.email_envio_automatico} onChange={mudar('email_envio_automatico')} />
                  <CampoSelecao rotulo="Avisar o tomador no cancelamento" vazio="Igual à empresa" opcoes={OPCOES_TRI} value={f.email_avisar_cancelamento} onChange={mudar('email_avisar_cancelamento')} />
                  <CampoSelecao rotulo="Anexar o PDF" vazio="Igual à empresa" opcoes={OPCOES_TRI} value={f.email_anexar_pdf} onChange={mudar('email_anexar_pdf')} />
                  <CampoSelecao rotulo="Anexar o XML" vazio="Igual à empresa" opcoes={OPCOES_TRI} value={f.email_anexar_xml} onChange={mudar('email_anexar_xml')} />
                  <Campo rotulo="Assunto próprio" value={f.email_assunto} onChange={mudar('email_assunto')} erro={erros.email_assunto_modelo} dica="Vazio = o assunto da empresa." />
                  <div>
                    <label className="flex items-center gap-2 text-sm">
                      <input type="checkbox" checked={f.copias_proprias} onChange={marcar('copias_proprias')} />
                      Usar cópias fixas próprias
                    </label>
                    {f.copias_proprias && (
                      <Campo rotulo="Cópias fixas deste modelo" value={f.email_copias} onChange={mudar('email_copias')} erro={erros.email_copias_fixas} dica="Separe por vírgula. Vazio = sem cópias." />
                    )}
                  </div>
                </div>
                <div className="mt-2 text-sm">
                  <label htmlFor="modelo-email-corpo">Texto próprio da mensagem</label>
                  <textarea id="modelo-email-corpo" className="campo mt-1" rows={4} value={f.email_corpo} onChange={mudar('email_corpo')} aria-invalid={erros.email_corpo_modelo ? 'true' : undefined} />
                  {erros.email_corpo_modelo && <p className="mt-1 text-xs text-estado-erro">{erros.email_corpo_modelo}</p>}
                  <p className="mt-1 text-xs text-gray-600 dark:text-gray-400">Vazio = o texto da empresa.</p>
                </div>
              </div>
            </div>
          </PainelColapsavel>
        </fieldset>

        <Aviso tipo="erro">{erroGeral && Object.keys(erros).length === 0 ? erroGeral : ''}</Aviso>
        {previa && <Previa previa={previa} />}
        <div className="flex flex-wrap gap-2">
          {podeEditar ? (
            <button type="submit" className="botao" disabled={salvando}>
              {salvando ? 'Salvando…' : 'Salvar modelo'}
            </button>
          ) : (
            <Aviso>Você pode consultar o modelo, mas não alterá-lo.</Aviso>
          )}
          {id && (
            <button type="button" className="botao-leve" onClick={conferir} disabled={sujo}>
              Conferir como ficaria hoje
            </button>
          )}
        </div>
        {id && sujo && (
          <p className="text-xs text-gray-600 dark:text-gray-400">Salve o modelo antes de conferir: a conferência usa o que está gravado.</p>
        )}
      </form>
    </section>
  )
}
