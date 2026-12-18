import * as XLSX from 'xlsx'
import { faixaPorDiametro } from './avintConfig'

// Extrai a "Base de massas" da Fase II a partir dos 2 memoriais de cálculo
// (.xlsx) da SB END — "...CARBONO..." (tubulação + suportes de aço
// carbono) e "...INOX_E_EQUIPAMENTOS..." (tubulação + suportes de inox +
// equipamentos). Roda num Web Worker (ver
// src/workers/avintXlsxParser.worker.js), mesma lib "xlsx" (SheetJS) já
// usada em qualisoldaXlsxParse.js — funciona igual dentro/fora de Worker.
//
// TOLERÂNCIA DE LAYOUT (item 1.5/5 do prompt original): nada aqui é lido
// por número de linha/coluna fixo — todo cabeçalho é localizado por TEXTO
// (normalizado: maiúsculas, sem acento, trim) em QUALQUER posição da
// planilha, pra sobreviver a uma linha de observação a mais/a menos entre
// revisões do memorial.

const REGEX_ACENTOS_NFD = /[̀-ͯ]/g

function normalizar(texto) {
  return (texto ?? '')
    .toString()
    .normalize('NFD')
    .replace(REGEX_ACENTOS_NFD, '')
    .toUpperCase()
    .trim()
    .replace(/\s+/g, ' ')
}

function paraNumero(valor) {
  if (typeof valor === 'number' && Number.isFinite(valor)) return valor
  if (valor === null || valor === undefined || valor === '') return null
  const texto = String(valor).trim()
  // Aceita tanto "1234.56" (já numérico/en-US) quanto "1.234,56" (pt-BR) —
  // os arquivos de referência vêm em en-US (xlsx nativo), mas memoriais
  // futuros podem ser salvos localizados.
  const normalizado = /,\d{1,2}$/.test(texto) ? texto.replace(/\./g, '').replace(',', '.') : texto.replace(/,/g, '')
  const numero = Number(normalizado)
  return Number.isFinite(numero) ? numero : null
}

function sheetParaLinhas(workbook, nomeAba) {
  const nomeReal = workbook.SheetNames.find((n) => normalizar(n) === normalizar(nomeAba)) ?? nomeAba
  const sheet = workbook.Sheets[nomeReal]
  if (!sheet) throw new Error(`A planilha "${nomeAba}" não foi encontrada neste arquivo. Confirme se é o memorial de cálculo certo.`)
  return XLSX.utils.sheet_to_json(sheet, { header: 1, defval: null, blankrows: true })
}

/** Acha a 1ª célula (linha, coluna) cujo texto normalizado bate com `alvo` dentro das primeiras `limiteLinhas` linhas — usado pra localizar cabeçalhos sem depender de posição fixa. */
function acharCelula(linhas, alvo, { exata = true, limiteLinhas = linhas?.length ?? 0, apartirLinha = 0 } = {}) {
  for (let l = apartirLinha; l < Math.min(limiteLinhas, linhas.length); l++) {
    const linha = linhas[l] ?? []
    for (let c = 0; c < linha.length; c++) {
      const valor = normalizar(linha[c])
      if (exata ? valor === alvo : valor.includes(alvo)) return { linha: l, coluna: c }
    }
  }
  return null
}

function celula(linhas, l, c) {
  return linhas[l]?.[c]
}

// --- ISOMÉTRICOS (tubulação) --------------------------------------------

/**
 * Lê a aba "ISOMÉTRICOS": localiza a linha de cabeçalho pelo texto "LINE
 * NUMBER" e as colunas de REDE/∅/PESO LM pelo próprio texto do cabeçalho
 * (nunca por letra de coluna fixa — carbono e inox têm layouts levemente
 * diferentes, ver exploração dos arquivos de referência). Para na linha
 * "TOTAL" (mesmo padrão de "PESO LISTA MATERIAL" em qualisoldaXlsxParse.js).
 */
function lerIsometricos(linhas, materialEsperado) {
  const cabecalho = acharCelula(linhas, 'LINE NUMBER', { limiteLinhas: 15 })
  if (!cabecalho) throw new Error('Não foi encontrado o cabeçalho "LINE NUMBER" na aba "ISOMÉTRICOS".')
  const linhaCab = cabecalho.linha
  const colLine = cabecalho.coluna

  const buscarColuna = (alvo, exata = true) => {
    const linha = linhas[linhaCab] ?? []
    for (let c = 0; c < linha.length; c++) {
      const valor = normalizar(linha[c])
      if (exata ? valor === alvo : valor.includes(alvo)) return c
    }
    return null
  }

  const colRede = buscarColuna('REDE')
  const colDiametro = buscarColuna('∅', false) ?? buscarColuna('DIAM', false)
  const colPesoLm = buscarColuna('PESO LM', false)
  if (colDiametro === null || colPesoLm === null) {
    throw new Error('Estrutura inesperada na aba "ISOMÉTRICOS": não encontrei as colunas de ∅ e/ou PESO LM pelo cabeçalho.')
  }

  const itens = []
  for (let l = linhaCab + 1; l < linhas.length; l++) {
    const lineNumber = celula(linhas, l, colLine)
    if (normalizar(lineNumber) === 'TOTAL') break
    if (lineNumber === null || lineNumber === undefined || lineNumber === '') continue

    const pesoLm = paraNumero(celula(linhas, l, colPesoLm))
    if (pesoLm === null) continue // linha de separador de rede (só texto, sem peso) — ver "ALÍVIO (PSV)" etc. no fim do arquivo

    itens.push({
      nome: String(lineNumber),
      grupoSistema: colRede !== null ? celula(linhas, l, colRede) : null,
      diametro: paraNumero(celula(linhas, l, colDiametro)),
      pesoLm,
      material: materialEsperado,
    })
  }

  if (itens.length === 0) {
    throw new Error('Nenhum isométrico encontrado na aba "ISOMÉTRICOS" (confira se o arquivo é o memorial de cálculo correto).')
  }
  return itens
}

