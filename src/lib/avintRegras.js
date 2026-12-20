// Núcleo de regras de negócio do Avanço Integrado — PURO (sem I/O, sem
// Supabase): casamento de item, cálculo de massa por etapa, regra dos 80%
// e detecção de alertas. Mantido separado de avintData.js (camada de
// acesso a dados) de propósito: são as regras que o prompt original pediu
// "numa função única e documentada, fácil de trocar no futuro" — ficam
// fáceis de testar isoladamente (ver scripts de teste em tmp-referencia/,
// fora do Git) e fáceis de achar quando a regra precisar mudar.
import {
  categoriaEquipamentoEfetiva,
  chaveSemPrefixoDiametro,
  empresaCobreEquipamento,
  escopoEmpresa,
  normalizarChave,
  normalizarChaveFlexivel,
  percentualConsiderado,
} from './avintConfig'

// --- Índice da base de massas (casamento por chave) ---------------------

/**
 * Monta os índices de busca da base de massas UMA vez (reaproveitado pra
 * todas as linhas de um envio) — chave principal (normalizarChave) +
 * fallback pra tubulação sem o prefixo de diâmetro (ver item 2 do prompt
 * original: "16 P-05143-..." casa com "P-05143-..." se a chave completa
 * não bater). `porChave` guarda uma LISTA por chave (não um item só) —
 * achado verificando o memorial de Inox/Equipamentos: a mesma TAG pode
 * nomear 2 itens FISICAMENTE diferentes (ex. "E-708" = Evaporador 110,5t
 * classificado torre + Plataforma 5,3t classificada equipamento, ambos
 * repetidos na mesma ordem no arquivo E na base) — ver casarItem.
 */
export function construirIndiceBase(itensBase) {
  const porChave = new Map()
  const porChaveSemPrefixo = new Map()
  const porChaveFlexivel = new Map()
  for (const item of itensBase) {
    const chave = normalizarChave(item.nome, item.tipo)
    if (!porChave.has(chave)) porChave.set(chave, [])
    porChave.get(chave).push(item)
    if (item.tipo === 'tubulacao') {
      const chaveSemPrefixo = chaveSemPrefixoDiametro(item.nome)
      if (!porChaveSemPrefixo.has(chaveSemPrefixo)) porChaveSemPrefixo.set(chaveSemPrefixo, item)
      // Último fallback (ver normalizarChaveFlexivel/avintConfig.js) — casa
      // nomes de convenções DIFERENTES da mesma linha física (ex.: baseline
      // antigo da QUALISOLDA x base espelhada de uma área gêmea, ver
      // pedido "Fase I espelha a base da Fase II"). Guarda LISTA (pode
      // colidir — risco aceito, ver comentário na função).
      const chaveFlex = normalizarChaveFlexivel(item.nome, item.tipo)
      if (!porChaveFlexivel.has(chaveFlex)) porChaveFlexivel.set(chaveFlex, [])
      porChaveFlexivel.get(chaveFlex).push(item)
    }
  }
  // TAG duplicada (ex.: "E-708" = Evaporador-torre 110,5t + Plataforma
  // 5,3t, ver item 5 do pedido de padronização da EAP): ordena os
  // candidatos por massa DECRESCENTE, não pela ordem de chegada no banco —
  // o 1º candidato (maior massa) é quem qualquer CR de outra empresa que
  // só mande a TAG "pelada" deve casar (o item "principal" daquela TAG).
  for (const candidatos of porChave.values()) {
    if (candidatos.length > 1) candidatos.sort((a, b) => (b.massa_kg ?? 0) - (a.massa_kg ?? 0))
  }
  for (const candidatos of porChaveFlexivel.values()) {
    if (candidatos.length > 1) candidatos.sort((a, b) => (b.massa_kg ?? 0) - (a.massa_kg ?? 0))
  }
  return { porChave, porChaveSemPrefixo, porChaveFlexivel }
}

