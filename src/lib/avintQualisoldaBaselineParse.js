import * as XLSX from 'xlsx'
import { parseQualisoldaCarbono, parseQualisoldaInox } from './qualisoldaXlsxParse'
import { PESOS_SUBETAPA_EQUIPAMENTO, combinarMontagemComPintura, percentualConsiderado } from './avintConfig'

// Extrai o Baseline QUALISOLDA (item 1.6 do prompt original) DIRETO dos
// memoriais de cálculo (.xlsx) — reaproveita os parsers já existentes
// (qualisoldaXlsxParse.js, usados pra Base de massas da Fase I) e só
// remonta a saída deles no formato "linha de baseline" (item/etapa/%
// reportado) que avintData.js grava em avint_envio_itens, igual ao que já
// fazíamos a partir das tabelas do módulo antigo (montarBaselineQualisolda).
//
// Os parsers de isométricos/suportes já devolvem % em escala 0–100 (ver
// paraPercentual em qualisoldaXlsxParse.js — multiplica a fração 0–1 do
// arquivo por 100), então aqui só FALTA combinar Montagem+Pintura numa
// única etapa "montagem" (ver combinarMontagemComPintura) — nenhuma
// conversão de escala nova é necessária.

function linhasDeIsometricosOuSuporte(itens) {
  const linhas = []
  for (const item of itens) {
    const tipo = item.tipoRegistro === 'suporte_resumo' ? 'suporte' : 'tubulacao'
    linhas.push({ nomeOriginal: item.isometrico, tipo, etapa: 'fabricacao', percentualReportado: item.percentualFabricacao ?? 0 })
    linhas.push({
      nomeOriginal: item.isometrico,
      tipo,
      etapa: 'montagem',
      percentualReportado: combinarMontagemComPintura(item.percentualMontagem, item.percentualPintura),
    })
  }
  return linhas
}

// O MC Equipamentos da QUALISOLDA (sheet "MC Equipamentos") já traz o
// avanço quebrado nos mesmos 4 critérios pesados do MC da SB END —
// IÇAMENTO/POSICIONAMENTO 24% + ALINHAMENTO/NIVELAMENTO 28% + FIXAÇÃO 28%
// + FECHAMENTO DE TUBULAÇÃO 20% (confirmado nos 2 memoriais de
// referência) — mas qualisoldaXlsxParse.js só extrai 3 colunas (percentual
// Icamento/Alinhamento/Fixacao, já como CONTRIBUIÇÃO PONDERADA 0–100, ex.:
// 24.0 = 100% de içamento) + percentualTotal (soma das 4 contribuições,
// INCLUINDO fechamento, que não tem coluna própria extraída — ver
// lerEquipamentos/qualisoldaXlsxParse.js). Por isso o % BRUTO (não
// ponderado) de cada critério é recuperado dividindo pelo próprio peso, e
// o de FECHAMENTO é obtido por diferença (percentualTotal - os outros 3) —
// ver item 2 do pedido "Ajuste no casamento dos CRs + Bandejas".
function linhasDeEquipamentos(equipamentos) {
  const linhas = []
  for (const e of equipamentos) {
    const icamentoWeighted = e.percentualIcamento ?? 0
    const alinhamentoWeighted = e.percentualAlinhamento ?? 0
    const fixacaoWeighted = e.percentualFixacao ?? 0
    const totalWeighted = e.percentualTotal ?? 0
    const fechamentoWeighted = Math.max(0, totalWeighted - icamentoWeighted - alinhamentoWeighted - fixacaoWeighted)

    const brutos = {
      icamento: icamentoWeighted / PESOS_SUBETAPA_EQUIPAMENTO.icamento,
      alinhamento: alinhamentoWeighted / PESOS_SUBETAPA_EQUIPAMENTO.alinhamento,
      fixacao: fixacaoWeighted / PESOS_SUBETAPA_EQUIPAMENTO.fixacao,
      fechamento: fechamentoWeighted / PESOS_SUBETAPA_EQUIPAMENTO.fechamento,
    }
    for (const [subEtapa, percentualReportado] of Object.entries(brutos)) {
      linhas.push({ nomeOriginal: e.tag, tipo: 'equipamento', etapa: subEtapa, percentualReportado: Math.min(100, Math.max(0, percentualReportado)) })
    }
  }
  return linhas
}

function lerWorkbook(buffer, descricao) {
  try {
    return XLSX.read(buffer, { type: 'array' })
  } catch {
    throw new Error(`Não foi possível abrir o arquivo de ${descricao} (.xlsx). Verifique se não está corrompido.`)
  }
}

// Regra dos 80% NÃO entra mais aqui pra equipamento (ver item 2 do pedido
// "Ajuste no casamento dos CRs + Bandejas"): precisa ser aplicada só UMA
// vez, sobre a SOMA ponderada das 4 sub-etapas — isso só é possível depois
// de combinar com o avanço atual das empresas, em calcularSnapshot
// (avintIndicadores.js). Aqui grava-se o % bruto de cada sub-etapa (só
// clampado); tubulação/suporte continuam com percentualConsiderado()
// normal (clamp simples, sem regra de 80%).
function percentualConsideradoBaseline(tipo, percentualReportado) {
  if (tipo === 'equipamento') return Math.min(100, Math.max(0, Number(percentualReportado) || 0))
  return percentualConsiderado(tipo, percentualReportado)
}

/** Baseline do escopo "Interligação de Carbono" — só tubulação + suportes (sem equipamentos, ver AVINT_ESCOPO_EMPRESAS). */
export async function parseBaselineCarbono(arquivo) {
  const buffer = await arquivo.arrayBuffer()
  const workbook = lerWorkbook(buffer, 'Interligação de Carbono')
  const resultado = parseQualisoldaCarbono(workbook)
  const linhas = linhasDeIsometricosOuSuporte(resultado.itensTubulacao)
  return linhas.map((l) => ({ ...l, percentualConsiderado: percentualConsideradoBaseline(l.tipo, l.percentualReportado) }))
}

/** Baseline do escopo "Interligação de Inox e Equipamentos" — tubulação + suportes + equipamentos. */
export async function parseBaselineInoxEquipamentos(arquivo) {
  const buffer = await arquivo.arrayBuffer()
  const workbook = lerWorkbook(buffer, 'Interligação de Inox e Equipamentos')
  const resultado = parseQualisoldaInox(workbook)
  const linhas = [...linhasDeIsometricosOuSuporte(resultado.itensTubulacao), ...linhasDeEquipamentos(resultado.equipamentos ?? [])]
  return linhas.map((l) => ({ ...l, percentualConsiderado: percentualConsideradoBaseline(l.tipo, l.percentualReportado) }))
}

/** Ponto de entrada único usado pela aba Input — `escopo`: 'carbono' | 'inox_equipamentos'. */
export async function parseBaselineQualisoldaXlsx(escopo, arquivo) {
  if (escopo === 'carbono') return parseBaselineCarbono(arquivo)
  if (escopo === 'inox_equipamentos') return parseBaselineInoxEquipamentos(arquivo)
  throw new Error(`Escopo desconhecido: "${escopo}".`)
}
