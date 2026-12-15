import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { modelos as apiModelos, rascunhos } from '../../api/agendamentos.js'
import { pessoas as apiPessoas, servicos as apiServicos } from '../../api/cadastros.js'
import { notas } from '../../api/fiscal.js'
import Aviso from '../../components/Aviso.jsx'
import BotaoAjuda from '../../components/BotaoAjuda.jsx'
import Campo from '../../components/Campo.jsx'
import CampoDecimal from '../../components/CampoDecimal.jsx'
import CampoSelecao from '../../components/CampoSelecao.jsx'
import NomeDoMunicipio from '../../components/NomeDoMunicipio.jsx'
import SelectBusca from '../../components/SelectBusca.jsx'
import SeletorMunicipio from '../../components/SeletorMunicipio.jsx'
import { useAuth } from '../../contexts/AuthContext.jsx'
import { useConfirmacao } from '../../contexts/ConfirmacaoContext.jsx'
import { useFormularioSujo } from '../../hooks/useFormularioSujo.js'
import { errosPorCampo, mensagemErro } from '../../utils/erros.js'
import { abrirPdfBlob } from '../../utils/arquivo.js'
import {
  dataHojeIso,
  formatarData,
  primeiroDiaDoMes,
  primeiroDiaDoMesAnterior,
  renderizarTextoModelo,
} from '../../utils/formatar.js'
import {
  apenasDigitos,
  desmascararDecimal,
  formatarDecimalParaEntrada,
} from '../../utils/mascaras.js'
import { BloqueiosDeEmissao } from './Notas.jsx'
import { AMBIENTES, dinheiro } from './situacoes.js'

// Calculado a cada abertura da tela (não uma vez na carga do módulo): a aba pode ficar aberta de um mês
// para o outro, e o mês é o de Brasília, que é o que o servidor usa para recusar competência futura.
const vazio = () => ({
  tomador: null,
  servico: null,
  competencia: primeiroDiaDoMes(),
  discriminacao: '',
  valor: '',
  desconto_incondicionado: '',
  desconto_condicionado: '',
  deducao_valor: '',
  deducao_percentual: '',
  informacoes: '',
  percentual_simples: '',
  indicador_operacao: '',
  indicador_destinatario: '', // vazio = herda do modelo (se a nota veio de um) ou da empresa
  municipio_prestacao: '', // vazio = herda do modelo (se a nota veio de um) ou o município do emissor
  destinatario: null, // pessoa do cadastro; só vale quando o destinatário é outra pessoa (indDest = 1)
})

function formularioDe(nota) {
  const valores = nota.valores ?? {}
  const complementos = nota.complementos ?? {}
  return {
    tomador: nota.tomador_id ?? null,
    servico: nota.servico_id ?? null,
    competencia: nota.competencia,
    discriminacao: nota.servico?.descricao ?? '',
    valor: formatarDecimalParaEntrada(valores.servico ?? ''),
    desconto_incondicionado: formatarDecimalParaEntrada(valores.desconto_incondicionado ?? ''),
    desconto_condicionado: formatarDecimalParaEntrada(valores.desconto_condicionado ?? ''),
    deducao_valor: formatarDecimalParaEntrada(valores.deducao_valor ?? ''),
    deducao_percentual: formatarDecimalParaEntrada(valores.deducao_percentual ?? ''),
    informacoes: complementos.informacoes_complementares ?? '',
    percentual_simples: formatarDecimalParaEntrada(complementos.percentual_total_tributos_simples ?? ''),
    // Só o que a PRÓPRIA nota ajustou volta preenchido; o resto continua herdando do modelo ou da empresa.
    indicador_operacao: complementos.ibs_cbs_nota?.codigo_indicador_operacao ?? '',
    indicador_destinatario:
      complementos.ibs_cbs_nota?.indicador_destinatario == null ? '' : String(complementos.ibs_cbs_nota.indicador_destinatario),
    // Idem: só o município que a PRÓPRIA nota informou volta preenchido.
    municipio_prestacao: complementos.municipio_prestacao_nota ?? '',
    destinatario: complementos.destinatario_nota ?? complementos.destinatario?.pessoa ?? complementos.destinatario_modelo ?? null,
  }
}

/** Ajuste pontual de IBS/CBS (cIndOp e indDest): `null` = nada a ajustar (valem o serviço e a empresa). */
function ibsCbsDe(f) {
  const ajuste = {}
  const indicador = apenasDigitos(f.indicador_operacao, 6)
  if (indicador) ajuste.codigo_indicador_operacao = indicador
  if (f.indicador_destinatario !== '') ajuste.indicador_destinatario = Number(f.indicador_destinatario)
  return Object.keys(ajuste).length > 0 ? ajuste : null
}

