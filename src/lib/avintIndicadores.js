// Agregação pura (sem Supabase) do estado do Avanço Integrado numa DATA DE
// REFERÊNCIA qualquer — usado pela Visão Geral (cards, tabela principal,
// curva S, SPI, ritmo) e pela aba Fluxos (árvore). Recebe os dados já
// buscados do banco (ver fetchDadosIndicadoresFase em avintData.js) e faz
// toda a combinação de empresas/baseline/80% em memória — mesmo espírito
// de agruparSemanaisPorEscopo (validacoesData.js) e qualisoldaAgrupamento.js:
// o fetch é 1 só (todos os envios da fase), e cada data de referência
// pedida (card, sparkline, curva S) é só uma passada em memória sobre o
// mesmo payload, sem ida nova ao banco.
import {
  LIMITE_MEDICAO_EQUIPAMENTO,
  NIVEIS_TOTAIS_BANDEJA,
  PESOS_SUBETAPA_EQUIPAMENTO,
  SUBETAPAS_EQUIPAMENTO,
  categoriaEquipamentoEfetiva,
  combinarComBaseline,
  ehItemBandeja,
  normalizarChave,
  percentualConsiderado,
  splitComentarioEscopo,
  tagBaseItemDividido,
} from './avintConfig'

/**
 * Monta, por item da base, a linha do tempo de cada etapa — uma lista de
 * eventos (envio semanal, já com o % considerado/regra dos 80% aplicada)
 * por empresa, em ordem crescente de data. Calculado 1x por fase (ver
 * fetchDadosIndicadoresFase) e reaproveitado pra toda consulta de data.
 */
export function construirLinhasDoTempo({ envios, itensPorEnvio }) {
  // Map<itemId, Map<etapa, Map<empresa, Array<{data, considerado, reportado, previsto}>>>>
  const porItem = new Map()

  const enviosOrdenados = [...envios].sort((a, b) => a.data_referencia.localeCompare(b.data_referencia))

  for (const envio of enviosOrdenados) {
    const linhas = itensPorEnvio.get(envio.id) ?? []
    for (const linha of linhas) {
      if (!linha.item_id) continue
      if (!porItem.has(linha.item_id)) porItem.set(linha.item_id, new Map())
      const porEtapa = porItem.get(linha.item_id)
      if (!porEtapa.has(linha.etapa)) porEtapa.set(linha.etapa, new Map())
      const porEmpresa = porEtapa.get(linha.etapa)
      if (!porEmpresa.has(envio.empresa)) porEmpresa.set(envio.empresa, [])
      // Comentário de escopo (item 1 do pedido "Ajuste no casamento dos CRs
      // + Bandejas") vive dentro de item_nome_bruto ("TAG – comentário",
      // ver confirmarEnvioSemanal) — recuperado aqui pra exibição na aba
      // Fluxos, sem precisar de coluna nova.
      const { comentario } = splitComentarioEscopo(linha.item_nome_bruto)
      porEmpresa.get(envio.empresa).push({
        data: envio.data_referencia,
        considerado: Number(linha.percentual_considerado) || 0,
        reportado: Number(linha.percentual_reportado) || 0,
        previsto: linha.percentual_previsto === null || linha.percentual_previsto === undefined ? null : Number(linha.percentual_previsto),
        comentario,
      })
    }
  }

  return porItem
}

/**
 * Mesma ideia de construirLinhasDoTempo, só que pro Baseline QUALISOLDA —
 * agora pode haver vários envios ativos por escopo+data (ver migration
 * 0032), formando um HISTÓRICO por item+etapa (não mais um valor único):
 * cada baseline vale a partir da sua própria data de referência; pra
 * datas anteriores, usa o evento anterior daquele item (= daquele
 * escopo), se existir (ver item 3 do pedido original).
 */
