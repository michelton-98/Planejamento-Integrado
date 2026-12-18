// Núcleo de regras de negócio do Avanço Integrado — PURO (sem I/O, sem
// Supabase): casamento de item, cálculo de massa por etapa, regra dos 80%
// e detecção de alertas. Mantido separado de avintData.js (camada de
// acesso a dados) de propósito: são as regras que o prompt original pediu
// "numa função única e documentada, fácil de trocar no futuro" — ficam
// fáceis de testar isoladamente (ver scripts de teste em tmp-referencia/,
// fora do Git) e fáceis de achar quando a regra precisar mudar.
import { chaveSemPrefixoDiametro, escopoEmpresa, normalizarChave, percentualConsiderado } from './avintConfig'

// --- Índice da base de massas (casamento por chave) ---------------------

/**
 * Monta os índices de busca da base de massas UMA vez (reaproveitado pra
 * todas as linhas de um envio) — chave principal (normalizarChave) +
 * fallback pra tubulação sem o prefixo de diâmetro (ver item 2 do prompt
 * original: "16 P-05143-..." casa com "P-05143-..." se a chave completa
 * não bater).
 */
export function construirIndiceBase(itensBase) {
  const porChave = new Map()
  const porChaveSemPrefixo = new Map()
  for (const item of itensBase) {
    const chave = normalizarChave(item.nome, item.tipo)
    if (!porChave.has(chave)) porChave.set(chave, item)
    if (item.tipo === 'tubulacao') {
      const chaveSemPrefixo = chaveSemPrefixoDiametro(item.nome)
      if (!porChaveSemPrefixo.has(chaveSemPrefixo)) porChaveSemPrefixo.set(chaveSemPrefixo, item)
    }
  }
  return { porChave, porChaveSemPrefixo }
}

/** Acha o item da base correspondente a uma linha extraída do envio (XML/baseline) — null se não casar. */
export function casarItem(indiceBase, nomeOuTag, tipo) {
  const chave = normalizarChave(nomeOuTag, tipo)
  const direto = indiceBase.porChave.get(chave)
  if (direto) return direto
  if (tipo === 'tubulacao') {
    const semPrefixo = indiceBase.porChaveSemPrefixo.get(chaveSemPrefixoDiametro(nomeOuTag))
    if (semPrefixo) return semPrefixo
  }
  return null
}

// --- Processamento de um envio (XML semanal ou baseline QUALISOLDA) ----

/**
 * Processa a lista "crua" de linhas extraídas (ver avintMspdiParse.js) de
 * UM envio contra a base de massas ativa da fase, aplicando a regra dos
 * 80% (equipamentos) e marcando itens fora do escopo esperado da empresa
 * (ver AVINT_ESCOPO_EMPRESAS). Não grava nada — devolve as linhas prontas
 * pra prévia (aba Input) e, depois de confirmado, pra INSERT em
 * avint_envio_itens.
 */
export function processarLinhasEnvio(linhasBrutas, { indiceBase, pesoFabricacao, pesoMontagem, fase, empresa }) {
  const escopo = empresa ? escopoEmpresa(fase, empresa) : null
  const pesoEtapa = { fabricacao: pesoFabricacao, montagem: pesoMontagem }

  const linhas = []
  let casados = 0

  for (const bruto of linhasBrutas) {
    const item = casarItem(indiceBase, bruto.nomeOriginal, bruto.tipo)
    const percentualReportado = Math.max(0, Number(bruto.percentualReportado) || 0)
    const considerado = percentualConsiderado(bruto.tipo, percentualReportado)

    let foraDeEscopo = false
    if (escopo) {
      if (bruto.tipo === 'equipamento') foraDeEscopo = !escopo.equipamentos
      else if (bruto.material) foraDeEscopo = !escopo.materiais.includes(bruto.material)
    }

    // Equipamento é 100% Montagem (ver item 1.3) — conta a massa CHEIA do
    // item na etapa montagem, não a fração pesoEtapa.montagem (essa fração
    // só vale pra tubulação/suporte). Mesmo critério de massaDaEtapa em
    // avintIndicadores.js — se um dos dois mudar, o outro precisa mudar
    // junto.
    const massaEtapaKg = !item
      ? null
      : bruto.tipo === 'equipamento'
        ? bruto.etapa === 'montagem'
          ? item.massa_kg
          : 0
        : item.massa_kg * (pesoEtapa[bruto.etapa] ?? 0)
    const massaRealizadaKg = massaEtapaKg !== null ? massaEtapaKg * (considerado / 100) : null

    linhas.push({
      itemId: item?.id ?? null,
      itemChaveBruta: normalizarChave(bruto.nomeOriginal, bruto.tipo),
      itemNomeBruto: bruto.nomeOriginal,
      tipo: bruto.tipo,
      material: bruto.material,
      etapa: bruto.etapa,
      percentualReportado,
      percentualConsiderado: considerado,
      percentualPrevisto: bruto.percentualPrevisto ?? null,
      massaEtapaKg,
      massaRealizadaKg,
      casado: Boolean(item),
      foraDeEscopo,
    })
    if (item) casados++
  }

  const totalLinhas = linhas.length
  const aderenciaPercentual = totalLinhas > 0 ? (casados / totalLinhas) * 100 : 0

  return {
    linhas,
    totais: {
      itensLidos: totalLinhas,
      itensCasados: casados,
      itensNaoCasados: totalLinhas - casados,
      aderenciaPercentual,
      massaRealizadaKg: linhas.reduce((soma, l) => soma + (l.massaRealizadaKg ?? 0), 0),
    },
  }
}