/** Corpo da API: campos numéricos vazios vão como nulos. */
function corpoDe(f, modeloId = null, indDestEfetivo = 0, limparMunicipioPrestacao = false) {
  const numero = (valor) => {
    const limpo = desmascararDecimal(valor)
    return limpo === '' ? null : limpo
  }
  return {
    ...(modeloId != null ? { modelo: modeloId } : {}),
    tomador: f.tomador,
    servico: f.servico,
    competencia: f.competencia,
    discriminacao_servico: f.discriminacao,
    valores: {
      servico: desmascararDecimal(f.valor),
      desconto_incondicionado: numero(f.desconto_incondicionado),
      desconto_condicionado: numero(f.desconto_condicionado),
      deducao_valor: numero(f.deducao_valor),
      deducao_percentual: numero(f.deducao_percentual),
    },
    informacoes_complementares: f.informacoes,
    percentual_total_tributos_simples: numero(f.percentual_simples),
    ibs_cbs: ibsCbsDe(f),
    codigo_municipio_prestacao: limparMunicipioPrestacao ? '' : f.municipio_prestacao,
    destinatario: indDestEfetivo === 1 ? f.destinatario : null,
  }
}

function Linha({ rotulo, children }) {
  return (
    <div className="flex justify-between gap-4 border-b border-gray-100 py-1 dark:border-gray-900">
      <dt>{rotulo}</dt>
      <dd className="text-right">{children}</dd>
    </div>
  )
}

const ROTULO_DA_ORIGEM = { nota: 'ajuste desta nota', modelo: 'do modelo', servico: 'do serviço', empresa: 'padrão da empresa' }
const ROTULO_DA_PRESTACAO = { nota: 'informado nesta nota', modelo: 'do modelo', emissor: 'padrão: município do emissor' }
const ROTULO_DO_DESTINATARIO = { nota: 'escolhido nesta nota', modelo: 'do modelo' }

/** O grupo de IBS/CBS como vai na DPS: cada valor com a sua origem (nota, modelo ou empresa) ou por que não vai. */
function IbsCbsNaDps({ ibs, servico }) {
  if (!ibs || (!ibs.na_dps && !servico.cst_ibs_cbs)) return null
  if (!ibs.na_dps) return <Linha rotulo="IBS/CBS na DPS">Não vai na nota. {ibs.motivo}</Linha>
  const origem = (campo) => ROTULO_DA_ORIGEM[ibs.origens?.[campo]] ?? ''
  return (
    <Linha rotulo="IBS/CBS na DPS">
      Indicador da operação {ibs.codigo_indicador_operacao}{' '}
      <span className="text-xs text-gray-600 dark:text-gray-400">({origem('codigo_indicador_operacao')})</span> · destinatário{' '}
      {ibs.indicador_destinatario === 0 ? 'é o próprio tomador' : 'é outra pessoa'}{' '}
      <span className="text-xs text-gray-600 dark:text-gray-400">({origem('indicador_destinatario')})</span> · NBS {ibs.nbs} · CST{' '}
      {ibs.cst} · cClassTrib {ibs.c_class_trib}
    </Linha>
  )
}

/** Se a alíquota do ISS vai na DPS (pAliq) e por quê: a regra do Anexo VI, com o código da Sefin. */
function AliquotaNaDps({ decisao }) {
  if (!decisao) return null
  const regra = decisao.codigo_regra ? ` (regra ${decisao.codigo_regra})` : ''
  const onde = `ISSQN devido no ${decisao.regra_incidencia_descricao}`
  if (decisao.bloqueio) {
    return (
      <Linha rotulo="Alíquota do ISS na DPS">
        <span className="text-estado-erro">Bloqueia o envio{regra}.</span> {decisao.bloqueio}
      </Linha>
    )
  }
  return (
    <Linha rotulo="Alíquota do ISS na DPS">
      {decisao.envia ? 'Vai na nota' : 'Não vai na nota'}
      {regra}. {decisao.explicacao}{' '}
      <span className="text-xs text-gray-600 dark:text-gray-400">
        ({onde}, município <NomeDoMunicipio codigo={decisao.municipio_incidencia} />
        {decisao.origem_prestacao ? `, ${ROTULO_DA_PRESTACAO[decisao.origem_prestacao] ?? ''}` : ''})
      </span>
    </Linha>
  )
}

