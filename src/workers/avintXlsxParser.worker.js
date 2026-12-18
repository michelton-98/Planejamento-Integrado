// Roda o parse da "Base de massas da fase" (memoriais de cálculo .xlsx)
// fora da thread principal — mesmo padrão de qualisoldaXlsxParser.worker.js.
// Um worker só pros 2 casos (Fase I/QUALISOLDA e Fase II/SB END) porque são
// usados do mesmo jeito pela interface (2 arquivos -> 1 base de massas) e
// raramente os dois ao mesmo tempo.
import { parseBaseMassasFaseII } from '../lib/avintMcSbendParse'
import { parseBaseMassasFaseI } from '../lib/avintMcQualisoldaParse'
import { parseBaselineQualisoldaXlsx } from '../lib/avintQualisoldaBaselineParse'

self.onmessage = async (event) => {
  try {
    const { operacao, fase, escopo, arquivoA, arquivoB } = event.data
    const resultado =
      operacao === 'baseline'
        ? await parseBaselineQualisoldaXlsx(escopo, arquivoA)
        : fase === 'destilaria_fase_2'
          ? await parseBaseMassasFaseII(arquivoA, arquivoB)
          : await parseBaseMassasFaseI(arquivoA, arquivoB)
    self.postMessage({ ok: true, resultado })
  } catch (err) {
    self.postMessage({ ok: false, erro: err?.message || 'Falha ao processar os arquivos .xlsx.' })
  }
}