export function construirLinhasDoTempoBaseline({ enviosBaseline, itensPorEnvioBaseline }) {
  const porItem = new Map() // Map<itemId, Map<etapa, Array<{data, percentual}>>>
  const enviosOrdenados = [...(enviosBaseline ?? [])].sort((a, b) => a.data_referencia.localeCompare(b.data_referencia))

  for (const envio of enviosOrdenados) {
    const linhas = itensPorEnvioBaseline?.get(envio.id) ?? []
    for (const linha of linhas) {
      if (!linha.item_id) continue
      if (!porItem.has(linha.item_id)) porItem.set(linha.item_id, new Map())
      const porEtapa = porItem.get(linha.item_id)
      if (!porEtapa.has(linha.etapa)) porEtapa.set(linha.etapa, [])
      porEtapa.get(linha.etapa).push({ data: envio.data_referencia, percentual: Number(linha.percentual_considerado) || 0 })
    }
  }

  return porItem
}

/**
 * Linha do tempo dos lançamentos manuais de Bandejas (ver item 3 do pedido
 * "Ajuste no casamento dos CRs + Bandejas") — por TAG BASE normalizada
 * (não por itemId: o lançamento é feito por equipamento, independente de
 * qual metade "Torre"/"Bandejas" existe na base de massas no momento).
 */
export function construirLinhasDoTempoBandejas(lancamentos) {
  const porTag = new Map() // Map<tagNormalizada, Array<{data, niveisConcluidos}>>
  const ordenados = [...(lancamentos ?? [])].sort((a, b) => a.data_referencia.localeCompare(b.data_referencia))
  for (const lancamento of ordenados) {
    const chave = normalizarChave(lancamento.tag, 'equipamento')
    if (!porTag.has(chave)) porTag.set(chave, [])
    porTag.get(chave).push({ data: lancamento.data_referencia, niveisConcluidos: Number(lancamento.niveis_concluidos) || 0 })
  }
  return porTag
}

/** Último evento com data ≤ `dataISO` de uma lista já ordenada crescente — null se nenhum. */
function ultimoAte(lista, dataISO) {
  let resultado = null
  for (const evento of lista) {
    if (evento.data > dataISO) break
    resultado = evento
  }
  return resultado
}

/**
 * Estado combinado (considerado/previsto) de UM item+etapa numa data —
 * máximo entre as empresas atuais (ver detectarMultiEmpresa/item 1.7a:
 * conflito usa o maior até a tratativa) e, na Fase I, combinado com o
 * baseline QUALISOLDA (ver combinarComBaseline/item 1.6).
 */
function estadoItemEtapa(porEmpresa, dataISO, baselinePercentual) {
  let consideradoAtual = 0
  let previstoAtual = null
  let empresaMax = null
  // `empresas`/`ultimoEnvio`: pras colunas "Empresa(s)"/"Último envio" da
  // aba Fluxos (ver padronização da EAP) — todas as empresas com algum
  // envio ≤ data (não só a de maior %) e a data mais recente entre elas.
  const empresas = []
  let ultimoEnvio = null
  const comentarios = new Set()
  for (const [empresa, lista] of porEmpresa) {
    const evento = ultimoAte(lista, dataISO)
    if (!evento) continue
    if (!ultimoEnvio || evento.data > ultimoEnvio) ultimoEnvio = evento.data
    if (evento.considerado > 0) empresas.push({ empresa, percentual: evento.considerado, data: evento.data, comentario: evento.comentario ?? null })
    if (evento.considerado > consideradoAtual) {
      consideradoAtual = evento.considerado
      empresaMax = empresa
    }
    if (evento.previsto !== null) previstoAtual = Math.max(previstoAtual ?? 0, evento.previsto)
    if (evento.comentario) comentarios.add(evento.comentario)
  }
  // Baseline QUALISOLDA (Fase I) entra na lista de "empresas" só quando é
  // ele quem está "segurando" o % físico (nenhuma empresa atual já alcançou
  // o mesmo patamar) — senão a QUALISOLDA apareceria pra sempre mesmo
  // depois de superada, confundindo a coluna "Empresa(s)".
  if ((baselinePercentual ?? 0) > 0 && (baselinePercentual ?? 0) >= consideradoAtual) {
    empresas.push({ empresa: 'QUALISOLDA (baseline)', percentual: baselinePercentual, data: null })
  }
  empresas.sort((a, b) => b.percentual - a.percentual)
  const final = baselinePercentual !== undefined ? combinarComBaseline(baselinePercentual, consideradoAtual) : consideradoAtual
  return { percentualFinal: final, percentualAtual: consideradoAtual, percentualPrevisto: previstoAtual, empresaMax, empresas, ultimoEnvio, comentarios: [...comentarios] }
}

