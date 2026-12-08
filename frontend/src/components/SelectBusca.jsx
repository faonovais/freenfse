import { useEffect, useId, useMemo, useRef, useState } from 'react'

const semAcento = (texto) =>
  String(texto ?? '')
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()

/**
 * Seleção com busca. `opcoes`: [{ valor, rotulo, detalhe?, busca? }]. O texto digitado filtra
 * pelo rótulo e pelo detalhe, sem diferenciar maiúsculas nem acentos.
 */
export default function SelectBusca({
  opcoes,
  valor,
  aoMudar,
  rotulo,
  placeholder = 'Selecione…',
  vazio = 'Nenhum resultado',
  desabilitado = false,
  ocultarRotulo = false,
  obrigatorio = false,
  erro,
  dica,
  limpavel = false,
  valorVazio = '',
  maxVisiveis = Infinity,
}) {
  const [aberto, setAberto] = useState(false)
  const [busca, setBusca] = useState('')
  const [indice, setIndice] = useState(0)
  const id = useId()
  const idLista = useId()
  const idMensagem = `${id}-mensagem`
  const raizRef = useRef(null)

  const selecionada = opcoes.find((opcao) => opcao.valor === valor)
  const filtradas = useMemo(() => {
    const termo = semAcento(busca)
    if (!termo) return opcoes
    return opcoes.filter((opcao) =>
      semAcento(`${opcao.rotulo} ${opcao.detalhe ?? ''} ${opcao.busca ?? ''}`).includes(termo),
    )
  }, [opcoes, busca])
  const visiveis = Number.isFinite(maxVisiveis) ? filtradas.slice(0, maxVisiveis) : filtradas
  const indiceSeguro = visiveis.length > 0 ? Math.min(indice, visiveis.length - 1) : 0

  useEffect(() => {
    if (!aberto) return undefined
    const aoClicarFora = (evento) => {
      if (raizRef.current && !raizRef.current.contains(evento.target)) setAberto(false)
    }
    document.addEventListener('mousedown', aoClicarFora)
    return () => document.removeEventListener('mousedown', aoClicarFora)
  }, [aberto])

  function abrir() {
    setBusca('')
    setIndice(0)
    setAberto(true)
  }

  function escolher(opcao) {
    setAberto(false)
    if (opcao.valor !== valor) aoMudar(opcao.valor)
  }

  function aoTeclar(evento) {
    if (evento.key === 'ArrowDown') {
      evento.preventDefault()
      setIndice((atual) => Math.min(atual + 1, visiveis.length - 1))
    } else if (evento.key === 'ArrowUp') {
      evento.preventDefault()
      setIndice((atual) => Math.max(atual - 1, 0))
    } else if (evento.key === 'Enter') {
      evento.preventDefault()
      if (visiveis[indiceSeguro]) escolher(visiveis[indiceSeguro])
    } else if (evento.key === 'Escape') {
      setAberto(false)
    }
  }

  return (
    <div className="text-sm">
      {rotulo && !ocultarRotulo && (
        <div>
          <label htmlFor={id}>{rotulo}</label>
          {obrigatorio && (
            <span aria-hidden="true" className="ml-0.5 text-estado-erro">
              *
            </span>
          )}
        </div>
      )}
      <div ref={raizRef} className={`relative ${rotulo && !ocultarRotulo ? 'mt-1' : ''}`}>
        <div className="flex items-center gap-1">
          <button
            id={id}
            type="button"
            role="combobox"
            aria-label={rotulo}
            aria-haspopup="listbox"
            aria-expanded={aberto}
            aria-controls={aberto ? idLista : undefined}
            aria-required={obrigatorio || undefined}
            aria-invalid={erro ? 'true' : undefined}
            aria-describedby={erro || dica ? idMensagem : undefined}
            disabled={desabilitado}
            onClick={() => (aberto ? setAberto(false) : abrir())}
            className="campo flex min-h-10 min-w-0 flex-1 items-center justify-between gap-2 overflow-hidden text-left disabled:opacity-50"
          >
            <span className={`min-w-0 flex-1 truncate ${selecionada ? '' : 'text-gray-600 dark:text-gray-400'}`}>
              {selecionada ? selecionada.rotulo : placeholder}
            </span>
            <span aria-hidden="true" className="shrink-0">▾</span>
          </button>
          {limpavel && selecionada && !desabilitado && (
            <button
              type="button"
              aria-label={`Limpar ${rotulo}`}
              title={`Limpar ${rotulo}`}
              onClick={() => {
                setAberto(false)
                aoMudar(valorVazio)
              }}
              className="botao-leve shrink-0 px-2 py-2 text-xs text-gray-600 dark:text-gray-400"
            >
              ×
            </button>
          )}
        </div>
        {aberto && (
          <div className="absolute z-40 mt-1 w-full rounded border border-gray-200 bg-white shadow dark:border-gray-800 dark:bg-gray-900">
            <input
              autoFocus
              type="search"
              aria-label={`Buscar ${rotulo}`}
              className="campo rounded-b-none border-0 border-b"
              value={busca}
              onChange={(evento) => {
                setBusca(evento.target.value)
                setIndice(0)
              }}
              onKeyDown={aoTeclar}
            />
            <ul id={idLista} role="listbox" aria-label={rotulo} className="max-h-60 overflow-auto">
              {visiveis.length === 0 && (
                <li className="px-3 py-2 text-sm text-gray-600 dark:text-gray-400">{vazio}</li>
              )}
              {visiveis.map((opcao, posicao) => (
                <li
                  key={opcao.valor}
                  role="option"
                  aria-selected={opcao.valor === valor}
                  onMouseEnter={() => setIndice(posicao)}
                  onMouseDown={(evento) => {
                    evento.preventDefault()
                    escolher(opcao)
                  }}
                  className={`cursor-pointer px-3 py-2 text-sm ${
                    posicao === indiceSeguro ? 'bg-gray-100 dark:bg-gray-800' : ''
                  } ${opcao.valor === valor ? 'text-accent' : ''}`}
                >
                  <span className="block truncate">{opcao.rotulo}</span>
                  {opcao.detalhe && (
                    <span className="block truncate text-xs text-gray-600 dark:text-gray-400">{opcao.detalhe}</span>
                  )}
                </li>
              ))}
              {filtradas.length > visiveis.length && (
                <li className="border-t border-gray-100 px-3 py-1.5 text-xs text-gray-600 dark:border-gray-800 dark:text-gray-400">
                  Mostrando {visiveis.length} de {filtradas.length} resultados. Digite para refinar a busca.
                </li>
              )}
            </ul>
          </div>
        )}
      </div>
      {(erro || dica) && (
        <p id={idMensagem} className={`mt-1 text-xs ${erro ? 'text-estado-erro' : 'text-gray-600 dark:text-gray-400'}`}>
          {erro || dica}
        </p>
      )}
    </div>
  )
}