/** Conferência antes do envio: tudo o que vai na nota, já calculado, e os avisos. */
function Previa({ previa, ambiente, leiauteDescricao }) {
  const t = previa.totais
  return (
    <section aria-label="Conferência da nota" className="mt-4 space-y-3 rounded border border-gray-200 p-4 dark:border-gray-800">
      <h2 className="text-lg text-gray-900 dark:text-gray-100">Confira antes de enviar</h2>
      <dl className="text-sm">
        <Linha rotulo="Tomador">
          {previa.tomador.nome} ({previa.tomador.documento || previa.tomador.nif || 'sem documento'})
        </Linha>
        <Linha rotulo="Linha de serviço">
          {previa.servico.nome} · código {previa.servico.codigo_tributacao_nacional}
        </Linha>
        <Linha rotulo="Descrição na nota">{previa.servico.descricao}</Linha>
        <Linha rotulo="Competência">{formatarData(previa.competencia)}</Linha>
        {previa.complementos?.destinatario?.dados && (
          <Linha rotulo="Destinatário">
            {previa.complementos.destinatario.dados.nome} (
            {previa.complementos.destinatario.dados.documento || previa.complementos.destinatario.dados.nif || 'sem documento'}){' '}
            <span className="text-xs text-gray-600 dark:text-gray-400">
              ({ROTULO_DO_DESTINATARIO[previa.complementos.destinatario.origem] ?? ''})
            </span>
          </Linha>
        )}
        {previa.complementos?.local_prestacao?.codigo && (
          <Linha rotulo="Município da prestação">
            <NomeDoMunicipio codigo={previa.complementos.local_prestacao.codigo} />{' '}
            <span className="text-xs text-gray-600 dark:text-gray-400">
              ({ROTULO_DA_PRESTACAO[previa.complementos.local_prestacao.origem] ?? ''})
            </span>
          </Linha>
        )}
        <Linha rotulo="Valor do serviço">{dinheiro(t.valor_servico)}</Linha>
        {Number(t.desconto_incondicionado) > 0 && <Linha rotulo="Desconto incondicionado">{dinheiro(t.desconto_incondicionado)}</Linha>}
        {Number(t.deducao) > 0 && <Linha rotulo="Dedução">{dinheiro(t.deducao)}</Linha>}
        <Linha rotulo="Base de cálculo do ISS">{dinheiro(t.base_calculo)}</Linha>
        <Linha rotulo={`ISS (${t.aliquota_iss ?? '0'}%)${t.iss_retido ? ' — retido pelo tomador' : ''}`}>{dinheiro(t.valor_iss)}</Linha>
        {Number(t.retencao_irrf) > 0 && <Linha rotulo="Retenção de IR">{dinheiro(t.retencao_irrf)}</Linha>}
        {Number(t.retencao_csll) > 0 && <Linha rotulo="Retenção de CSLL">{dinheiro(t.retencao_csll)}</Linha>}
        {Number(t.retencao_inss) > 0 && <Linha rotulo="Retenção de INSS">{dinheiro(t.retencao_inss)}</Linha>}
        <Linha rotulo="Valor líquido a receber">
          <strong>{dinheiro(t.valor_liquido)}</strong>
        </Linha>
        <AliquotaNaDps decisao={previa.complementos?.aliquota_issqn} />
        <IbsCbsNaDps ibs={previa.ibs_cbs} servico={previa.servico} />
        <Linha rotulo="Ambiente">{AMBIENTES[ambiente] ?? ambiente}</Linha>
        <Linha rotulo="Leiaute">{leiauteDescricao}</Linha>
      </dl>
      {previa.avisos.map((aviso) => (
        <Aviso key={aviso} tipo="atencao">
          {aviso}
        </Aviso>
      ))}
    </section>
  )
}

function servicoVigentePara(lista, idOriginal, nomeOriginal) {
  if (!idOriginal) return null
  if (lista.some((s) => s.id === idOriginal)) return idOriginal
  const porNome = nomeOriginal
    ? lista.find((s) => s.nome?.toLowerCase() === nomeOriginal.toLowerCase())
    : null
  return porNome ? porNome.id : idOriginal
}

function formularioDoModelo(modelo) {
  const competencia =
    modelo.competencia_padrao === 'mes_anterior' ? primeiroDiaDoMesAnterior() : primeiroDiaDoMes()
  const valores = modelo.valores ?? {}
  return {
    ...vazio(),
    tomador: modelo.tomador ?? null,
    servico: modelo.servico ?? null,
    competencia,
    discriminacao: modelo.discriminacao_servico
      ? renderizarTextoModelo(modelo.discriminacao_servico, { competencia, dataExecucao: dataHojeIso() })
      : '',
    valor: formatarDecimalParaEntrada(valores.servico ?? ''),
    desconto_incondicionado: formatarDecimalParaEntrada(valores.desconto_incondicionado ?? ''),
    desconto_condicionado: formatarDecimalParaEntrada(valores.desconto_condicionado ?? ''),
    deducao_valor: formatarDecimalParaEntrada(valores.deducao_valor ?? ''),
    deducao_percentual: formatarDecimalParaEntrada(valores.deducao_percentual ?? ''),
    informacoes: renderizarTextoModelo(modelo.informacoes_complementares ?? '', {
      competencia,
      dataExecucao: dataHojeIso(),
    }),
    percentual_simples: formatarDecimalParaEntrada(modelo.percentual_total_tributos_simples ?? ''),
    indicador_operacao: '',
    indicador_destinatario: modelo.ibs_cbs_indicador_destinatario == null && modelo.destinatario != null ? '1' : '',
    municipio_prestacao: '',
    destinatario: modelo.destinatario ?? null,
  }
}

