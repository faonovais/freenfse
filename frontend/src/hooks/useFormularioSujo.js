import { useEffect, useRef } from 'react'
import { useBlocker } from 'react-router-dom'
import { useConfirmacao } from '../contexts/ConfirmacaoContext.jsx'

// Quantos formulários alterados existem agora (a troca de empresa também consulta isto).
let formulariosSujos = 0

export function haFormularioSujo() {
  return formulariosSujos > 0
}

/**
 * Protege um formulário alterado: avisa ao fechar/recarregar a aba e pede confirmação
 * ao navegar para outra tela. Precisa de um roteador de dados (createBrowserRouter).
 */
export function useFormularioSujo(
  sujo,
  mensagem = 'Há alterações não salvas. Deseja sair sem salvar?',
  { aoSalvarRascunho, textoSalvarRascunho = 'Salvar rascunho' } = {},
) {
  const confirmar = useConfirmacao()
  const bloqueio = useBlocker(sujo)
  const aoSalvarRef = useRef(aoSalvarRascunho)
  const temSalvarRascunho = Boolean(aoSalvarRascunho)

  useEffect(() => {
    aoSalvarRef.current = aoSalvarRascunho
  }, [aoSalvarRascunho])

  useEffect(() => {
    if (!sujo) return undefined
    formulariosSujos += 1
    const aoFechar = (evento) => {
      evento.preventDefault()
      evento.returnValue = ''
    }
    window.addEventListener('beforeunload', aoFechar)
    return () => {
      formulariosSujos -= 1
      window.removeEventListener('beforeunload', aoFechar)
    }
  }, [sujo])

  useEffect(() => {
    if (bloqueio.state !== 'blocked') return
    confirmar({
      titulo: 'Sair sem salvar?',
      mensagem,
      variante: 'perigo',
      textoConfirmar: 'Sair sem salvar',
      ...(temSalvarRascunho ? { textoAlternativo: textoSalvarRascunho, varianteAlternativo: 'primario' } : {}),
      textoCancelar: 'Continuar editando',
    }).then(async (resposta) => {
      if (resposta === 'alternativo' && aoSalvarRef.current) {
        const salvo = await aoSalvarRef.current()
        if (salvo) bloqueio.proceed()
        else bloqueio.reset()
        return
      }
      if (resposta) bloqueio.proceed()
      else bloqueio.reset()
    })
  }, [bloqueio, confirmar, mensagem, temSalvarRascunho, textoSalvarRascunho])
}
