import { useEffect, useMemo, useRef, useState } from 'react'
import { servicosOficiais } from '../../api/fiscal.js'
import Aviso from '../../components/Aviso.jsx'
import CabecalhoColuna from '../../components/CabecalhoColuna.jsx'
import Campo from '../../components/Campo.jsx'
import SelectBusca from '../../components/SelectBusca.jsx'
import { useAuth } from '../../contexts/AuthContext.jsx'
import { useConfirmacao } from '../../contexts/ConfirmacaoContext.jsx'
import { useFormularioSujo } from '../../hooks/useFormularioSujo.js'
import { useGridLocal } from '../../hooks/useGridLocal.js'
import { useLista } from '../../hooks/useLista.js'
import { errosPorCampo, mensagemErro } from '../../utils/erros.js'
import { apenasDigitos, mascararCnae, mascararCodigoNacional, mascararNbs } from '../../utils/mascaras.js'

const SEM_FILTRO = {}

function formularioDe(item) {
  return {
    codigo_cnae: apenasDigitos(item?.codigo_cnae ?? '', 7),
    codigo_tributacao_nacional: apenasDigitos(item?.codigo_tributacao_nacional ?? '', 6),
    nbs: apenasDigitos(item?.nbs ?? '', 9),
    cst_ibs_cbs: apenasDigitos(item?.cst_ibs_cbs ?? '', 3),
    c_class_trib: apenasDigitos(item?.c_class_trib ?? '', 6),
    codigo_indicador_operacao: apenasDigitos(item?.codigo_indicador_operacao ?? '', 6),
    ativo: item?.ativo ?? true,
  }
}

function corpoDe(f) {
  return {
    codigo_cnae: apenasDigitos(f.codigo_cnae, 7),
    codigo_tributacao_nacional: apenasDigitos(f.codigo_tributacao_nacional, 6),
    nbs: apenasDigitos(f.nbs, 9),
    cst_ibs_cbs: apenasDigitos(f.cst_ibs_cbs, 3),
    c_class_trib: apenasDigitos(f.c_class_trib, 6),
    codigo_indicador_operacao: apenasDigitos(f.codigo_indicador_operacao, 6),
    ativo: f.ativo,
  }
}

function garantirOpcaoAtual(lista, valor, rotuloPadrao, detalhePadrao = '') {
  if (!valor || lista.some((opcao) => opcao.valor === valor)) return lista
  return [{ valor, rotulo: rotuloPadrao, ...(detalhePadrao ? { detalhe: detalhePadrao } : {}), busca: valor }, ...lista]
}