export default function NotaForm() {
  const { id } = useParams()
  const [searchParams] = useSearchParams()
  const navegar = useNavigate()
  const confirmar = useConfirmacao()
  const { temPermissao } = useAuth()
  const modeloParamInicial = !id ? Number(searchParams.get('modelo') || 0) || null : null
  const [f, setF] = useState(vazio)
  const [inicial, setInicial] = useState(f)
  const [pessoas, setPessoas] = useState([])
  const [servicos, setServicos] = useState([])
  const [modelosDisponiveis, setModelosDisponiveis] = useState([])
  const [modeloId, setModeloId] = useState(null)
  const [prontidao, setProntidao] = useState(null)
  const [padroesDoModelo, setPadroesDoModelo] = useState(null) // o que o modelo do rascunho definia
  const [municipioDoModelo, setMunicipioDoModelo] = useState('') // município da prestação que o modelo definia
  const [destinatarioDoModelo, setDestinatarioDoModelo] = useState(null) // pessoa que o modelo escolhia
  const [previa, setPrevia] = useState(null)
  const [erros, setErros] = useState({})
  const [erroGeral, setErroGeral] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const [concluido, setConcluido] = useState(false)
  const [destino, setDestino] = useState(null)
  const [carregandoNota, setCarregandoNota] = useState(Boolean(id))
  const [situacaoNota, setSituacaoNota] = useState(null)
  const servicoBaseDoModeloRef = useRef(null)
  const discriminacaoPendenteModeloRef = useRef(null)
  const aplicouModeloUrlRef = useRef(false)
  const servicosRef = useRef(servicos)
  const competenciaAtualRef = useRef(f.competencia)
  const salvarRascunhoAoSairRef = useRef(null)
  const salvarRascunhoAoSairEstavel = useCallback(() => salvarRascunhoAoSairRef.current?.(), [])

  useFormularioSujo(
    !concluido && JSON.stringify(f) !== JSON.stringify(inicial),
    'Há alterações não salvas. Deseja sair sem salvar ou guardar um rascunho antes?',
    { aoSalvarRascunho: salvarRascunhoAoSairEstavel },
  )

  useEffect(() => {
    servicosRef.current = servicos
  }, [servicos])

  useEffect(() => {
    competenciaAtualRef.current = f.competencia
  }, [f.competencia])

  // Só navega depois de o formulário deixar de estar "sujo" (senão o bloqueio de saída pergunta).
  useEffect(() => {
    if (destino) navegar(destino)
  }, [destino, navegar])

  useEffect(() => {
    let ativo = true
    notas.prontidao().then((r) => ativo && r.ok && setProntidao(r.dados))
    apiPessoas.listar({ ativo: 'true', tamanho: 200 }).then((r) => {
      if (ativo && r.ok) setPessoas(r.dados.results ?? r.dados)
    })
    return () => {
      ativo = false
    }
  }, [])

  const aplicarModelo = useCallback((modelo, { marcarInicial = false } = {}) => {
    if (!modelo) return
    const preenchido = formularioDoModelo(modelo)
    if (preenchido.competencia === competenciaAtualRef.current && servicosRef.current.length > 0) {
      preenchido.servico = servicoVigentePara(servicosRef.current, modelo.servico, modelo.servico_nome)
      if (!preenchido.discriminacao) {
        const encontrado = servicosRef.current.find((s) => s.id === preenchido.servico)
        preenchido.discriminacao = encontrado?.descricao ?? ''
      }
      discriminacaoPendenteModeloRef.current = null
    } else {
      discriminacaoPendenteModeloRef.current = !preenchido.discriminacao ? { marcarInicial } : null
    }
    servicoBaseDoModeloRef.current = modelo.servico ? { id: modelo.servico, nome: modelo.servico_nome } : null
    setPadroesDoModelo({
      codigo_indicador_operacao: modelo.ibs_cbs_indicador_operacao || '',
      indicador_destinatario: modelo.ibs_cbs_indicador_destinatario ?? null,
    })
    setMunicipioDoModelo(modelo.codigo_municipio_prestacao ?? '')
    setDestinatarioDoModelo(modelo.destinatario ?? null)
    setModeloId(modelo.id)
    setPrevia(null)
    setErros({})
    setErroGeral('')
    setF(preenchido)
    if (marcarInicial) setInicial(preenchido)
  }, [])

  function limparModelo() {
    servicoBaseDoModeloRef.current = null
    discriminacaoPendenteModeloRef.current = null
    setModeloId(null)
    setPadroesDoModelo(null)
    setMunicipioDoModelo('')
    setDestinatarioDoModelo(null)
    setPrevia(null)
    setErros({})
    setF(vazio())
  }

  useEffect(() => {
    if (id) return undefined
    let ativo = true
    apiModelos.listar().then(async (r) => {
      if (!ativo) return
      const lista = r.ok ? (Array.isArray(r.dados) ? r.dados : (r.dados?.results ?? [])) : []
      const ativos = lista.filter((m) => m.ativo)
      let escolhido = modeloParamInicial ? ativos.find((m) => m.id === modeloParamInicial) : null
      if (!escolhido && modeloParamInicial) {
        const detalhe = await apiModelos.obter(modeloParamInicial)
        if (ativo && detalhe.ok && detalhe.dados?.ativo) {
          escolhido = detalhe.dados
          ativos.unshift(escolhido)
        }
      }
      if (!ativo) return
      setModelosDisponiveis(ativos)
      if (escolhido && !aplicouModeloUrlRef.current) {
        aplicouModeloUrlRef.current = true
        aplicarModelo(escolhido, { marcarInicial: true })
      }
    })
    return () => {
      ativo = false
    }
  }, [id, modeloParamInicial, aplicarModelo])

  useEffect(() => {
    if (!id) return undefined
    let ativo = true
    notas.obter(id).then((r) => {
      if (!ativo) return
      if (r.ok) {
        const preenchido = formularioDe(r.dados)
        setSituacaoNota(r.dados.situacao ?? null)
        setPadroesDoModelo(r.dados.complementos?.ibs_cbs_modelo ?? null)
        setMunicipioDoModelo(r.dados.complementos?.municipio_prestacao_modelo ?? '')
        setDestinatarioDoModelo(r.dados.complementos?.destinatario_modelo ?? null)
        setF(preenchido)
        setInicial(preenchido)
      } else {
        setErroGeral(mensagemErro(r, 'Não foi possível abrir a nota.'))
      }
      setCarregandoNota(false)
    })
    return () => {
      ativo = false
    }
  }, [id])

  // Só aparecem os serviços com vigência na competência escolhida.
  useEffect(() => {
    let ativo = true
    apiServicos.listar({ vigente_em: f.competencia, ativo: 'true' }).then((r) => {
      if (!ativo || !r.ok) return
      const lista = r.dados.results ?? r.dados
      setServicos(lista)
      const base = servicoBaseDoModeloRef.current
      const pendenciaDesc = discriminacaoPendenteModeloRef.current
      if (base) {
        discriminacaoPendenteModeloRef.current = null
        const servicoResolvido = servicoVigentePara(lista, base.id, base.nome)
        const descResolvida = lista.find((s) => s.id === servicoResolvido)?.descricao ?? ''
        setF((atual) => {
          const resolvido = servicoVigentePara(lista, atual.servico, base.nome)
          const servicoEncontrado = lista.find((s) => s.id === resolvido)
          let proximo = resolvido === atual.servico ? atual : { ...atual, servico: resolvido }
          if (servicoEncontrado && servicoEncontrado.regra_incidencia !== 'LP' && proximo.municipio_prestacao) {
            proximo = { ...proximo, municipio_prestacao: '' }
          }
          if (pendenciaDesc && !proximo.discriminacao && descResolvida) {
            return { ...proximo, discriminacao: descResolvida }
          }
          return proximo
        })
        if (pendenciaDesc?.marcarInicial && descResolvida) {
          setInicial((atual) =>
            atual.discriminacao ? atual : { ...atual, servico: servicoResolvido, discriminacao: descResolvida },
          )
        }
      }
    })
    return () => {
      ativo = false
    }
  }, [f.competencia])

  // O que a nota herda quando deixa o campo em branco: o cIndOp do modelo (se o rascunho veio de um) ou
  // do serviço; o destinatário, do modelo ou da empresa.
  const empresaIbs = prontidao?.ibs_cbs
  const doModelo = padroesDoModelo ?? {}
  const indModelo = doModelo.indicador_destinatario ?? (destinatarioDoModelo ? 1 : null)
  const destinatarioHerdado = indModelo ?? empresaIbs?.indicador_destinatario ?? 0

  const servicoEscolhido = useMemo(() => servicos.find((s) => s.id === f.servico), [servicos, f.servico])
  const permiteEditarMunicipioPrestacao = servicoEscolhido?.regra_incidencia === 'LP'
  const servicoConhecidoNaoLp = Boolean(servicoEscolhido && servicoEscolhido.regra_incidencia !== 'LP')
  // O destinatário só é pedido quando ele é outra pessoa: indDest = 1, escolhido aqui ou herdado.
  const indDestEfetivo = f.indicador_destinatario !== '' ? Number(f.indicador_destinatario) : destinatarioHerdado
  const indicadorHerdado = doModelo.codigo_indicador_operacao || servicoEscolhido?.codigo_indicador_operacao || ''
  const origemDoIndicador = doModelo.codigo_indicador_operacao ? 'do modelo' : 'do serviço'
  const mudar = (campo) => (evento) => {
    setPrevia(null)
    setF((atual) => ({ ...atual, [campo]: evento.target.value }))
  }
  const escolher = (campo) => (valor) => {
    setPrevia(null)
    setF((atual) => {
      const proximo = { ...atual, [campo]: valor }
      if (campo === 'servico') {
        const selecionado = servicos.find((s) => s.id === valor)
        proximo.discriminacao = selecionado?.descricao ?? ''
        if (!valor || (selecionado && selecionado.regra_incidencia !== 'LP')) proximo.municipio_prestacao = ''
      }
      return proximo
    })
  }

  async function consultarDoFormulario(acao) {
    setOcupado(true)
    setErros({})
    setErroGeral('')
    const corpo = {
      ...corpoDe(f, !id ? modeloId : null, indDestEfetivo, servicoConhecidoNaoLp),
      rascunho: id ? Number(id) : null,
    }
    const resposta = await acao(corpo)
    setOcupado(false)
    if (!resposta.ok) {
      setErros(errosPorCampo(resposta))
      setErroGeral(mensagemErro(resposta))
      return null
    }
    return resposta
  }

  async function conferir(evento) {
    evento.preventDefault()
    const resposta = await consultarDoFormulario(notas.previa)
    if (!resposta) {
      setPrevia(null)
      return
    }
    setPrevia(resposta.dados)
  }

  async function visualizarDanfse() {
    const resposta = await consultarDoFormulario(notas.previaDanfse)
    if (resposta) abrirPdfBlob(resposta.blob, 'danfse-rascunho.pdf')
  }

  /** Grava (cria ou corrige) o rascunho e devolve o id, ou `null` com o erro na tela. */
  async function gravar() {
    const corpo = corpoDe(f, !id ? modeloId : null, indDestEfetivo, servicoConhecidoNaoLp)
    const resposta = id ? await notas.alterar(id, corpo) : await notas.criar(corpo)
    if (!resposta.ok) {
      setErros(errosPorCampo(resposta))
      setErroGeral(mensagemErro(resposta))
      return null
    }
    return resposta.dados.id
  }

  async function salvarRascunhoAoSair() {
    setOcupado(true)
    const notaId = await gravar()
    setOcupado(false)
    return Boolean(notaId)
  }

  useEffect(() => {
    salvarRascunhoAoSairRef.current = salvarRascunhoAoSair
  })

  async function salvarRascunho() {
    setOcupado(true)
    const notaId = await gravar()
    setOcupado(false)
    if (notaId) {
      setConcluido(true)
      setDestino(`/fiscal/notas/${notaId}`)
    }
  }

  async function descartarRascunho() {
    const seguir = await confirmar({
      titulo: 'Descartar este rascunho?',
      mensagem: 'O rascunho será descartado definitivamente e não poderá mais ser editado ou emitido.',
      textoConfirmar: 'Descartar rascunho',
      textoCancelar: 'Voltar',
      variante: 'perigo',
    })
    if (!seguir) return
    setOcupado(true)
    setErros({})
    setErroGeral('')
    const resposta = await rascunhos.descartar(id)
    setOcupado(false)
    if (!resposta.ok) {
      setErroGeral(mensagemErro(resposta))
      return
    }
    setConcluido(true)
    setDestino('/fiscal/notas')
  }

  async function emitir() {
    const emProducao = prontidao?.ambiente === 'producao'
    const seguir = await confirmar({
      titulo: emProducao ? 'Emitir nota com valor fiscal?' : 'Enviar a nota de teste?',
      mensagem: emProducao
        ? 'A empresa está em produção: esta nota terá valor fiscal. Depois de autorizada, só se corrige cancelando ou substituindo.'
        : 'A empresa está em produção restrita: esta nota é de teste e não tem valor fiscal.',
      textoConfirmar: 'Emitir nota',
      textoCancelar: 'Voltar',
      variante: emProducao ? 'perigo' : 'padrao',
    })
    if (!seguir) return
    setOcupado(true)
    const notaId = await gravar()
    if (!notaId) {
      setOcupado(false)
      return
    }
    const resposta = await notas.emitir(notaId)
    setOcupado(false)
    setConcluido(true)
    if (!resposta.ok) setErroGeral(mensagemErro(resposta))
    setDestino(`/fiscal/notas/${notaId}`)
  }

  if (carregandoNota) return <p className="text-sm">Carregando a nota…</p>

  const podeEmitir = Boolean(prontidao?.pronta)
  return (
    <div className="max-w-4xl">
      <h1 className="text-xl text-gray-900 dark:text-gray-100">{id ? 'Corrigir nota' : 'Nova nota'}</h1>
      {prontidao && (
        <p className="text-sm text-gray-600 dark:text-gray-400">
          Esta nota será emitida em: <strong>{AMBIENTES[prontidao.ambiente] ?? prontidao.ambiente}</strong>
        </p>
      )}
      <div className="mt-3">
        <BloqueiosDeEmissao prontidao={prontidao} />
      </div>

      <form
        onSubmit={conferir}
        noValidate
        aria-label="Dados da nota"
        className="mt-4 space-y-4 rounded border border-gray-200 p-4 dark:border-gray-800"
      >
        {!id && (temPermissao('agendamento.consultar') || modelosDisponiveis.length > 0) && (
          <fieldset className="space-y-2 rounded border border-gray-200 p-3 dark:border-gray-800">
            <legend className="px-1 text-sm font-medium">Modelo de NFS-e</legend>
            <div className="flex flex-wrap items-end gap-2">
              <div className="min-w-60 flex-1">
                <SelectBusca
                  rotulo="Usar modelo de NFS-e"
                  opcoes={modelosDisponiveis.map((m) => ({
                    valor: m.id,
                    rotulo: m.nome,
                    detalhe: [m.tomador_nome, m.servico_nome].filter(Boolean).join(' · '),
                  }))}
                  valor={modeloId}
                  aoMudar={(escolhidoId) => {
                    const encontrado = modelosDisponiveis.find((m) => m.id === escolhidoId)
                    if (encontrado) aplicarModelo(encontrado)
                  }}
                  placeholder="Escolha um modelo para preencher os campos"
                  vazio="Nenhum modelo ativo disponível."
                />
              </div>
              {modeloId !== null && (
                <button type="button" className="botao-leve" onClick={limparModelo}>
                  Limpar modelo
                </button>
              )}
            </div>
            {erros.modelo && <p className="text-xs text-estado-erro">{erros.modelo}</p>}
          </fieldset>
        )}

        <fieldset className="space-y-3">
          <legend className="text-sm">1. Quem contratou o serviço</legend>
          <SelectBusca
            rotulo="Tomador"
            obrigatorio
            opcoes={pessoas.map((p) => ({ valor: p.id, rotulo: p.nome, detalhe: p.documento_formatado }))}
            valor={f.tomador}
            aoMudar={escolher('tomador')}
            placeholder="Busque pelo nome ou documento"
            vazio="Nenhuma pessoa encontrada. Cadastre em Cadastros › Pessoas."
            erro={erros.tomador}
          />
        </fieldset>

        <fieldset className="space-y-3">
          <legend className="text-sm">
            2. Serviço prestado{' '}
            <BotaoAjuda rotulo="serviço vigente">
              A lista mostra só os serviços cuja vigência cobre a competência escolhida. Mudar a competência pode mudar os
              serviços disponíveis.
            </BotaoAjuda>
          </legend>
          <div className="grid items-start gap-3 sm:grid-cols-[13rem_minmax(0,1fr)]">
            <Campo
              rotulo="Competência"
              type="date"
              required
              className="min-h-10"
              value={f.competencia}
              onChange={mudar('competencia')}
              erro={erros.competencia}
              dica="Mês em que o serviço foi prestado."
            />
            <SelectBusca
              rotulo="Linha de serviço"
              obrigatorio
              opcoes={servicos.map((s) => ({ valor: s.id, rotulo: s.nome, detalhe: s.codigo_tributacao_nacional }))}
              valor={f.servico}
              aoMudar={escolher('servico')}
              placeholder="Escolha a linha de serviço"
              vazio="Nenhuma linha de serviço vigente nesta competência."
              erro={erros.servico}
            />
          </div>
          <div className="text-sm">
            <div>
              <label htmlFor="nota-discriminacao">Discriminação do serviço</label>
              <span aria-hidden="true" className="ml-0.5 text-estado-erro">
                *
              </span>
            </div>
            <textarea
              id="nota-discriminacao"
              className="campo mt-1"
              rows={3}
              maxLength={2000}
              required
              value={f.discriminacao}
              onChange={mudar('discriminacao')}
              aria-invalid={erros.discriminacao_servico ? 'true' : undefined}
            />
            {erros.discriminacao_servico && <p className="mt-1 text-xs text-estado-erro">{erros.discriminacao_servico}</p>}
          </div>
          <SeletorMunicipio
            rotulo="Município da prestação"
            valor={servicoConhecidoNaoLp ? '' : f.municipio_prestacao}
            aoMudar={escolher('municipio_prestacao')}
            desabilitado={!permiteEditarMunicipioPrestacao}
            erro={erros.codigo_municipio_prestacao}
            padrao={
              servicoConhecidoNaoLp
                ? prontidao?.municipio_prestacao_padrao || null
                : municipioDoModelo || prontidao?.municipio_prestacao_padrao || null
            }
            textoDoPadrao={
              !servicoConhecidoNaoLp && municipioDoModelo
                ? 'Em branco, vale o do modelo'
                : 'Em branco, vale o município do emissor'
            }
            dica="Onde o serviço foi prestado. Editável apenas quando o ISSQN incide no local da prestação (LP)."
          />
        </fieldset>

        <fieldset className="space-y-3">
          <legend className="text-sm">3. Valores</legend>
          <div className="grid gap-3 sm:grid-cols-3">
            <CampoDecimal
              tipo="moeda"
              rotulo="Valor do serviço (R$)"
              required
              value={f.valor}
              aoMudar={escolher('valor')}
              erro={erros['valores.servico']}
            />
            <CampoDecimal
              tipo="moeda"
              rotulo="Desconto incondicionado (R$)"
              value={f.desconto_incondicionado}
              aoMudar={escolher('desconto_incondicionado')}
              erro={erros['valores.desconto_incondicionado']}
            />
            <CampoDecimal
              tipo="moeda"
              rotulo="Desconto condicionado (R$)"
              value={f.desconto_condicionado}
              aoMudar={escolher('desconto_condicionado')}
              erro={erros['valores.desconto_condicionado']}
            />
            <CampoDecimal
              tipo="moeda"
              rotulo="Dedução em valor (R$)"
              value={f.deducao_valor}
              aoMudar={escolher('deducao_valor')}
              erro={erros['valores.deducao_valor']}
            />
            <CampoDecimal
              tipo="percentual"
              rotulo="Dedução em percentual (%)"
              value={f.deducao_percentual}
              aoMudar={escolher('deducao_percentual')}
              erro={erros['valores.deducao_percentual']}
              dica="Use valor ou percentual, não os dois."
            />
          </div>
          {servicoEscolhido && (
            <p className="text-xs text-gray-600 dark:text-gray-400">
              Do cadastro do serviço: ISS {servicoEscolhido.aliquota_iss ?? '—'}%
              {servicoEscolhido.iss_retido ? ' (retido pelo tomador)' : ''}. As retenções cadastradas entram no cálculo.
            </p>
          )}
        </fieldset>

        <fieldset className="space-y-3">
          <legend className="text-sm">4. Informações complementares e fiscais</legend>
          <div className="text-sm">
            <label htmlFor="nota-informacoes">Informações complementares na nota</label>
            <textarea
              id="nota-informacoes"
              className="campo mt-1"
              rows={2}
              maxLength={2000}
              value={f.informacoes}
              onChange={mudar('informacoes')}
            />
          </div>
          <div className="sm:max-w-xs">
            <CampoDecimal
              tipo="percentual"
              rotulo="Percentual aproximado de tributos — Simples Nacional (%)"
              value={f.percentual_simples}
              aoMudar={escolher('percentual_simples')}
              erro={erros.percentual_total_tributos_simples}
              dica="Só para ME/EPP optante pelo Simples. Em branco, a nota segue sem essa informação."
            />
          </div>
          {servicoEscolhido?.c_class_trib && (
            <div className="grid gap-3 sm:grid-cols-2">
              <Campo
                rotulo="Ajustar o indicador da operação (IBS/CBS)"
                inputMode="numeric"
                maxLength={6}
                value={f.indicador_operacao}
                onChange={(evento) => {
                  setPrevia(null)
                  setF((atual) => ({ ...atual, indicador_operacao: apenasDigitos(evento.target.value, 6) }))
                }}
                erro={erros.ibs_cbs}
                dica={
                  indicadorHerdado
                    ? `Só para exceções (6 dígitos). Em branco: vale o ${origemDoIndicador} (${indicadorHerdado}). O grupo de IBS/CBS só vai se a classificação do serviço exigir.`
                    : 'O serviço não tem indicador da operação. Complete o cadastro do serviço ou informe aqui (6 dígitos) para esta nota; o grupo só vai se a classificação exigir.'
                }
              />
              <CampoSelecao
                rotulo="O destinatário é o próprio tomador?"
                opcoes={[
                  { valor: '0', rotulo: 'Sim' },
                  { valor: '1', rotulo: 'Não' },
                ]}
                value={String(indDestEfetivo)}
                onChange={(evento) => {
                  const valor = evento.target.value
                  setPrevia(null)
                  setF((atual) => ({
                    ...atual,
                    indicador_destinatario: valor,
                    destinatario: valor === '0' ? null : (atual.destinatario ?? (destinatarioDoModelo || null)),
                  }))
                }}
              />
              {indDestEfetivo === 1 && (
                <div className="space-y-1 sm:col-span-2">
                  <SelectBusca
                    rotulo="Quem recebe o serviço"
                    obrigatorio
                    opcoes={pessoas.map((p) => ({ valor: p.id, rotulo: p.nome, detalhe: p.documento_formatado }))}
                    valor={f.destinatario}
                    aoMudar={escolher('destinatario')}
                    placeholder="Busque pelo nome ou documento"
                    vazio="Nenhuma pessoa encontrada. Cadastre em Cadastros › Pessoas."
                    erro={erros.destinatario}
                  />
                </div>
              )}
            </div>
          )}
        </fieldset>

        <Aviso tipo="erro">{erroGeral && Object.keys(erros).length === 0 ? erroGeral : ''}</Aviso>
        <div className="flex flex-wrap gap-2">
          <button type="submit" className="botao" disabled={ocupado}>
            Conferir a nota
          </button>
          <button type="button" className="botao-leve" disabled={ocupado} onClick={visualizarDanfse}>
            Visualizar DANFSe (rascunho)
          </button>
          <button type="button" className="botao-leve" disabled={ocupado} onClick={salvarRascunho}>
            Salvar rascunho
          </button>
          {id && situacaoNota === 'rascunho' && temPermissao('nfse.emitir') && (
            <button type="button" className="botao-perigo" disabled={ocupado} onClick={descartarRascunho}>
              Descartar rascunho
            </button>
          )}
        </div>
      </form>

      {previa && (
        <>
          <Previa previa={previa} ambiente={prontidao?.ambiente} leiauteDescricao={prontidao?.leiaute_descricao} />
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" className="botao" disabled={ocupado || !podeEmitir} onClick={emitir}>
              Emitir nota
            </button>
          </div>
          {!podeEmitir && (
            <p className="mt-2 text-xs text-gray-600 dark:text-gray-400">
              Resolva as pendências acima para liberar a emissão. Você pode salvar o rascunho enquanto isso.
            </p>
          )}
        </>
      )}
    </div>
  )
}
