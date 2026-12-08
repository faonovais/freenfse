import { useEffect, useId, useState } from 'react'
import { municipios } from '../api/cadastros.js'
import NomeDoMunicipio from './NomeDoMunicipio.jsx'

const ESPERA_DA_BUSCA_MS = 250

/**
 * Escolha de município pelo nome (o usuário não digita o código IBGE). Mostra "Nome/UF" do
 * município escolhido e busca no servidor enquanto digita, a partir de 2 letras.
 *
 * Com `padrao` (código IBGE), o campo em branco significa "vale o padrão": mostra qual é (`textoDoPadrao`) e,
 * com um município escolhido, oferece "Voltar ao padrão", que devolve o valor vazio.
 */
export default function SeletorMunicipio({
  rotulo,
  valor,
  aoMudar,
  erro,
  dica,
  obrigatorio = false,
  desabilitado = false,
  padrao = null,
  textoDoPadrao = 'Padrão',
  apiMunicipios = municipios,
}) {
  const id = useId()
  const idMensagem = `${id}-mensagem`
  const [escolhido, setEscolhido] = useState(null)
  const [padraoResolvido, setPadraoResolvido] = useState(null)
  const [busca, setBusca] = useState('')
  const [resultados, setResultados] = useState([])
  const [aberto, setAberto] = useState(false)

  // Mostra o nome do município já gravado (só temos o código).
  useEffect(() => {
    let ativo = true
    if (!valor) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setEscolhido(null)
      return undefined
    }
    apiMunicipios.obterPorCodigo(valor).then((resposta) => {
      if (ativo && resposta.ok && resposta.dados.length > 0) setEscolhido(resposta.dados[0])
    })
    return () => {
      ativo = false
    }
  }, [valor, apiMunicipios])

  useEffect(() => {
    if (!desabilitado || valor || !padrao) return undefined
    let ativo = true
    apiMunicipios.obterPorCodigo(padrao).then((resposta) => {
      if (ativo && resposta.ok && resposta.dados.length > 0) setPadraoResolvido(resposta.dados[0])
    })
    return () => {
      ativo = false
    }
  }, [desabilitado, valor, padrao, apiMunicipios])

  useEffect(() => {
    if (desabilitado || busca.trim().length < 2) return undefined
    let ativo = true
    const temporizador = setTimeout(() => {
      apiMunicipios.buscar(busca.trim()).then((resposta) => {
        if (ativo) setResultados(resposta.ok ? resposta.dados : [])
      })
    }, ESPERA_DA_BUSCA_MS)
    return () => {
      ativo = false
      clearTimeout(temporizador)
    }
  }, [busca, apiMunicipios, desabilitado])

  function escolher(municipio) {
    setEscolhido(municipio)
    setAberto(false)
    setBusca('')
    setResultados([])
    aoMudar(municipio.codigo)
  }

  const municipioPadraoAtual = padraoResolvido?.codigo === padrao ? padraoResolvido : null
  const municipioDesabilitado = valor ? escolhido : municipioPadraoAtual
  const codigoDesabilitado = valor || padrao
  const textoDesabilitado = municipioDesabilitado
    ? `${municipioDesabilitado.nome}/${municipioDesabilitado.uf} (IBGE ${municipioDesabilitado.codigo})`
    : codigoDesabilitado
      ? `IBGE ${codigoDesabilitado}`
      : '—'

  const rotuloComAsterisco = (
    <div>
      <label htmlFor={id}>{rotulo}</label>
      {obrigatorio && (
        <span aria-hidden="true" className="ml-0.5 text-estado-erro">
          *
        </span>
      )}
    </div>
  )

  if (desabilitado) {
    return (
      <div className="text-sm">
        {rotuloComAsterisco}
        <input
          id={id}
          type="text"
          disabled
          readOnly
          aria-describedby={erro || dica ? idMensagem : undefined}
          className="campo mt-1 cursor-not-allowed opacity-75"
          value={textoDesabilitado}
        />
        {(erro || dica) && (
          <p id={idMensagem} className={`mt-1 text-xs ${erro ? 'text-estado-erro' : 'text-gray-600 dark:text-gray-400'}`}>
            {erro || dica}
          </p>
        )}
      </div>
    )
  }

  return (
    <div className="relative text-sm">
      {rotuloComAsterisco}
      <input
        id={id}
        role="combobox"
        aria-expanded={aberto}
        aria-autocomplete="list"
        aria-required={obrigatorio || undefined}
        aria-invalid={erro ? 'true' : undefined}
        aria-describedby={erro || dica ? idMensagem : undefined}
        autoComplete="off"
        className="campo mt-1"
        placeholder={escolhido ? `${escolhido.nome}/${escolhido.uf}` : 'Digite o nome do município'}
        value={busca}
        onFocus={() => setAberto(true)}
        onChange={(evento) => {
          setBusca(evento.target.value)
          setAberto(true)
        }}
      />
      {escolhido && !busca && (
        <p className="mt-1 text-xs">
          Selecionado: <strong>{escolhido.nome}/{escolhido.uf}</strong> (IBGE {escolhido.codigo})
        </p>
      )}
      {padrao && !valor && !busca && (
        <p className="mt-1 text-xs">
          {textoDoPadrao}: <strong><NomeDoMunicipio codigo={padrao} /></strong>
        </p>
      )}
      {padrao && valor && (
        <button type="button" className="botao-leve mt-1 text-xs" onClick={() => aoMudar('')}>
          Voltar ao padrão
        </button>
      )}
      {aberto && busca.trim().length >= 2 && (
        <ul
          role="listbox"
          aria-label={`Municípios encontrados para ${rotulo}`}
          className="absolute z-40 mt-1 max-h-60 w-full overflow-auto rounded border border-gray-200 bg-white shadow dark:border-gray-800 dark:bg-gray-900"
        >
          {resultados.length === 0 && (
            <li className="px-3 py-2 text-gray-600 dark:text-gray-400">Nenhum município encontrado</li>
          )}
          {resultados.map((municipio) => (
            <li
              key={municipio.codigo}
              role="option"
              aria-selected={municipio.codigo === valor}
              className="cursor-pointer px-3 py-2 hover:bg-gray-100 dark:hover:bg-gray-800"
              onMouseDown={(evento) => {
                evento.preventDefault()
                escolher(municipio)
              }}
            >
              {municipio.nome}/{municipio.uf}
              <span className="block text-xs text-gray-600 dark:text-gray-400">IBGE {municipio.codigo}</span>
            </li>
          ))}
        </ul>
      )}
      {(erro || dica) && (
        <p id={idMensagem} className={`mt-1 text-xs ${erro ? 'text-estado-erro' : 'text-gray-600 dark:text-gray-400'}`}>
          {erro || dica}
        </p>
      )}
    </div>
  )
}