// --- PONDERAÇÃO (massa contrato + peso de etapa) ------------------------

function lerPonderacao(linhas) {
  const cabecalho = acharCelula(linhas, 'MASSA CONTRATO (KG)', { exata: false, limiteLinhas: 20 })
  if (!cabecalho) throw new Error('Não foi encontrado o cabeçalho "Massa contrato (kg)" na aba "PONDERAÇÃO".')
  const linhaCab = cabecalho.linha
  const colItem = 0
  const colMassaContrato = cabecalho.coluna

  const buscarColunaNaLinha = (alvo) => {
    const linha = linhas[linhaCab] ?? []
    for (let c = 0; c < linha.length; c++) {
      if (normalizar(linha[c]) === alvo) return c
    }
    return null
  }
  const colFabricacao = buscarColunaNaLinha('FABRICACAO')
  const colMontagem = buscarColunaNaLinha('MONTAGEM')

  function acharItem(textoAlvo, { exata = false } = {}) {
    for (let l = linhaCab + 1; l < linhas.length; l++) {
      const rotulo = normalizar(celula(linhas, l, colItem))
      if (!rotulo) continue
      if (rotulo === 'TOTAL') break
      if (exata ? rotulo === textoAlvo : rotulo.includes(textoAlvo)) {
        return {
          massaContrato: paraNumero(celula(linhas, l, colMassaContrato)),
          pesoFabricacao: colFabricacao !== null ? paraNumero(celula(linhas, l, colFabricacao)) : null,
          pesoMontagem: colMontagem !== null ? paraNumero(celula(linhas, l, colMontagem)) : null,
        }
      }
    }
    return null
  }

  const isometricosCarbono = acharItem('ISOMETRICOS EM ACO CARBONO')
  const isometricosInox = acharItem('ISOMETRICOS EM ACO INOX')
  const suportesCarbono = acharItem('SUPORTES') // pode casar com "(40% do setor)" ou "(60% do setor)" — distinguido por arquivo (1 por arquivo)
  const equipamentos = acharItem('EQUIPAMENTOS', { exata: true })

  return { isometricosCarbono, isometricosInox, suportesCarbono, equipamentos }
}

// --- EQUIPAMENTOS ---------------------------------------------------------

function lerEquipamentos(linhas) {
  const cabecalho = acharCelula(linhas, 'TAG', { limiteLinhas: 15 })
  if (!cabecalho) throw new Error('Não foi encontrado o cabeçalho "TAG" na aba "EQUIPAMENTOS".')
  const linhaCab = cabecalho.linha
  const colTag = cabecalho.coluna

  const buscarColuna = (alvo, exata = true) => {
    const linha = linhas[linhaCab] ?? []
    for (let c = 0; c < linha.length; c++) {
      const valor = normalizar(linha[c])
      if (exata ? valor === alvo : valor.includes(alvo)) return c
    }
    return null
  }
  const colDescricao = buscarColuna('DESCRICAO', false)
  const colCategoria = buscarColuna('CATEGORIA', false)
  const colMassa = buscarColuna('MASSA (KG)', false) ?? buscarColuna('MASSA', false)
  if (colCategoria === null || colMassa === null) {
    throw new Error('Estrutura inesperada na aba "EQUIPAMENTOS": não encontrei as colunas de CATEGORIA e/ou MASSA pelo cabeçalho.')
  }

  const itens = []
  for (let l = linhaCab + 1; l < linhas.length; l++) {
    const tag = celula(linhas, l, colTag)
    if (normalizar(tag) === 'TOTAL') break
    if (tag === null || tag === undefined || tag === '') continue

    const massa = paraNumero(celula(linhas, l, colMassa))
    if (massa === null) continue

    const categoriaBruta = normalizar(celula(linhas, l, colCategoria))
    itens.push({
      tag: String(tag),
      descricao: colDescricao !== null ? celula(linhas, l, colDescricao) : null,
      categoria: categoriaBruta === 'TORRE' ? 'torre' : 'equipamento',
      massa,
    })
  }

  if (itens.length === 0) throw new Error('Nenhum equipamento encontrado na aba "EQUIPAMENTOS".')
  return itens
}

