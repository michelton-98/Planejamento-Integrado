import * as XLSX from 'xlsx'
import { parseQualisoldaCarbono, parseQualisoldaInox } from './qualisoldaXlsxParse'
import { faixaPorDiametro } from './avintConfig'

// Base de massas da Fase I: a QUALISOLDA detinha o escopo INTEIRO da Fase
// I antes de perder os contratos (RGE/GSE/SB END assumiram de onde ela
// parou — ver item 1.6 do prompt original), então os memoriais dela (os
// mesmos 2 arquivos .xlsx já usados pelo módulo antigo — ver
// qualisoldaXlsxParse.js) são a fonte da massa física de referência da
// Fase I inteira. Reaproveita os parsers JÁ EXISTENTES (mesmo formato de
// arquivo, mesma lib "xlsx") e só remonta a saída no formato comum de
// "item de base de massas" usado pelo resto do Avanço Integrado (ver
// avintMcSbendParse.js, que gera o mesmo formato pra Fase II).
//
// Peso de etapa Fabricação/Montagem: a QUALISOLDA usa 30%/70% (Montagem
//65% + Pintura 5%, ver PESO_FABRICACAO/PESO_MONTAGEM/PESO_PINTURA em
// qualisoldaXlsxParse.js) — DIFERENTE dos 60%/40% da SB END (Fase II).
// Cada base de massas guarda o peso do SEU memorial de origem (ver
// avint_bases_massas.peso_fabricacao/peso_montagem) — não é um valor único
// pro app inteiro (ver "Decisões tomadas" no resumo final).
export const PESO_FABRICACAO_QUALISOLDA = 0.3
export const PESO_MONTAGEM_QUALISOLDA = 0.7

function itemIsometricoParaBase(item) {
  return {
    tipo: 'tubulacao',
    material: item.material,
    nome: item.isometrico,
    diametro: item.diametro,
    faixa: faixaPorDiametro(item.diametro),
    grupoSistema: item.area,
    massaKg: item.pesoTotal,
  }
}

function itemSuporteParaBase(item) {
  return {
    tipo: 'suporte',
    material: item.material,
    nome: item.isometrico, // já vem como "Suportes (Carbono)"/"Suportes (Inox)" — ver SUPORTES_LABEL
    diametro: null,
    faixa: 'ate18',
    grupoSistema: null,
    massaKg: item.pesoTotal,
  }
}

function itemEquipamentoParaBase(item) {
  return {
    tipo: 'equipamento',
    material: null,
    nome: item.tag,
    diametro: null,
    faixa: null,
    categoriaEquipamento: item.classificacao === 'TORRE' ? 'torre' : 'equipamento',
    grupoSistema: item.tipoEquipamento,
    massaKg: item.pesoTotal,
  }
}

/**
 * Ponto de entrada usado pelo worker: lê os 2 memoriais da QUALISOLDA
 * (Carbono + Inox/Equipamentos) e devolve a base de massas da Fase I no
 * mesmo formato de parseBaseMassasFaseII (avintMcSbendParse.js).
 */
export async function parseBaseMassasFaseI(arquivoCarbono, arquivoInoxEquip) {
  const [bufferCarbono, bufferInox] = await Promise.all([arquivoCarbono.arrayBuffer(), arquivoInoxEquip.arrayBuffer()])

  let workbookCarbono
  let workbookInox
  try {
    workbookCarbono = XLSX.read(bufferCarbono, { type: 'array' })
  } catch {
    throw new Error('Não foi possível abrir o arquivo de Interligação de Carbono (.xlsx). Verifique se não está corrompido.')
  }
  try {
    workbookInox = XLSX.read(bufferInox, { type: 'array' })
  } catch {
    throw new Error('Não foi possível abrir o arquivo de Interligação de Inox e Equipamentos (.xlsx). Verifique se não está corrompido.')
  }

  const carbono = parseQualisoldaCarbono(workbookCarbono)
  const inox = parseQualisoldaInox(workbookInox)

  const itens = []
  for (const item of carbono.itensTubulacao) {
    itens.push(item.tipoRegistro === 'isometrico' ? itemIsometricoParaBase(item) : itemSuporteParaBase(item))
  }
  for (const item of inox.itensTubulacao) {
    itens.push(item.tipoRegistro === 'isometrico' ? itemIsometricoParaBase(item) : itemSuporteParaBase(item))
  }
  for (const item of inox.equipamentos ?? []) {
    itens.push(itemEquipamentoParaBase(item))
  }

  return { itens, pesoFabricacao: PESO_FABRICACAO_QUALISOLDA, pesoMontagem: PESO_MONTAGEM_QUALISOLDA }
}
