import { useCallback, useEffect, useState } from 'react'
import { Link, NavLink, Outlet } from 'react-router-dom'
import { buscarVersaoApi } from '../api/versao.js'
import { useAuth } from '../contexts/AuthContext.jsx'
import { useConfirmacao } from '../contexts/ConfirmacaoContext.jsx'
import { useTema } from '../contexts/TemaContext.jsx'
import { haFormularioSujo } from '../hooks/useFormularioSujo.js'
import { useLogoUrl } from '../hooks/useLogoUrl.js'
import Aviso from './Aviso.jsx'
import EmblemaAmbiente from './EmblemaAmbiente.jsx'
import SelectBusca from './SelectBusca.jsx'
import SeletorTema from './SeletorTema.jsx'

const MEDIA_DESKTOP = '(min-width: 768px)'

const ehViewportDesktop = () =>
  typeof window === 'undefined' || typeof window.matchMedia !== 'function'
    ? true
    : window.matchMedia(MEDIA_DESKTOP).matches

const classeLink = ({ isActive }) =>
  `block rounded px-3 py-2 text-sm hover:text-accent ${isActive ? 'text-accent' : ''}`

function VersaoDoSistema() {
  const [versaoApi, setVersaoApi] = useState(null)
  const [indisponivel, setIndisponivel] = useState(false)

  const consultar = useCallback(async () => {
    const resposta = await buscarVersaoApi()
    setIndisponivel(!resposta.ok)
    setVersaoApi(resposta.ok ? resposta.dados.versao : null)
  }, [])

  useEffect(() => {
    // Consulta inicial; o estado só muda depois da resposta (assíncrona).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    consultar()
  }, [consultar])

  return (
    <footer className="mt-auto border-t border-gray-200 px-4 py-3 text-xs text-gray-600 dark:border-gray-800 dark:text-gray-400">
      <span>Interface: v{__VERSAO_APP__}</span>
      {' · '}
      <span role="status">
        {indisponivel && 'API indisponível'}
        {!indisponivel && versaoApi === null && 'Consultando a API…'}
        {!indisponivel && versaoApi !== null && `API: v${versaoApi}`}
      </span>
      {indisponivel && (
        <button type="button" className="botao-leve ml-2" onClick={consultar}>
          Consultar novamente
        </button>
      )}
    </footer>
  )
}

/**
 * Estrutura das telas autenticadas. A empresa ativa é escolhida POR ABA: o nome e o
 * CNPJ ficam sempre visíveis no topo para que ninguém opere na empresa errada.
 */
