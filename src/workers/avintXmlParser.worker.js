// Roda o parse do cronograma semanal (.xml, MS Project) do Avanço
// Integrado fora da thread principal — mesmo motivo de
// fortysXmlParser.worker.js (arquivos reais podem passar de dezenas de MB).
import { parseAvintXml } from '../lib/avintMspdiParse'

self.onmessage = async (event) => {
  try {
    const { arquivo, opcoes } = event.data
    const resultado = await parseAvintXml(arquivo, opcoes)
    self.postMessage({ ok: true, resultado })
  } catch (err) {
    self.postMessage({ ok: false, erro: err?.message || 'Falha ao processar o arquivo .xml.' })
  }
}
