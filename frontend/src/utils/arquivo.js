/** Dispara o download de um `Blob` com nome de arquivo definido. */
export function baixarBlob(blob, nome) {
  const url = URL.createObjectURL(blob)
  const ancora = document.createElement('a')
  ancora.href = url
  ancora.download = nome
  ancora.click()
  URL.revokeObjectURL(url)
}

/** Abre um PDF (`Blob`) em nova aba ou baixa o arquivo se o navegador bloquear o pop-up. */
export function abrirPdfBlob(blob, nome = 'documento.pdf') {
  const url = URL.createObjectURL(blob)
  const janela = window.open(url, '_blank', 'noopener,noreferrer')
  if (janela == null) {
    const ancora = document.createElement('a')
    ancora.href = url
    ancora.download = nome
    ancora.click()
  }
}