export default function Layout() {
  const { usuario, empresas, empresaAtiva, identidade, trocarEmpresa, sair, temPermissao } = useAuth()
  const confirmar = useConfirmacao()
  const { escuro } = useTema()
  const tema = escuro ? 'escuro' : 'claro'
  const urlDoLogo = useLogoUrl(tema, identidade?.logo?.[tema] ?? identidade?.logo?.claro)
  const certificado = identidade?.certificado
  const [emDesktop, setEmDesktop] = useState(ehViewportDesktop)
  const [menuAberto, setMenuAberto] = useState(ehViewportDesktop)

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return undefined
    const mql = window.matchMedia(MEDIA_DESKTOP)
    const aoMudar = (evento) => {
      setEmDesktop(evento.matches)
      setMenuAberto(evento.matches)
    }
    if (typeof mql.addEventListener === 'function') {
      mql.addEventListener('change', aoMudar)
      return () => mql.removeEventListener('change', aoMudar)
    }
    mql.addListener(aoMudar)
    return () => mql.removeListener(aoMudar)
  }, [])

  async function aoTrocarEmpresa(id) {
    if (haFormularioSujo()) {
      const trocar = await confirmar({
        titulo: 'Trocar de empresa?',
        mensagem: 'Há alterações não salvas nesta tela. Se trocar de empresa agora, elas serão perdidas.',
        variante: 'perigo',
        textoConfirmar: 'Trocar e descartar',
        textoCancelar: 'Continuar editando',
      })
      if (!trocar) return
    }
    trocarEmpresa(id)
  }

  const opcoesEmpresa = empresas.map((empresa) => {
    const nomeFantasia = (empresa.nome_fantasia ?? empresa.nome_exibicao)?.trim()
    return {
      valor: empresa.id,
      rotulo: nomeFantasia || empresa.razao_social,
      detalhe: nomeFantasia ? `${empresa.razao_social} · ${empresa.cnpj_formatado}` : empresa.cnpj_formatado,
      busca: `${empresa.razao_social} ${nomeFantasia ?? ''} ${empresa.cnpj_formatado}`,
    }
  })

  return (
    <div className="flex min-h-screen flex-col bg-gray-100 text-gray-800 dark:bg-[#121212] dark:text-gray-300">
      <header className="border-b border-gray-200 bg-white dark:border-gray-800 dark:bg-gray-900">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3 xl:flex-nowrap">
          <div className="flex min-w-0 shrink-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMenuAberto((aberto) => !aberto)}
              aria-expanded={menuAberto}
              aria-controls="menu-principal"
              aria-label="Alternar menu lateral"
              className="botao-leve inline-flex items-center justify-center px-2 py-1 text-xs"
            >
              <svg aria-hidden="true" viewBox="0 0 20 20" fill="currentColor" className="h-4 w-4">
                <path
                  fillRule="evenodd"
                  d="M3 5a1 1 0 011-1h12a1 1 0 110 2H4a1 1 0 01-1-1zm0 5a1 1 0 011-1h12a1 1 0 110 2H4a1 1 0 01-1-1zm0 5a1 1 0 011-1h12a1 1 0 110 2H4a1 1 0 01-1-1z"
                  clipRule="evenodd"
                />
              </svg>
            </button>
            <span className="font-title text-xl leading-none text-gray-900 dark:text-gray-100">freenfse</span>
            {urlDoLogo && (
              <img
                src={urlDoLogo}
                alt={`Logo de ${empresaAtiva?.razao_social ?? 'a empresa'}`}
                className="h-8 max-w-28 shrink-0 object-contain sm:max-w-32 2xl:max-w-40"
              />
            )}
          </div>

          <div className="flex min-w-0 basis-full flex-wrap items-center gap-x-3 gap-y-2 xl:basis-auto xl:flex-1 xl:flex-nowrap">
            {empresas.length > 0 ? (
              <div className="w-full max-w-full shrink-0 sm:w-64 2xl:w-72">
                <SelectBusca
                  rotulo="Empresa ativa"
                  ocultarRotulo
                  opcoes={opcoesEmpresa}
                  valor={empresaAtiva?.id ?? null}
                  aoMudar={aoTrocarEmpresa}
                  vazio="Nenhuma empresa encontrada"
                />
              </div>
            ) : (
              <span className="text-sm text-gray-600 dark:text-gray-400">Nenhuma empresa liberada</span>
            )}
            {empresaAtiva && (
              <p
                className="min-w-0 max-w-full truncate text-sm sm:flex-1"
                aria-label="Empresa em operação"
                title={`${empresaAtiva.razao_social} ${empresaAtiva.cnpj_formatado}`}
              >
                <strong className="text-gray-900 dark:text-gray-100">{empresaAtiva.razao_social}</strong>
                <span className="ml-2 text-gray-600 dark:text-gray-400">{empresaAtiva.cnpj_formatado}</span>
              </p>
            )}
            <div className="shrink-0">
              <EmblemaAmbiente ambiente={identidade?.ambiente} />
            </div>
          </div>

          <div className="flex min-w-0 max-w-full basis-full flex-wrap items-center justify-between gap-2 sm:gap-3 xl:basis-auto xl:shrink-0 xl:flex-nowrap">
            <SeletorTema />
            <div className="flex min-w-0 max-w-full flex-1 items-center justify-end gap-2 text-sm sm:flex-initial sm:gap-3">
              <span className="min-w-0 truncate sm:max-w-44 2xl:max-w-52" title={usuario.email}>
                {usuario.nome || usuario.email}
              </span>
              <button type="button" className="botao-leve shrink-0" onClick={sair}>
                Sair
              </button>
            </div>
          </div>
        </div>
      </header>

      <div className="flex flex-1 flex-col md:flex-row">
        <nav
          id="menu-principal"
          aria-label="Menu principal"
          hidden={!menuAberto}
          onClick={(evento) => {
            if (!emDesktop && evento.target.closest('a')) setMenuAberto(false)
          }}
          className={menuAberto ? 'border-b border-gray-200 p-3 md:w-56 md:shrink-0 md:border-r md:border-b-0 dark:border-gray-800' : 'hidden'}
        >
          <NavLink to="/" end className={classeLink}>
            Início
          </NavLink>
          {(temPermissao('nfse.consultar') ||
            temPermissao('agendamento.consultar') ||
            temPermissao('documentos.exportar')) && (
            <>
              <p className="titulo-grupo-menu mt-4 px-3">Notas fiscais</p>
              {temPermissao('nfse.consultar') && (
                <>
                  <NavLink to="/fiscal/notas" className={classeLink}>
                    Emissão
                  </NavLink>
                  <NavLink to="/agendamentos/rascunhos" className={classeLink}>
                    Rascunhos
                  </NavLink>
                </>
              )}
              {temPermissao('agendamento.consultar') && (
                <>
                  <NavLink to="/agendamentos" end className={classeLink}>
                    Agendamentos
                  </NavLink>
                  <NavLink to="/agendamentos/modelos" className={classeLink}>
                    Modelos de NFS-e
                  </NavLink>
                  <NavLink to="/agendamentos/historico" className={classeLink}>
                    Histórico de execuções
                  </NavLink>
                </>
              )}
              {temPermissao('documentos.exportar') && (
                <NavLink to="/documentos/exportacoes" className={classeLink}>
                  Download em lote
                </NavLink>
              )}
            </>
          )}
          {temPermissao('cadastro.consultar') && (
            <>
              <p className="titulo-grupo-menu mt-4 px-3">Cadastros</p>
              <NavLink to="/cadastros/pessoas" className={classeLink}>
                Pessoas
              </NavLink>
              <NavLink to="/cadastros/servicos" className={classeLink}>
                Linhas de serviço
              </NavLink>
            </>
          )}
          {usuario.is_master && (
            <>
              <p className="titulo-grupo-menu mt-4 px-3">Administração</p>
              <NavLink to="/admin/empresas" className={classeLink}>
                Empresas
              </NavLink>
              <NavLink to="/admin/usuarios" className={classeLink}>
                Usuários
              </NavLink>
              <NavLink to="/admin/vinculos" className={classeLink}>
                Vínculos
              </NavLink>
            </>
          )}
          <p className="titulo-grupo-menu mt-4 px-3">Configurações</p>
          {temPermissao('config.consultar') && (
            <>
              <NavLink to="/configuracoes/geral" className={classeLink}>
                Geral
              </NavLink>
              <NavLink to="/configuracoes/fiscal" className={classeLink}>
                Fiscal
              </NavLink>
            </>
          )}
          <NavLink to="/configuracoes/seguranca" className={classeLink}>
            Segurança
          </NavLink>
        </nav>

        <main className="min-w-0 flex-1 p-4 md:p-8">
          {certificado?.faixa_alerta != null && (
            <Aviso tipo={certificado.vencido ? 'erro' : 'atencao'} className="mb-4">
              {certificado.vencido
                ? 'O certificado digital da empresa venceu: não é possível emitir notas até enviar um novo. '
                : `O certificado digital da empresa vence em ${certificado.dias_para_vencer} dia(s). `}
              {temPermissao('config.consultar') && (
                <Link className="underline" to="/fiscal/certificado">
                  Ver certificado
                </Link>
              )}
            </Aviso>
          )}
          {/* A chave remonta a tela ao trocar de empresa: nenhum dado da empresa anterior sobra. */}
          <Outlet key={empresaAtiva?.id ?? 'sem-empresa'} />
        </main>
      </div>

      <VersaoDoSistema />
    </div>
  )
}
