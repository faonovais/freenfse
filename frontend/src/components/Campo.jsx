import { useId } from 'react'

/** Campo de formulário com rótulo, afixos opcionais (`R$`, `%`) e mensagem ligada ao campo (acessível). */
export default function Campo({ rotulo, erro, dica, prefixo, sufixo, inputRef, className = '', ...propriedades }) {
  const id = useId()
  const idMensagem = `${id}-mensagem`
  const entrada = (
    <input
      ref={inputRef}
      id={id}
      className={`campo ${prefixo || sufixo ? 'min-w-0 flex-1' : 'mt-1'} ${className}`.trim()}
      aria-invalid={erro ? 'true' : undefined}
      aria-describedby={erro || dica ? idMensagem : undefined}
      {...propriedades}
    />
  )
  return (
    <div className="text-sm">
      <div>
        <label htmlFor={id}>{rotulo}</label>
        {propriedades.required && (
          <span aria-hidden="true" className="ml-0.5 text-estado-erro">
            *
          </span>
        )}
      </div>
      {prefixo || sufixo ? (
        <div className="mt-1 flex items-center gap-1.5">
          {prefixo && (
            <span aria-hidden="true" className="shrink-0 text-xs font-medium text-gray-600 dark:text-gray-400">
              {prefixo}
            </span>
          )}
          {entrada}
          {sufixo && (
            <span aria-hidden="true" className="shrink-0 text-xs font-medium text-gray-600 dark:text-gray-400">
              {sufixo}
            </span>
          )}
        </div>
      ) : (
        entrada
      )}
      {(erro || dica) && (
        <p id={idMensagem} className={`mt-1 text-xs ${erro ? 'text-estado-erro' : 'text-gray-600 dark:text-gray-400'}`}>
          {erro || dica}
        </p>
      )}
    </div>
  )
}