function massaDaEtapa(item, etapa) {
  if (item.tipo === 'equipamento') return etapa === 'montagem' ? item.massa_kg : 0
  const peso = etapa === 'fabricacao' ? item.peso_fabricacao : item.peso_montagem
  return item.massa_kg * (peso ?? 0)
}

/**
 * Estado combinado de um item de EQUIPAMENTO numa data — ver item 2 do
 * pedido "Ajuste no casamento dos CRs + Bandejas": o % físico do
 * equipamento passa a ser a soma ponderada de até 4 sub-etapas
 * (içamento/alinhamento/fixação/fechamento — ver SUBETAPAS_EQUIPAMENTO/
 * PESOS_SUBETAPA_EQUIPAMENTO), cada uma já combinada com o baseline
 * QUALISOLDA por sub-etapa (estadoItemEtapa), OU o % direto reportado pro
 * equipamento INTEIRO (etapa 'montagem', tarefa sem comentário de escopo —
 * comportamento legado, nunca tem baseline próprio) — o que for MAIOR. A
 * regra dos 80% (LIMITE_MEDICAO_EQUIPAMENTO) aplica só UMA vez, sobre esse
 * total já combinado (nunca por sub-etapa/linha individual — ver
 * processarLinhasEnvio).
 */
function estadoEquipamentoCombinado(linhasItem, dataISO, baselineItem) {
  let pontosSubAtual = 0 // soma ponderada do percentualFinal (já com baseline) de cada sub-etapa
  let pontosSubBaseline = 0 // soma ponderada SÓ do baseline de cada sub-etapa (pra "massa herdada"/atribuição por empresa)
  let previstoMax = null
  const empresas = []
  let ultimoEnvio = null
  let empresaMax = null
  let maiorPercentualAtual = 0

  for (const subEtapa of SUBETAPAS_EQUIPAMENTO) {
    const porEmpresaEtapa = linhasItem?.get(subEtapa) ?? new Map()
    const baselineTimeline = baselineItem?.get(subEtapa)
    const eventoBaseline = baselineTimeline ? ultimoAte(baselineTimeline, dataISO) : null
    const baselinePercentual = eventoBaseline ? eventoBaseline.percentual : undefined
    const estadoSub = estadoItemEtapa(porEmpresaEtapa, dataISO, baselinePercentual)
    const peso = PESOS_SUBETAPA_EQUIPAMENTO[subEtapa] ?? 0
    pontosSubAtual += Math.min(100, Math.max(0, estadoSub.percentualFinal)) * peso
    pontosSubBaseline += (baselinePercentual ?? 0) * peso
    if (estadoSub.percentualPrevisto !== null) previstoMax = Math.max(previstoMax ?? 0, estadoSub.percentualPrevisto)
    if (estadoSub.ultimoEnvio && (!ultimoEnvio || estadoSub.ultimoEnvio > ultimoEnvio)) ultimoEnvio = estadoSub.ultimoEnvio
    empresas.push(...estadoSub.empresas)
    if (estadoSub.percentualAtual > maiorPercentualAtual) {
      maiorPercentualAtual = estadoSub.percentualAtual
      empresaMax = estadoSub.empresaMax
    }
  }

  // Legado: equipamento inteiro sem sub-etapa identificada no comentário
  // (etapa 'montagem'). Um baseline QUALISOLDA ainda não reprocessado
  // (formato antigo — 1 linha 'montagem' por equipamento) grava um valor
  // que JÁ é o % final (a regra dos 80% já foi aplicada NA GRAVAÇÃO, pelo
  // código antigo) — por isso NÃO passa pelo estadoItemEtapa/
  // combinarComBaseline normal (duplicaria a regra dos 80%): é tratado
  // como um candidato a percentual final já pronto. Empresas atuais
  // reportando sem comentário (etapa 'montagem', formato legado) ainda são
  // RAW (ver processarLinhasEnvio) e passam pela regra dos 80% aqui, igual
  // às sub-etapas. Este ramo vira um no-op natural assim que o baseline for
  // reenviado no formato novo (item 6 do pedido "reprocesse os envios já
  // gravados") — baselineMontagemFinal fica 0 e para de competir no max().
  const baselineMontagemTimeline = baselineItem?.get('montagem')
  const eventoBaselineMontagem = baselineMontagemTimeline ? ultimoAte(baselineMontagemTimeline, dataISO) : null
  const baselineMontagemFinal = eventoBaselineMontagem ? eventoBaselineMontagem.percentual : 0
  if (baselineMontagemFinal > 0) pontosSubBaseline = Math.max(pontosSubBaseline, baselineMontagemFinal)

  const estadoMontagem = estadoItemEtapa(linhasItem?.get('montagem') ?? new Map(), dataISO, undefined)
  if (estadoMontagem.percentualPrevisto !== null) previstoMax = Math.max(previstoMax ?? 0, estadoMontagem.percentualPrevisto)
  if (estadoMontagem.ultimoEnvio && (!ultimoEnvio || estadoMontagem.ultimoEnvio > ultimoEnvio)) ultimoEnvio = estadoMontagem.ultimoEnvio
  empresas.push(...estadoMontagem.empresas)
  if (estadoMontagem.percentualAtual > maiorPercentualAtual) {
    maiorPercentualAtual = estadoMontagem.percentualAtual
    empresaMax = estadoMontagem.empresaMax
  }

  const percentualAtual = Math.max(pontosSubAtual, estadoMontagem.percentualAtual, baselineMontagemFinal)
  const candidatoSubEtapas = Math.min(100, pontosSubAtual / LIMITE_MEDICAO_EQUIPAMENTO)
  const candidatoMontagemAtual = Math.min(100, estadoMontagem.percentualAtual / LIMITE_MEDICAO_EQUIPAMENTO)
  const percentualFinal = Math.max(candidatoSubEtapas, candidatoMontagemAtual, baselineMontagemFinal)

  empresas.sort((a, b) => b.percentual - a.percentual)
  const comentarios = [...new Set(empresas.map((e) => e.comentario).filter(Boolean))]

  return {
    percentualFinal,
    percentualAtual,
    percentualPrevisto: previstoMax,
    empresaMax,
    empresas,
    ultimoEnvio,
    baselinePercentualEquivalente: pontosSubBaseline,
    comentarios,
  }
}