// --- Montagem do item final (massa considerada = PESO LM × fator) ------

function itensTubulacaoComMassa(isometricos, massaContrato) {
  const somaPesoLm = isometricos.reduce((soma, item) => soma + item.pesoLm, 0)
  if (!massaContrato || somaPesoLm <= 0) {
    throw new Error('Não foi possível calcular o fator de ponderação (massa contrato ÷ soma do PESO LM) — confira a aba "PONDERAÇÃO".')
  }
  const fator = massaContrato / somaPesoLm
  return isometricos.map((item) => ({
    tipo: 'tubulacao',
    material: item.material,
    nome: item.nome,
    diametro: item.diametro,
    faixa: faixaPorDiametro(item.diametro),
    grupoSistema: item.grupoSistema,
    massaKg: item.pesoLm * fator,
  }))
}

/** Parse de UM dos 2 arquivos (workbook já lido pela lib xlsx) — `material` decide se é o memorial de Carbono ou de Inox/Equipamentos. */
export function parseMcSbend(workbook, material) {
  const linhasIso = sheetParaLinhas(workbook, 'ISOMÉTRICOS')
  const isometricosBrutos = lerIsometricos(linhasIso, material)

  const linhasPonderacao = sheetParaLinhas(workbook, 'PONDERAÇÃO')
  const ponderacao = lerPonderacao(linhasPonderacao)

  const ponderacaoIso = material === 'carbono' ? ponderacao.isometricosCarbono : ponderacao.isometricosInox
  if (!ponderacaoIso?.massaContrato) {
    throw new Error(`Não encontrei "Isométricos em aço ${material}" (com massa contrato) na aba "PONDERAÇÃO".`)
  }
  const itensTubulacao = itensTubulacaoComMassa(isometricosBrutos, ponderacaoIso.massaContrato)

  if (!ponderacao.suportesCarbono?.massaContrato) {
    throw new Error('Não encontrei a linha de "Suportes" (com massa contrato) na aba "PONDERAÇÃO".')
  }
  const itemSuporte = {
    tipo: 'suporte',
    material,
    nome: `Suportes (${material === 'carbono' ? 'Carbono' : 'Inox'})`,
    diametro: null,
    faixa: 'ate18', // suportes contam dentro de "tubulação até 18" — ver item 1.2
    grupoSistema: null,
    massaKg: ponderacao.suportesCarbono.massaContrato,
  }

  const pesoFabricacao = ponderacaoIso.pesoFabricacao ?? 0.6
  const pesoMontagem = ponderacaoIso.pesoMontagem ?? 0.4

  const resultado = { itens: [...itensTubulacao, itemSuporte], pesoFabricacao, pesoMontagem }

  if (material === 'inox') {
    const linhasEquip = sheetParaLinhas(workbook, 'EQUIPAMENTOS')
    const equipamentosBrutos = lerEquipamentos(linhasEquip)
    resultado.equipamentos = equipamentosBrutos.map((e) => ({
      tipo: 'equipamento',
      material: null,
      nome: e.tag,
      diametro: null,
      faixa: null,
      categoriaEquipamento: e.categoria,
      grupoSistema: e.descricao,
      massaKg: e.massa,
    }))
  }

  return resultado
}

/**
 * Ponto de entrada usado pelo worker: lê os 2 arquivos (File/Blob) da
 * Fase II e devolve a base de massas já combinada — itens de tubulação/
 * suporte de ambos os materiais + equipamentos (só existem no arquivo de
 * Inox/Equipamentos).
 */
export async function parseBaseMassasFaseII(arquivoCarbono, arquivoInoxEquip) {
  const [bufferCarbono, bufferInox] = await Promise.all([arquivoCarbono.arrayBuffer(), arquivoInoxEquip.arrayBuffer()])

  let workbookCarbono
  let workbookInox
  try {
    workbookCarbono = XLSX.read(bufferCarbono, { type: 'array' })
  } catch {
    throw new Error('Não foi possível abrir o arquivo de Carbono (.xlsx). Verifique se não está corrompido.')
  }
  try {
    workbookInox = XLSX.read(bufferInox, { type: 'array' })
  } catch {
    throw new Error('Não foi possível abrir o arquivo de Inox/Equipamentos (.xlsx). Verifique se não está corrompido.')
  }

  const carbono = parseMcSbend(workbookCarbono, 'carbono')
  const inox = parseMcSbend(workbookInox, 'inox')

  return {
    itens: [...carbono.itens, ...inox.itens, ...(inox.equipamentos ?? [])],
    // Peso de etapa de tubulação/suporte: usa o da aba PONDERAÇÃO de cada
    // arquivo (em tese iguais nos 2 — 0.6/0.4 nos arquivos de referência);
    // guarda o de carbono como peso "da base" (ver avint_bases_massas).
    pesoFabricacao: carbono.pesoFabricacao,
    pesoMontagem: carbono.pesoMontagem,
  }
}