function FormServicoOficial({ item, aoSalvar, aoCancelar }) {
  const novo = !item
  const inicial = useMemo(() => formularioDe(item), [item])
  const [f, setF] = useState(inicial)
  const [erros, setErros] = useState({})
  const [erroGeral, setErroGeral] = useState('')
  const [salvando, setSalvando] = useState(false)
  const [salvo, setSalvo] = useState(false)
  const [catalogo, setCatalogo] = useState(null)
  const [erroCatalogo, setErroCatalogo] = useState('')
  const permitirAutoRef = useRef(false)
  const ultimoLimpoRef = useRef(null)

  useFormularioSujo(!salvo && JSON.stringify(f) !== JSON.stringify(inicial))

  const filtrosCatalogo = useMemo(
    () => ({
      codigo_nacional: f.codigo_tributacao_nacional,
      nbs: f.nbs,
      codigo_indicador_operacao: f.codigo_indicador_operacao,
      cst_ibs_cbs: f.cst_ibs_cbs,
      c_class_trib: f.c_class_trib,
    }),
    [f.codigo_tributacao_nacional, f.nbs, f.codigo_indicador_operacao, f.cst_ibs_cbs, f.c_class_trib],
  )

  useEffect(() => {
    let ativo = true
    servicosOficiais.catalogo(filtrosCatalogo).then((resposta) => {
      if (!ativo) return
      if (!resposta.ok) {
        setErroCatalogo(mensagemErro(resposta))
        return
      }
      setErroCatalogo('')
      const dados = resposta.dados
      setCatalogo(dados)
      if (!permitirAutoRef.current) return

      const validosLc116 = (dados.itens_lc116 ?? []).map((opcao) => opcao.codigo)
      const validosNbs = (dados.nbs_opcoes ?? []).map((opcao) => opcao.nbs)
      const validosIndop = (dados.indicadores ?? []).map((opcao) => opcao.codigo)
      const validosClass = (dados.classificacoes ?? []).map((opcao) => opcao.codigo)
      const validosCst =
        dados.csts?.length > 0
          ? dados.csts.map((opcao) => opcao.codigo)
          : [...new Set((dados.classificacoes ?? []).map((opcao) => opcao.cst).filter(Boolean))]

      setF((atual) => {
        const proximo = { ...atual }
        if (proximo.codigo_tributacao_nacional && !validosLc116.includes(proximo.codigo_tributacao_nacional)) {
          proximo.codigo_tributacao_nacional = ''
        }
        if (proximo.nbs && !validosNbs.includes(proximo.nbs)) {
          proximo.nbs = ''
        }
        if (proximo.codigo_indicador_operacao && !validosIndop.includes(proximo.codigo_indicador_operacao)) {
          proximo.codigo_indicador_operacao = ''
        }
        if (proximo.cst_ibs_cbs && !validosCst.includes(proximo.cst_ibs_cbs)) {
          proximo.cst_ibs_cbs = ''
        }
        if (proximo.c_class_trib && !validosClass.includes(proximo.c_class_trib)) {
          proximo.c_class_trib = ''
        }

        const temFiltroTrio = Boolean(
          proximo.codigo_tributacao_nacional || proximo.nbs || proximo.codigo_indicador_operacao,
        )
        if (temFiltroTrio) {
          if (
            !proximo.codigo_tributacao_nacional &&
            ultimoLimpoRef.current !== 'codigo_tributacao_nacional' &&
            validosLc116.length === 1
          ) {
            proximo.codigo_tributacao_nacional = validosLc116[0]
          }
          if (!proximo.nbs && ultimoLimpoRef.current !== 'nbs' && validosNbs.length === 1) {
            proximo.nbs = validosNbs[0]
          }
          if (
            !proximo.codigo_indicador_operacao &&
            ultimoLimpoRef.current !== 'codigo_indicador_operacao' &&
            validosIndop.length === 1
          ) {
            proximo.codigo_indicador_operacao = validosIndop[0]
          }
        }

        const temFiltroTrib = Boolean(proximo.cst_ibs_cbs || proximo.c_class_trib)
        if (temFiltroTrib) {
          if (!proximo.cst_ibs_cbs && ultimoLimpoRef.current !== 'cst_ibs_cbs' && validosCst.length === 1) {
            proximo.cst_ibs_cbs = validosCst[0]
          }
          if (!proximo.c_class_trib && ultimoLimpoRef.current !== 'c_class_trib' && validosClass.length === 1) {
            proximo.c_class_trib = validosClass[0]
          }
        }

        const mudou = Object.keys(proximo).some((chave) => proximo[chave] !== atual[chave])
        return mudou ? proximo : atual
      })
    })
    return () => {
      ativo = false
    }
  }, [filtrosCatalogo])

  function aoSelecionarCampo(campo, valor) {
    permitirAutoRef.current = true
    ultimoLimpoRef.current = valor ? null : campo
    setF((atual) => ({ ...atual, [campo]: valor }))
  }

  const opcoesCnae = useMemo(() => {
    const lista = (catalogo?.cnaes ?? []).map((cnae) => ({
      valor: cnae.codigo,
      rotulo: `${cnae.codigo_formatado || mascararCnae(cnae.codigo)} — ${cnae.descricao}`,
      detalhe: cnae.da_empresa ? 'CNAE cadastrado na empresa' : undefined,
      busca: cnae.codigo,
    }))
    return garantirOpcaoAtual(
      lista,
      f.codigo_cnae,
      item?.descricao_cnae
        ? `${mascararCnae(f.codigo_cnae)} — ${item.descricao_cnae}`
        : mascararCnae(f.codigo_cnae),
    )
  }, [catalogo, f.codigo_cnae, item])

  const opcoesLc116 = useMemo(() => {
    const lista = (catalogo?.itens_lc116 ?? []).map((opcao) => ({
      valor: opcao.codigo,
      rotulo: opcao.descricao ? `${opcao.codigo_formatado} — ${opcao.descricao}` : opcao.codigo_formatado,
      detalhe: opcao.nbs_disponiveis ? `${opcao.nbs_disponiveis} NBS disponível(is)` : undefined,
      busca: opcao.codigo,
    }))
    return garantirOpcaoAtual(
      lista,
      f.codigo_tributacao_nacional,
      item?.descricao_item_lc116 || mascararCodigoNacional(f.codigo_tributacao_nacional),
    )
  }, [catalogo, f.codigo_tributacao_nacional, item])

  const opcoesNbs = useMemo(() => {
    const lista = (catalogo?.nbs_opcoes ?? []).map((opcao) => ({
      valor: opcao.nbs,
      rotulo: opcao.nbs_formatado || mascararNbs(opcao.nbs),
      detalhe: opcao.indicadores?.length ? `cIndOp: ${opcao.indicadores.join(', ')}` : undefined,
      busca: opcao.nbs,
    }))
    return garantirOpcaoAtual(lista, f.nbs, mascararNbs(f.nbs))
  }, [catalogo, f.nbs])

  const opcoesIndicadores = useMemo(() => {
    const lista = (catalogo?.indicadores ?? []).map((ind) => ({
      valor: ind.codigo,
      rotulo: ind.local_fornecimento ? `${ind.codigo} — ${ind.local_fornecimento}` : ind.codigo,
      detalhe: ind.classes_possiveis?.length ? `Anexo VIII cClassTrib: ${ind.classes_possiveis.join(', ')}` : undefined,
      busca: ind.codigo,
    }))
    return garantirOpcaoAtual(
      lista,
      f.codigo_indicador_operacao,
      item?.local_fornecimento
        ? `${f.codigo_indicador_operacao} — ${item.local_fornecimento}`
        : f.codigo_indicador_operacao,
    )
  }, [catalogo, f.codigo_indicador_operacao, item])

  const opcoesCst = useMemo(() => {
    const base =
      catalogo?.csts?.length > 0
        ? catalogo.csts
        : [...new Set((catalogo?.classificacoes ?? []).map((c) => c.cst).filter(Boolean))].map((codigo) => ({
            codigo,
            sugerido_no_anexo_viii: false,
          }))
    const lista = base.map((cst) => ({
      valor: cst.codigo,
      rotulo: cst.codigo,
      detalhe: cst.sugerido_no_anexo_viii ? 'Sugerido no Anexo VIII para a combinação' : undefined,
    }))
    return garantirOpcaoAtual(lista, f.cst_ibs_cbs, f.cst_ibs_cbs)
  }, [catalogo, f.cst_ibs_cbs])

  const opcoesClassificacao = useMemo(() => {
    const lista = (catalogo?.classificacoes ?? []).map((itemClass) => ({
      valor: itemClass.codigo,
      rotulo: itemClass.descricao ? `${itemClass.codigo} — ${itemClass.descricao}` : itemClass.codigo,
      detalhe: `CST ${itemClass.cst}${itemClass.sugerida_no_anexo_viii ? ' · Sugerida no Anexo VIII' : ''}`,
      busca: itemClass.codigo,
    }))
    return garantirOpcaoAtual(
      lista,
      f.c_class_trib,
      item?.descricao_class_trib ? `${f.c_class_trib} — ${item.descricao_class_trib}` : f.c_class_trib,
    )
  }, [catalogo, f.c_class_trib, item])

  async function salvar(evento) {
    evento.preventDefault()
    setSalvando(true)
    setErros({})
    setErroGeral('')
    const corpo = corpoDe(f)
    const resposta = novo
      ? await servicosOficiais.criar(corpo)
      : await servicosOficiais.alterar(item.id, corpo)
    setSalvando(false)
    if (!resposta.ok) {
      setErros(errosPorCampo(resposta))
      setErroGeral(mensagemErro(resposta))
      return
    }
    setSalvo(true)
    aoSalvar()
  }

  return (
    <form
      onSubmit={salvar}
      aria-label={novo ? 'Novo serviço oficial' : 'Editar serviço oficial'}
      className="mt-4 space-y-4 rounded border border-gray-200 bg-white p-4 dark:border-gray-800 dark:bg-gray-900"
    >
      <h3 className="text-base font-medium text-gray-900 dark:text-gray-100">
        {novo ? 'Novo serviço oficial' : 'Editar serviço oficial'}
      </h3>
      <p className="text-xs text-gray-600 dark:text-gray-400">
        Os seletores filtram automaticamente as combinações oficiais válidas entre LC 116, NBS, cIndOp, CST e
        classificação tributária.
      </p>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <SelectBusca
          rotulo="CNAE"
          obrigatorio
          limpavel
          maxVisiveis={200}
          opcoes={opcoesCnae}
          valor={f.codigo_cnae}
          aoMudar={(valor) => aoSelecionarCampo('codigo_cnae', valor)}
          erro={erros.codigo_cnae}
          placeholder="Buscar por código ou descrição do CNAE"
          dica="Subclasse CNAE 2.3 oficial (IBGE)."
        />
        <SelectBusca
          rotulo="Código de tributação nacional (LC 116)"
          obrigatorio
          limpavel
          opcoes={opcoesLc116}
          valor={f.codigo_tributacao_nacional}
          aoMudar={(valor) => aoSelecionarCampo('codigo_tributacao_nacional', valor)}
          erro={erros.codigo_tributacao_nacional}
          placeholder="Selecione o item da LC 116"
          dica="Filtra e é filtrado pelas opções compatíveis de NBS e cIndOp."
        />
        <SelectBusca
          rotulo="NBS"
          obrigatorio
          limpavel
          maxVisiveis={200}
          opcoes={opcoesNbs}
          valor={f.nbs}
          aoMudar={(valor) => aoSelecionarCampo('nbs', valor)}
          erro={erros.nbs}
          placeholder="Selecione a NBS compatível"
          dica="Lista somente os códigos NBS correlacionados no Anexo VIII."
        />
        <SelectBusca
          rotulo="Indicador da operação (cIndOp)"
          obrigatorio
          limpavel
          opcoes={opcoesIndicadores}
          valor={f.codigo_indicador_operacao}
          aoMudar={(valor) => aoSelecionarCampo('codigo_indicador_operacao', valor)}
          erro={erros.codigo_indicador_operacao}
          placeholder="Selecione o cIndOp"
          dica="Preenchido automaticamente quando há uma única opção possível."
        />
        <SelectBusca
          rotulo="CST do IBS/CBS"
          obrigatorio
          limpavel
          opcoes={opcoesCst}
          valor={f.cst_ibs_cbs}
          aoMudar={(valor) => aoSelecionarCampo('cst_ibs_cbs', valor)}
          erro={erros.cst_ibs_cbs}
          placeholder="Selecione o CST"
          dica="3 dígitos (prefixo do cClassTrib, regra E0959)."
        />
        <SelectBusca
          rotulo="Classificação tributária (cClassTrib)"
          obrigatorio
          limpavel
          opcoes={opcoesClassificacao}
          valor={f.c_class_trib}
          aoMudar={(valor) => aoSelecionarCampo('c_class_trib', valor)}
          erro={erros.c_class_trib}
          placeholder="Selecione o cClassTrib"
          dica="Ordenado com as classificações sugeridas no Anexo VIII no topo."
        />
      </div>

      <Aviso tipo="erro">{erroCatalogo}</Aviso>
      <Aviso tipo="erro">{erroGeral && Object.keys(erros).length === 0 ? erroGeral : ''}</Aviso>
      <div className="flex gap-2">
        <button type="submit" className="botao" disabled={salvando}>
          {novo ? 'Cadastrar serviço oficial' : 'Salvar'}
        </button>
        <button type="button" className="botao-leve" onClick={aoCancelar}>
          Cancelar
        </button>
      </div>
    </form>
  )
}