// Acima de ~30% de itens não casados, o upload provavelmente é da fase ou
// do arquivo errado (ver item 1.7c do prompt original) — bloqueia com erro
// em vez de gravar um envio majoritariamente "furado".
export const LIMITE_NAO_CASADOS_BLOQUEIA = 0.3

export function deveBloquearPorNaoCasados(totais) {
  if (totais.itensLidos === 0) return true
  return totais.itensNaoCasados / totais.itensLidos > LIMITE_NAO_CASADOS_BLOQUEIA
}

// --- Baseline QUALISOLDA: combinação com o avanço das empresas atuais --

// Ver combinarComBaseline (avintConfig.js) pra regra em si — aqui só o
// wrapper que decide, por item/etapa, o valor "físico" final a contar nos
// indicadores: MAIOR entre o que a QUALISOLDA tinha deixado (baseline) e o
// que a empresa atual já reportou (ver item 1.6).
export { combinarComBaseline } from './avintConfig'

/** Quanto da massa realizada combinada veio do baseline vs. foi executado pelas empresas atuais — pro indicador "Avanço por empresa" (item 1.6, 2º parágrafo). */
export function separarOrigemMassaRealizada(massaEtapaKg, percentualBaseline, percentualAtual) {
  const baseline = Number(percentualBaseline) || 0
  const atual = Number(percentualAtual) || 0
  const combinado = Math.max(baseline, atual)
  const massaRealizadaTotal = massaEtapaKg * (combinado / 100)
  const massaHerdadaQualisolda = massaEtapaKg * (baseline / 100)
  // Se o atual já superou o baseline, o que veio "das empresas atuais" é
  // só a diferença acima do que a QUALISOLDA já tinha deixado — nunca o
  // percentual atual inteiro (evitaria contar a mesma massa duas vezes).
  const massaExecutadaAtual = Math.max(0, massaRealizadaTotal - massaHerdadaQualisolda)
  return { massaRealizadaTotal, massaHerdadaQualisolda, massaExecutadaAtual }
}

// --- Alertas --------------------------------------------------------------

const TOLERANCIA_REGRESSAO = 0.01 // pontos percentuais — evita falso positivo por arredondamento de ponto flutuante

/** Regressão: % considerado menor que o envio anterior da mesma empresa (ou menor que o baseline QUALISOLDA) — ver item 1.7d. */
export function ehRegressao(percentualNovo, percentualAnterior) {
  if (percentualAnterior === null || percentualAnterior === undefined) return false
  return Number(percentualNovo) < Number(percentualAnterior) - TOLERANCIA_REGRESSAO
}

/**
 * MULTI-EMPRESA (item 1.7a): dado um mapa {empresa: percentualConsiderado}
 * com o último envio de CADA empresa pro mesmo item/etapa/data, devolve as
 * empresas em conflito (mais de uma reportando avanço > 0) — ou `null` se
 * não há conflito. Pra não contar a massa em dobro até a tratativa, quem
 * chama deve usar o MAIOR valor entre as empresas conflitantes (mesmo
 * critério do baseline QUALISOLDA).
 */
export function detectarMultiEmpresa(percentuaisPorEmpresa) {
  const comAvanco = Object.entries(percentuaisPorEmpresa).filter(([, pct]) => Number(pct) > 0)
  if (comAvanco.length <= 1) return null
  return Object.fromEntries(comAvanco)
}
