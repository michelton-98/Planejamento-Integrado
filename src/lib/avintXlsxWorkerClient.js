// Sobe o Web Worker de parse de .xlsx do Avanço Integrado (ver
// src/workers/avintXlsxParser.worker.js) — mesmo padrão de
// qualisoldaXlsxWorkerClient.js. Usado tanto pra Base de massas (2
// arquivos) quanto pro Baseline QUALISOLDA por escopo (1 arquivo).
function rodarWorker(payload) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('../workers/avintXlsxParser.worker.js', import.meta.url), { type: 'module' })

    worker.onmessage = (event) => {
      worker.terminate()
      if (event.data.ok) resolve(event.data.resultado)
      else reject(new Error(event.data.erro))
    }
    worker.onerror = (event) => {
      worker.terminate()
      reject(new Error(event.message || 'Falha ao processar o(s) arquivo(s) .xlsx.'))
    }

    worker.postMessage(payload)
  })
}

export function processarBaseMassasXlsx(fase, arquivoA, arquivoB) {
  return rodarWorker({ fase, arquivoA, arquivoB })
}

/** `escopo`: 'carbono' | 'inox_equipamentos'. */
export function processarBaselineQualisoldaXlsx(escopo, arquivo) {
  return rodarWorker({ operacao: 'baseline', escopo, arquivoA: arquivo })
}
