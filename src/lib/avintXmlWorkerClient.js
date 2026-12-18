// Sobe o Web Worker de parse do XML semanal do Avanço Integrado (ver
// src/workers/avintXmlParser.worker.js) — mesmo padrão de
// fortysXmlWorkerClient.js.
export function processarXmlAvint(arquivo, opcoes) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('../workers/avintXmlParser.worker.js', import.meta.url), { type: 'module' })

    worker.onmessage = (event) => {
      worker.terminate()
      if (event.data.ok) resolve(event.data.resultado)
      else reject(new Error(event.data.erro))
    }
    worker.onerror = (event) => {
      worker.terminate()
      reject(new Error(event.message || 'Falha ao processar o arquivo .xml.'))
    }

    worker.postMessage({ arquivo, opcoes })
  })
}