/**
 * Acha o item da base correspondente a uma linha extraída do envio
 * (XML/baseline) — null se não casar. Quando a chave tem MAIS de um item
 * candidato (TAG duplicada — ver construirIndiceBase), `usoPorChave`
 * (Map vazio criado pelo CHAMADOR, 1 por envio processado) consome os
 * candidatos na ordem em que aparecem no arquivo/base, pareando a 1ª
 * ocorrência da TAG no arquivo com o 1º item daquele nome na base, a 2ª
 * com o 2º, etc. — em vez de toda ocorrência colapsar sempre no mesmo
 * item (bug: inflava a massa de um item e zerava o outro, ver histórico).
 * Sem `usoPorChave` (chamadas antigas/pontuais), sempre pega o 1º —
 * comportamento idêntico ao de antes pra TAGs sem duplicata (o caso
 * imensamente mais comum).
 */
export function casarItem(indiceBase, nomeOuTag, tipo, usoPorChave, contexto) {
  const chave = normalizarChave(nomeOuTag, tipo)
  const candidatos = indiceBase.porChave.get(chave)
  if (candidatos && candidatos.length > 0) {
    // `contexto.massaReferencia` (ex.: peso_total do registro ANTIGO da
    // QUALISOLDA, ver montarBaselineQualisolda): com TAG duplicada, casa
    // pelo candidato de massa mais PRÓXIMA, não pela ordem de leitura do
    // arquivo — mais confiável (o arquivo original já carrega a massa de
    // cada ocorrência) e sobrevive a arquivos que não listem as ocorrências
    // na mesma ordem da base (ver item 5 do pedido de padronização da EAP).
    if (candidatos.length > 1 && contexto?.massaReferencia !== null && contexto?.massaReferencia !== undefined) {
      let melhor = candidatos[0]
      let menorDiff = Math.abs((melhor.massa_kg ?? 0) - contexto.massaReferencia)
      for (const candidato of candidatos.slice(1)) {
        const diff = Math.abs((candidato.massa_kg ?? 0) - contexto.massaReferencia)
        if (diff < menorDiff) {
          melhor = candidato
          menorDiff = diff
        }
      }
      return melhor
    }
    const indice = usoPorChave ? (usoPorChave.get(chave) ?? 0) : 0
    if (usoPorChave) usoPorChave.set(chave, indice + 1)
    return candidatos[Math.min(indice, candidatos.length - 1)]
  }
  if (tipo === 'tubulacao') {
    const semPrefixo = indiceBase.porChaveSemPrefixo.get(chaveSemPrefixoDiametro(nomeOuTag))
    if (semPrefixo) return semPrefixo
    // Último fallback: chave flexível (ver normalizarChaveFlexivel) — só
    // tenta se os 2 de cima não acharam nada.
    const candidatosFlex = indiceBase.porChaveFlexivel?.get(normalizarChaveFlexivel(nomeOuTag, tipo))
    if (candidatosFlex && candidatosFlex.length > 0) return candidatosFlex[0]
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
  const usoPorChave = new Map()

  for (const bruto of linhasBrutas) {
    const item = casarItem(indiceBase, bruto.nomeOriginal, bruto.tipo, usoPorChave)
    const percentualReportado = Math.max(0, Number(bruto.percentualReportado) || 0)
    const considerado = percentualConsiderado(bruto.tipo, percentualReportado)

    let foraDeEscopo = false
    if (escopo) {
      // Equipamento: escopo pode ser restrito por TAG (ex.: CITROTEC só
      // cobre E-720; SB END/QUALISOLDA cobrem tudo EXCETO E-720 — ver
      // empresaCobreEquipamento/AVINT_ESCOPO_EMPRESAS, pedido "Empresa
      // Citrotec").
      if (bruto.tipo === 'equipamento') foraDeEscopo = !empresaCobreEquipamento(escopo, normalizarChave(bruto.nomeOriginal, 'equipamento'))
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
    // Item fora do escopo da empresa NÃO conta pro avanço (só gera o alerta
    // "fora de escopo" — ver gerarAlertasDoEnvio em avintData.js): zera o %
    // considerado/massa realizada aqui, na origem, pra garantir que nenhum
    // consumidor (indicadores, PDF, Fluxos) precise repetir esse filtro.
    const percentualConsideradoFinal = foraDeEscopo ? 0 : considerado
    const massaRealizadaKg = massaEtapaKg !== null ? massaEtapaKg * (percentualConsideradoFinal / 100) : null

    linhas.push({
      itemId: item?.id ?? null,
      itemChaveBruta: normalizarChave(bruto.nomeOriginal, bruto.tipo),
      itemNomeBruto: bruto.nomeOriginal,
      tipo: bruto.tipo,
      material: bruto.material,
      etapa: bruto.etapa,
      percentualReportado,
      percentualConsiderado: percentualConsideradoFinal,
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

// --- Prévia do Baseline QUALISOLDA por categoria (item 5 do pedido de ---
// --- ajuste: "mostre a massa realizada por categoria antes de gravar") ---

const CATEGORIAS_BASELINE = [
  { chave: 'tubulacao_carbono', titulo: 'Tubulação Carbono', bate: (i) => i.tipo === 'tubulacao' && i.material === 'carbono' },
  { chave: 'tubulacao_inox', titulo: 'Tubulação Inox', bate: (i) => i.tipo === 'tubulacao' && i.material === 'inox' },
  { chave: 'suportes', titulo: 'Suportes', bate: (i) => i.tipo === 'suporte' },
  { chave: 'torres', titulo: 'Torres', bate: (i) => i.tipo === 'equipamento' && categoriaEquipamentoEfetiva(i) === 'torre' },
  {
    chave: 'condensador_evaporativo',
    titulo: 'Condensador Evaporativo',
    bate: (i) => i.tipo === 'equipamento' && categoriaEquipamentoEfetiva(i) === 'condensador_evaporativo',
  },
  { chave: 'demais_equipamentos', titulo: 'Demais equipamentos', bate: (i) => i.tipo === 'equipamento' && categoriaEquipamentoEfetiva(i) === 'equipamento' },
]

function massaDaEtapaItem(item, etapa) {
  if (item.tipo === 'equipamento') return etapa === 'montagem' ? item.massa_kg : 0
  const peso = etapa === 'fabricacao' ? item.peso_fabricacao : item.peso_montagem
  return item.massa_kg * (peso ?? 0)
}

/**
 * Resumo por categoria de uma prévia de Baseline (ou de qualquer lista de
 * linhas item/etapa/percentualConsiderado) — massa total e massa
 * realizada, pra comparar com o % que o próprio memorial mostra no resumo
 * ANTES de confirmar (ver item 5 do pedido: "investigue e corrija erro de
 * escala, item que não casou ou etapa faltando"). Só itens CASADOS entram
 * na massa realizada (itens não casados não têm item_id pra saber a massa
 * nem a qual categoria pertencem).
 */
export function resumoBaselinePorCategoria(linhas, itensBase) {
  const itensPorId = new Map(itensBase.map((i) => [i.id, i]))
  const categorias = CATEGORIAS_BASELINE.map((c) => ({ ...c, massa: 0, realizado: 0 }))

  for (const linha of linhas) {
    if (!linha.itemId) continue
    const item = itensPorId.get(linha.itemId)
    if (!item) continue
    const categoria = categorias.find((c) => c.bate(item))
    if (!categoria) continue
    const massaEtapa = massaDaEtapaItem(item, linha.etapa)
    categoria.massa += massaEtapa
    categoria.realizado += massaEtapa * ((linha.percentualConsiderado ?? 0) / 100)
  }

  return categorias.map((c) => ({
    chave: c.chave,
    titulo: c.titulo,
    massa: c.massa,
    realizado: c.realizado,
    percentual: c.massa > 0 ? (c.realizado / c.massa) * 100 : null,
  }))
}
