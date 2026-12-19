import { useCallback, useId, useRef, useState } from 'react'

// Campo de upload reutilizável — clique abre o seletor do sistema E
// arrastar-e-soltar funciona (nenhum <input type="file"> cru do app fazia
// isso antes). Usado em toda a aba Input do Avanço Integrado e nos outros
// uploads simples da plataforma (Importar RDOs, Histograma). Mantém o
// MESMO contrato de um <input type="file"> comum pro componente pai
// (`arquivo`/`onArquivoChange(file|null)`), então trocar um input cru por
// este componente não muda a lógica de quem já processa o arquivo.
//
// `onParDeArquivos(files)` (opcional): quando o usuário solta 2+ arquivos
// de uma vez numa área que só aceita 1 (ex.: Base de massas pede Carbono +
// Inox em 2 campos separados), este componente NÃO tenta adivinhar sozinho
// — delega a lista toda pro pai decidir como distribuir (ver
// distribuirParDrop em AvintInput.jsx).

function formatarTamanho(bytes) {
  if (!Number.isFinite(bytes)) return ''
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

/** Extensões aceitas (lowercase, com ponto) a partir de uma string tipo accept=".xml,.xlsx". */
function extensoesAceitas(accept) {
  return (accept ?? '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter((s) => s.startsWith('.'))
}

function validarArquivo(file, accept) {
  const extensoes = extensoesAceitas(accept)
  if (extensoes.length === 0) return null
  const nomeMin = file.name.toLowerCase()
  if (extensoes.some((ext) => nomeMin.endsWith(ext))) return null
  const listaExtensoes = extensoes.join(', ')
  return `Tipo de arquivo não aceito aqui — esperado ${listaExtensoes}. Recebido: "${file.name}".`
}

export default function UploadArquivo({
  arquivo,
  onArquivoChange,
  accept,
  disabled = false,
  placeholder = 'Clique para escolher ou arraste o arquivo aqui',
  onParDeArquivos,
  className = '',
}) {
  const inputRef = useRef(null)
  const [arrastandoSobre, setArrastandoSobre] = useState(false)
  const [erro, setErro] = useState(null)
  const inputId = useId()

  const processarArquivos = useCallback(
    (fileList) => {
      const arquivos = Array.from(fileList ?? [])
      if (arquivos.length === 0) return
      if (arquivos.length > 1 && onParDeArquivos) {
        setErro(null)
        onParDeArquivos(arquivos)
        return
      }
      const primeiro = arquivos[0]
      const mensagemErro = validarArquivo(primeiro, accept)
      if (mensagemErro) {
        setErro(mensagemErro)
        return
      }
      setErro(null)
      onArquivoChange(primeiro)
    },
    [accept, onArquivoChange, onParDeArquivos],
  )

  function handleDrop(e) {
    e.preventDefault()
    e.stopPropagation()
    setArrastandoSobre(false)
    if (disabled) return
    processarArquivos(e.dataTransfer?.files)
  }

  function handleDragOver(e) {
    e.preventDefault()
    e.stopPropagation()
    if (disabled) return
    setArrastandoSobre(true)
  }

  function handleDragLeave(e) {
    e.preventDefault()
    e.stopPropagation()
    setArrastandoSobre(false)
  }

  function handleRemover(e) {
    e.stopPropagation()
    setErro(null)
    onArquivoChange(null)
    if (inputRef.current) inputRef.current.value = ''
  }

  function abrirSeletor() {
    if (!disabled) inputRef.current?.click()
  }

  return (
    <div className={className}>
      <label
        htmlFor={inputId}
        onClick={(e) => {
          // O <label htmlFor> já abre o seletor nativo sozinho — só
          // evitamos abrir 2x quando o clique veio do botão "Trocar"/
          // "Remover" (que já chama abrirSeletor()/handleRemover() direto).
          if (e.target.closest('button')) e.preventDefault()
        }}
        onDrop={handleDrop}
        onDragOver={handleDragOver}
        onDragEnter={handleDragOver}
        onDragLeave={handleDragLeave}
        className={`flex min-h-[84px] cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border-2 border-dashed px-3 py-3 text-center text-sm transition-colors ${
          disabled
            ? 'cursor-not-allowed border-gray-200 bg-gray-50 text-gray-400 dark:border-slate-700 dark:bg-slate-900/50 dark:text-slate-600'
            : arrastandoSobre
              ? 'border-accent bg-accent/10 text-accent dark:bg-accent/20'
              : 'border-gray-300 bg-gray-50 text-gray-600 hover:border-accent/60 hover:bg-accent/5 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-300'
        }`}
      >
        <input
          id={inputId}
          ref={inputRef}
          type="file"
          accept={accept}
          disabled={disabled}
          className="sr-only"
          onChange={(e) => {
            processarArquivos(e.target.files)
            e.target.value = '' // permite selecionar o MESMO arquivo de novo depois de remover
          }}
        />
        {arrastandoSobre ? (
          <span className="font-medium">Solte o arquivo aqui</span>
        ) : arquivo ? (
          <div className="flex w-full items-center justify-between gap-2 text-left">
            <div className="min-w-0">
              <p className="truncate font-medium text-navy dark:text-slate-100" title={arquivo.name}>
                {arquivo.name}
              </p>
              <p className="text-xs text-gray-400">{formatarTamanho(arquivo.size)}</p>
            </div>
            <div className="flex shrink-0 gap-2">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation()
                  abrirSeletor()
                }}
                className="rounded-md border border-gray-300 px-2 py-1 text-xs text-gray-600 hover:bg-gray-100 dark:border-slate-600 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                Trocar
              </button>
              <button
                type="button"
                onClick={handleRemover}
                className="rounded-md border border-gray-300 px-2 py-1 text-xs text-alert hover:bg-red-50 dark:border-slate-600 dark:hover:bg-slate-800"
              >
                Remover
              </button>
            </div>
          </div>
        ) : (
          <>
            <span>{placeholder}</span>
            {accept && <span className="text-xs text-gray-400">Aceita: {accept}</span>}
          </>
        )}
      </label>
      {erro && <p className="mt-1 text-xs text-alert">{erro}</p>}
    </div>
  )
}