/**
 * Cadastro e consulta de serviços oficiais (CNAE + LC 116 + NBS + IBS/CBS) vinculados à empresa.
 */
export default function ServicosOficiais({ embutido = false }) {
  const Titulo = embutido ? 'h2' : 'h1'
  const confirmar = useConfirmacao()
  const { temPermissao } = useAuth()
  const podeEditar = temPermissao('config.editar')
  const [busca, setBusca] = useState('')
  const [filtros, setFiltros] = useState(SEM_FILTRO)
  const { itens, carregando, erro, recarregar } = useLista(servicosOficiais.listar, filtros)
  const { itensOrdenados, ordenacao, ordenarPor } = useGridLocal(itens, {
    colunaInicial: 'codigo_cnae',
    acessores: {
      codigo_cnae: (item) => item.codigo_cnae || null,
    },
  })
  const [edicao, setEdicao] = useState(null)
  const [erroAcao, setErroAcao] = useState('')

  async function alternarAtivo(item) {
    if (item.ativo) {
      const desativar = await confirmar({
        titulo: 'Desativar serviço oficial?',
        mensagem: `O vínculo oficial ${item.codigo_tributacao_nacional} (NBS ${item.nbs}) não poderá ser selecionado em novos serviços desta empresa.`,
        variante: 'perigo',
        textoConfirmar: 'Desativar',
      })
      if (!desativar) return
    }
    setErroAcao('')
    const resposta = await servicosOficiais.alterar(item.id, { ativo: !item.ativo })
    if (!resposta.ok) setErroAcao(mensagemErro(resposta))
    recarregar()
  }

  return (
    <section>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <Titulo
            className={
              embutido ? 'text-lg text-gray-900 dark:text-gray-100' : 'text-2xl text-gray-900 dark:text-gray-100'
            }
          >
            Serviços oficiais
          </Titulo>
          <p className="mt-1 text-sm text-gray-600 dark:text-gray-400">
            Combinações oficiais de CNAE, tributação nacional (LC 116), NBS e classificação IBS/CBS disponíveis para o
            cadastro de serviços da empresa.
          </p>
        </div>
        {podeEditar && (
          <button type="button" className="botao" onClick={() => setEdicao('novo')}>
            Novo serviço oficial
          </button>
        )}
      </div>

      <form
        role="search"
        className="mt-4 flex flex-wrap items-end gap-2"
        onSubmit={(evento) => {
          evento.preventDefault()
          setFiltros(busca.trim() ? { busca: busca.trim() } : SEM_FILTRO)
        }}
      >
        <div className="w-64">
          <Campo rotulo="Buscar serviço oficial" value={busca} onChange={(e) => setBusca(e.target.value)} />
        </div>
        <button type="submit" className="botao-leve">
          Filtrar
        </button>
      </form>

      {edicao && (
        <FormServicoOficial
          key={edicao === 'novo' ? 'novo' : edicao.id}
          item={edicao === 'novo' ? null : edicao}
          aoSalvar={() => {
            setEdicao(null)
            recarregar()
          }}
          aoCancelar={() => setEdicao(null)}
        />
      )}

      <Aviso tipo="erro" className="mt-4">
        {erroAcao || erro}
      </Aviso>

      <div className="mt-4 overflow-x-auto rounded border border-gray-200 bg-white dark:border-gray-800 dark:bg-gray-900">
        <table className="w-full text-left text-sm">
          <caption className="sr-only">Serviços oficiais vinculados</caption>
          <thead className="border-b border-gray-200 dark:border-gray-800">
            <tr>
              <CabecalhoColuna rotulo="CNAE" coluna="codigo_cnae" ordenacao={ordenacao} aoOrdenar={ordenarPor} />
              <CabecalhoColuna
                rotulo="Código LC 116"
                coluna="codigo_tributacao_nacional"
                ordenacao={ordenacao}
                aoOrdenar={ordenarPor}
              />
              <CabecalhoColuna rotulo="NBS" coluna="nbs" ordenacao={ordenacao} aoOrdenar={ordenarPor} />
              <CabecalhoColuna
                rotulo="CST / cClassTrib"
                coluna="c_class_trib"
                ordenacao={ordenacao}
                aoOrdenar={ordenarPor}
              />
              <CabecalhoColuna
                rotulo="cIndOp"
                coluna="codigo_indicador_operacao"
                ordenacao={ordenacao}
                aoOrdenar={ordenarPor}
              />
              <CabecalhoColuna rotulo="Situação" coluna="ativo" ordenacao={ordenacao} aoOrdenar={ordenarPor} />
              {podeEditar && <th scope="col" className="px-3 py-2 text-right">Ações</th>}
            </tr>
          </thead>
          <tbody>
            {carregando && (
              <tr>
                <td colSpan={7} className="px-3 py-4 text-gray-600 dark:text-gray-400">
                  Carregando…
                </td>
              </tr>
            )}
            {!carregando && itens.length === 0 && (
              <tr>
                <td colSpan={7} className="px-3 py-4 text-gray-600 dark:text-gray-400">
                  Nenhum serviço oficial vinculado a esta empresa.
                </td>
              </tr>
            )}
            {itensOrdenados.map((item) => (
              <tr key={item.id} className="border-b border-gray-200 last:border-0 dark:border-gray-800">
                <td className="px-3 py-2">
                  <span className="font-medium tabular-nums">
                    {item.cnae_formatado || mascararCnae(item.codigo_cnae) || '—'}
                  </span>
                  {item.descricao_cnae && (
                    <span className="block text-xs text-gray-600 dark:text-gray-400">{item.descricao_cnae}</span>
                  )}
                </td>
                <td className="px-3 py-2">
                  <span className="font-medium tabular-nums">{item.codigo_tributacao_nacional}</span>
                  {item.descricao_item_lc116 && (
                    <span className="block text-xs text-gray-600 dark:text-gray-400">{item.descricao_item_lc116}</span>
                  )}
                </td>
                <td className="px-3 py-2 tabular-nums">{item.nbs}</td>
                <td className="px-3 py-2">
                  <span className="tabular-nums">
                    {item.cst_ibs_cbs} / {item.c_class_trib}
                  </span>
                  {item.descricao_class_trib && (
                    <span className="block text-xs text-gray-600 dark:text-gray-400">{item.descricao_class_trib}</span>
                  )}
                </td>
                <td className="px-3 py-2">
                  <span className="tabular-nums">{item.codigo_indicador_operacao}</span>
                  {item.local_fornecimento && (
                    <span className="block text-xs text-gray-600 dark:text-gray-400">{item.local_fornecimento}</span>
                  )}
                </td>
                <td className={`px-3 py-2 ${item.ativo ? 'text-estado-sucesso' : 'text-estado-neutro'}`}>
                  {item.ativo ? 'Ativo' : 'Inativo'}
                </td>
                {podeEditar && (
                  <td className="px-3 py-2">
                    <div className="celula-acoes">
                      <button
                        type="button"
                        className="botao-acao-grid"
                        aria-label={`Editar serviço oficial ${item.codigo_tributacao_nacional} NBS ${item.nbs}`}
                        onClick={() => setEdicao(item)}
                      >
                        Editar
                      </button>
                      <button
                        type="button"
                        className="botao-acao-grid"
                        aria-label={`${item.ativo ? 'Desativar' : 'Reativar'} serviço oficial ${item.codigo_tributacao_nacional} NBS ${item.nbs}`}
                        onClick={() => alternarAtivo(item)}
                      >
                        {item.ativo ? 'Desativar' : 'Reativar'}
                      </button>
                    </div>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}