/**
 * Estado de um item de BANDEJAS (controle manual semanal, ver item 3 do
 * pedido) — 100% = todos os níveis concluídos; NUNCA passa pela regra dos
 * 80% (ver item 3d: "100% = todos os níveis montados"). Sem dado
 * lançado ainda = 0%, sem erro.
 */
function estadoBandeja(tagBase, bandejaLinhasDoTempo, dataISO) {
  const niveisTotais = NIVEIS_TOTAIS_BANDEJA[tagBase] ?? null
  const timeline = bandejaLinhasDoTempo?.get(normalizarChave(tagBase, 'equipamento'))
  const evento = timeline ? ultimoAte(timeline, dataISO) : null
  const niveisConcluidos = evento?.niveisConcluidos ?? 0
  const percentualFinal = niveisTotais > 0 ? Math.min(100, (niveisConcluidos / niveisTotais) * 100) : 0
  return {
    percentualFinal,
    percentualAtual: percentualFinal,
    percentualPrevisto: null,
    empresaMax: null,
    empresas: evento ? [{ empresa: 'Controle manual (Bandejas)', percentual: percentualFinal, data: evento.data }] : [],
    ultimoEnvio: evento?.data ?? null,
    baselinePercentualEquivalente: 0,
  }
}

/**
 * Snapshot completo da fase numa data de referência: estado por item+etapa
 * (pra Fluxos), linhas agregadas por categoria (pra tabela da Visão
 * Geral), total geral, avanço por empresa e avanço "sem equipamentos".
 * `baselineLinhasDoTempo`: Map<itemId, Map<etapa, Array<{data,percentual}>>>
 * com o HISTÓRICO do baseline QUALISOLDA por item (ver
 * construirLinhasDoTempoBaseline — só Fase I) — undefined/null em fases
 * sem baseline.
 */
