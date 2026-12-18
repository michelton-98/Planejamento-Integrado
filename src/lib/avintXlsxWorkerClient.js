// Sobe o Web Worker de parse da Base de massas (.xlsx) do Avanço
// Integrado (ver src/workers/avintXlsxParser.worker.js) — mesmo padrão de
// qualisoldaXlsxWorkerClient.js.
export function processarBaseMassasXlsx(fase, arquivoA, arquivoB) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('../workers/avintXlsxParser.worker.js', import.meta.url), { type: 'module' })

    worker.onmessage = (event) => {
      worker.terminate()
      if (event.data.ok) resolve(event.data.resultado)
      else reject(new Error(event.data.erro))
    }
    worker.onerror = (event) => {
      worker.terminate()
      reject(new Error(event.message || 'Falha ao processar os arquivos .xlsx.'))
    }

    worker.postMessage({ fase, arquivoA, arquivoB })
  })
}
