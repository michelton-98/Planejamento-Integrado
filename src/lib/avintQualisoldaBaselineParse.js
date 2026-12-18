import * as XLSX from 'xlsx'
import { parseQualisoldaCarbono, parseQualisoldaInox } from './qualisoldaXlsxParse'
import { combinarMontagemComPintura, percentualConsiderado } from './avintConfig'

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

function linhasDeEquipamentos(equipamentos) {
  return equipamentos.map((e) => ({ nomeOriginal: e.tag, tipo: 'equipamento', etapa: 'montagem', percentualReportado: e.percentualTotal ?? 0 }))
}

function lerWorkbook(buffer, descricao) {
  try {
    return XLSX.read(buffer, { type: 'array' })
  } catch {
    throw new Error(`Não foi possível abrir o arquivo de ${descricao} (.xlsx). Verifique se não está corrompido.`)
  }
}

/** Baseline do escopo "Interligação de Carbono" — só tubulação + suportes (sem equipamentos, ver AVINT_ESCOPO_EMPRESAS). */
export async function parseBaselineCarbono(arquivo) {
  const buffer = await arquivo.arrayBuffer()
  const workbook = lerWorkbook(buffer, 'Interligação de Carbono')
  const resultado = parseQualisoldaCarbono(workbook)
  const linhas = linhasDeIsometricosOuSuporte(resultado.itensTubulacao)
  return linhas.map((l) => ({ ...l, percentualConsiderado: percentualConsiderado(l.tipo, l.percentualReportado) }))
}

/** Baseline do escopo "Interligação de Inox e Equipamentos" — tubulação + suportes + equipamentos. */
export async function parseBaselineInoxEquipamentos(arquivo) {
  const buffer = await arquivo.arrayBuffer()
  const workbook = lerWorkbook(buffer, 'Interligação de Inox e Equipamentos')
  const resultado = parseQualisoldaInox(workbook)
  const linhas = [...linhasDeIsometricosOuSuporte(resultado.itensTubulacao), ...linhasDeEquipamentos(resultado.equipamentos ?? [])]
  return linhas.map((l) => ({ ...l, percentualConsiderado: percentualConsiderado(l.tipo, l.percentualReportado) }))
}

/** Ponto de entrada único usado pela aba Input — `escopo`: 'carbono' | 'inox_equipamentos'. */
export async function parseBaselineQualisoldaXlsx(escopo, arquivo) {
  if (escopo === 'carbono') return parseBaselineCarbono(arquivo)
  if (escopo === 'inox_equipamentos') return parseBaselineInoxEquipamentos(arquivo)
  throw new Error(`Escopo desconhecido: "${escopo}".`)
}