export function calcularSnapshot({ itens, linhasDoTempo, baselineLinhasDoTempo, bandejaLinhasDoTempo }, dataISO) {
  const porItem = []
  let previstoTotal = 0
  let realizadoTotal = 0
  let previstoSemEquip = 0
  let realizadoSemEquip = 0
  const porEmpresa = new Map() // empresa -> massaExecutadaAtual (sem contar o que já veio do baseline)
  let massaHerdadaQualisolda = 0

  const categorias = new Map() // chave categoria -> {previsto, realizado}
  function acumularCategoria(chave, previsto, realizado) {
    if (!categorias.has(chave)) categorias.set(chave, { previsto: 0, realizado: 0 })
    const c = categorias.get(chave)
    c.previsto += previsto
    c.realizado += realizado
  }

  function registrarLinha({ item, etapa, massaEtapa, estado }) {
    const massaRealizada = massaEtapa * (estado.percentualFinal / 100)

    previstoTotal += massaEtapa
    realizadoTotal += massaRealizada
    if (item.tipo !== 'equipamento') {
      previstoSemEquip += massaEtapa
      realizadoSemEquip += massaRealizada
    }

    const baselinePercentual = estado.baselinePercentualEquivalente
    if (baselinePercentual) {
      const massaHerdada = massaEtapa * (baselinePercentual / 100)
      massaHerdadaQualisolda += Math.min(massaHerdada, massaRealizada)
    }
    if (estado.empresaMax) {
      const massaDestaEmpresa = massaEtapa * (estado.percentualAtual / 100)
      const massaBase = baselinePercentual ? massaEtapa * (baselinePercentual / 100) : 0
      const executadoAtribuivel = Math.max(0, Math.min(massaDestaEmpresa, massaRealizada) - Math.min(massaBase, massaRealizada))
      porEmpresa.set(estado.empresaMax, (porEmpresa.get(estado.empresaMax) ?? 0) + executadoAtribuivel)
    }

    // --- categorização pra tabela da Visão Geral (item 3 do prompt) ---
    if (item.tipo === 'equipamento') {
      acumularCategoria(`equip:${categoriaEquipamentoEfetiva(item)}`, massaEtapa, massaRealizada)
      // Bandejamento interno (item 3f do pedido "Bandejas"): subitem
      // dentro de Torres — bucket PARALELO, não substitui o `equip:torre`
      // acima (cuja soma precisa continuar batendo com a massa total da
      // Torre, Torre+Bandejas juntas).
      // Só entra no subitem "Bandejamento interno" quando a categoria
      // efetiva do item É Torres (T-507A/B, T-533, T-552) — D-632/E-505/
      // T-575 são 'equipamento' e ficam em Demais equipamentos (ver
      // critério de aceite: Torres = 902.712 kg inalterado); contá-los
      // aqui também faria o subitem 5.1.1 somar mais do que a própria
      // linha-mãe 5.1.
      if (ehItemBandeja(item.nome) && categoriaEquipamentoEfetiva(item) === 'torre') {
        acumularCategoria('equip:torre:bandeja', massaEtapa, massaRealizada)
      }
    } else if (item.tipo === 'suporte') {
      acumularCategoria(`sup:${etapa}`, massaEtapa, massaRealizada)
    } else {
      acumularCategoria(`tub:${etapa}:${item.faixa}:${item.material}`, massaEtapa, massaRealizada)
    }

    porItem.push({
      itemId: item.id,
      etapa,
      massaEtapa,
      massaRealizada,
      percentual: massaEtapa > 0 ? (massaRealizada / massaEtapa) * 100 : 0,
      percentualReportado: estado.percentualAtual,
      percentualPrevisto: estado.percentualPrevisto,
      empresaMax: estado.empresaMax,
      empresas: estado.empresas,
      ultimoEnvio: estado.ultimoEnvio,
      // Comentário de escopo (item 1 do pedido "Ajuste no casamento dos CRs
      // + Bandejas") — exibido na aba Fluxos (ver AvintFluxos.jsx).
      comentarios: estado.comentarios ?? [],
    })
  }

  for (const item of itens) {
    const linhasItem = linhasDoTempo.get(item.id)

    if (item.tipo === 'equipamento') {
      const massaEtapa = item.massa_kg
      const estado = ehItemBandeja(item.nome)
        ? estadoBandeja(tagBaseItemDividido(item.nome), bandejaLinhasDoTempo, dataISO)
        : estadoEquipamentoCombinado(linhasItem, dataISO, baselineLinhasDoTempo?.get(item.id))
      registrarLinha({ item, etapa: 'montagem', massaEtapa, estado })
      continue
    }

    for (const etapa of ['fabricacao', 'montagem']) {
      const massaEtapa = massaDaEtapa(item, etapa)
      const porEmpresaEtapa = linhasItem?.get(etapa) ?? new Map()
      const baselineTimelineItem = baselineLinhasDoTempo?.get(item.id)?.get(etapa)
      const eventoBaseline = baselineTimelineItem ? ultimoAte(baselineTimelineItem, dataISO) : null
      const baselinePercentual = eventoBaseline ? eventoBaseline.percentual : undefined
      const estadoBase = estadoItemEtapa(porEmpresaEtapa, dataISO, baselinePercentual)
      registrarLinha({ item, etapa, massaEtapa, estado: { ...estadoBase, baselinePercentualEquivalente: baselinePercentual ?? 0 } })
    }
  }

  return {
    dataISO,
    previstoTotal,
    realizadoTotal,
    percentualGeral: previstoTotal > 0 ? (realizadoTotal / previstoTotal) * 100 : 0,
    previstoSemEquip,
    realizadoSemEquip,
    percentualSemEquip: previstoSemEquip > 0 ? (realizadoSemEquip / previstoSemEquip) * 100 : 0,
    categorias,
    porItem,
    porEmpresa,
    massaHerdadaQualisolda,
    massaExecutadaAtual: realizadoTotal - massaHerdadaQualisolda,
  }
}

// Estrutura fixa da tabela principal da Visão Geral (item 3 do prompt
// original) — cada linha some as chaves de categoria produzidas acima.
export const LINHAS_TABELA_PRINCIPAL = [
  { codigo: '1', titulo: 'FABRICAÇÃO TUBULAÇÃO ATÉ 18"', chaves: { total: ['tub:fabricacao:ate18:carbono', 'tub:fabricacao:ate18:inox', 'sup:fabricacao'] }, sub: [
    { codigo: '1.1', titulo: 'Carbono', chave: 'tub:fabricacao:ate18:carbono' },
    { codigo: '1.2', titulo: 'Inox', chave: 'tub:fabricacao:ate18:inox' },
    { codigo: '1.3', titulo: 'Suportes', chave: 'sup:fabricacao' },
  ] },
  { codigo: '2', titulo: 'MONTAGEM TUBULAÇÃO ATÉ 18"', chaves: { total: ['tub:montagem:ate18:carbono', 'tub:montagem:ate18:inox', 'sup:montagem'] }, sub: [
    { codigo: '2.1', titulo: 'Carbono', chave: 'tub:montagem:ate18:carbono' },
    { codigo: '2.2', titulo: 'Inox', chave: 'tub:montagem:ate18:inox' },
    { codigo: '2.3', titulo: 'Suportes', chave: 'sup:montagem' },
  ] },
  { codigo: '3', titulo: 'FABRICAÇÃO TUBULAÇÃO MAIOR DE 18"', chaves: { total: ['tub:fabricacao:maior18:carbono', 'tub:fabricacao:maior18:inox'] }, sub: [
    { codigo: '3.1', titulo: 'Carbono', chave: 'tub:fabricacao:maior18:carbono' },
    { codigo: '3.2', titulo: 'Inox', chave: 'tub:fabricacao:maior18:inox' },
  ] },
  { codigo: '4', titulo: 'MONTAGEM TUBULAÇÃO MAIOR DE 18"', chaves: { total: ['tub:montagem:maior18:carbono', 'tub:montagem:maior18:inox'] }, sub: [
    { codigo: '4.1', titulo: 'Carbono', chave: 'tub:montagem:maior18:carbono' },
    { codigo: '4.2', titulo: 'Inox', chave: 'tub:montagem:maior18:inox' },
  ] },
  { codigo: '5', titulo: 'EQUIPAMENTOS', chaves: { total: ['equip:torre', 'equip:condensador_evaporativo', 'equip:equipamento'] }, sub: [
    { codigo: '5.1', titulo: 'Torres', chave: 'equip:torre' },
    // "Bandejamento interno" (item 3f do pedido "Bandejas"): subitem DENTRO
    // de Torres — massa/realizado já estão INCLUÍDOS em equip:torre acima
    // (ver acumularCategoria em calcularSnapshot); esta linha é só uma
    // quebra informativa, por isso NÃO entra em chaves.total da linha-mãe.
    { codigo: '5.1.1', titulo: 'Bandejamento interno', chave: 'equip:torre:bandeja', indentado: true },
    { codigo: '5.2', titulo: 'Condensador Evaporativo', chave: 'equip:condensador_evaporativo' },
    { codigo: '5.3', titulo: 'Demais equipamentos', chave: 'equip:equipamento' },
  ] },
]

function valorCategoria(categorias, chave) {
  return categorias.get(chave) ?? { previsto: 0, realizado: 0 }
}

function somarChaves(categorias, chaves) {
  return chaves.reduce(
    (acc, chave) => {
      const v = valorCategoria(categorias, chave)
      return { previsto: acc.previsto + v.previsto, realizado: acc.realizado + v.realizado }
    },
    { previsto: 0, realizado: 0 },
  )
}

/** Monta as linhas prontas (Previsto/Realizado/Avanço) de uma fase a partir do snapshot — usado tanto isolado quanto somado em "Geral". */
export function montarLinhasTabela(snapshot) {
  return LINHAS_TABELA_PRINCIPAL.map((linha) => {
    const total = somarChaves(snapshot.categorias, linha.chaves.total)
    return {
      ...linha,
      previsto: total.previsto,
      realizado: total.realizado,
      avanco: total.previsto > 0 ? (total.realizado / total.previsto) * 100 : 0,
      sub: linha.sub.map((s) => {
        const v = valorCategoria(snapshot.categorias, s.chave)
        return { ...s, previsto: v.previsto, realizado: v.realizado, avanco: v.previsto > 0 ? (v.realizado / v.previsto) * 100 : 0 }
      }),
    }
  })
}

export function totalGeral(snapshot) {
  return { previsto: snapshot.previstoTotal, realizado: snapshot.realizadoTotal, avanco: snapshot.percentualGeral }
}

/** SPI físico (realizado ÷ previsto até a data) — null quando ainda não há "previsto" reportado (item ainda não entrou no cronograma de ninguém). */
export function calcularSpi(snapshot) {
  let previstoAcumulado = 0
  let realizadoAcumulado = 0
  for (const linha of snapshot.porItem) {
    if (linha.percentualPrevisto === null) continue
    previstoAcumulado += linha.massaEtapa * (linha.percentualPrevisto / 100)
    realizadoAcumulado += linha.massaRealizada
  }
  if (previstoAcumulado <= 0) return null
  return realizadoAcumulado / previstoAcumulado
}

/** % previsto acumulado até a data (pra curva S) — mesma base de "previsto" usada no SPI, só que expressa como % do previsto total (não do realizado). */
export function percentualPrevistoAcumulado(snapshot) {
  let previstoAcumuladoKg = 0
  for (const linha of snapshot.porItem) {
    if (linha.percentualPrevisto === null) continue
    previstoAcumuladoKg += linha.massaEtapa * (linha.percentualPrevisto / 100)
  }
  return snapshot.previstoTotal > 0 ? (previstoAcumuladoKg / snapshot.previstoTotal) * 100 : 0
}

export function farolSpi(spi) {
  if (spi === null) return { cor: '#8a949e', rotulo: 'Sem dado' }
  if (spi >= 0.95) return { cor: '#178a54', rotulo: 'No prazo' }
  if (spi >= 0.85) return { cor: '#a9791f', rotulo: 'Atenção' }
  return { cor: '#d1495b', rotulo: 'Crítico' }
}

/** Reaplica percentualConsiderado — exportado só pra reaproveitar em telas que mostram reportado x considerado lado a lado fora do fluxo de upload. */
export { percentualConsiderado }
