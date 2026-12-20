import { supabase } from './supabaseClient'
import {
  ESCOPOS_QUALISOLDA,
  PESO_ETAPA_PADRAO,
  combinarMontagemComPintura,
  configAreaGemea,
  ehLinhaExclusivaFaseI,
  empresaCobreEquipamento,
  empresasDaFase,
  escopoEmpresa,
  faseTemBaseline,
  normalizarChave,
  traduzirCodigoArea,
  tituloEscopoQualisolda,
  tituloFase,
} from './avintConfig'
import { construirIndiceBase, casarItem, ehRegressao, processarLinhasEnvio } from './avintRegras'

// Camada de acesso a dados do módulo NOVO "Avanço Integrado" — tabelas
// avint_* (migration 0030). Independente das tabelas do módulo antigo
// (avanco_*), exceto fetchUltimosEnviosQualisoldaAntigos, que LÊ (nunca
// escreve) os dados antigos da QUALISOLDA pra montar o baseline da Fase I
// (ver item 1.6 do prompt original).

function usuarioAtual(usuario) {
  return {
    enviado_por: usuario?.id ?? null,
    enviado_por_nome: usuario?.nome ?? usuario?.email ?? null,
    enviado_por_email: usuario?.email ?? null,
  }
}

// --- Base de massas -------------------------------------------------------

export async function fetchBaseAtiva(fase) {
  const { data: base, error: erroBase } = await supabase
    .from('avint_bases_massas')
    .select('*')
    .eq('fase', fase)
    .eq('ativa', true)
    .maybeSingle()
  if (erroBase) throw erroBase
  if (!base) return null

  const { data: itens, error: erroItens } = await supabase.from('avint_itens').select('*').eq('base_id', base.id)
  if (erroItens) throw erroItens
  // Peso de etapa (Fabricação/Montagem) vive no cabeçalho da revisão (ver
  // avint_bases_massas) — anexado em cada item aqui pra avintIndicadores.js
  // não precisar carregar o cabeçalho junto toda vez que calcula massa de
  // etapa (ver massaDaEtapa).
  const itensComPeso = (itens ?? []).map((item) => ({
    ...item,
    peso_fabricacao: base.peso_fabricacao,
    peso_montagem: base.peso_montagem,
  }))
  return { base, itens: itensComPeso }
}

export async function fetchBasesHistorico(fase) {
  const { data, error } = await supabase
    .from('avint_bases_massas')
    .select('*')
    .eq('fase', fase)
    .order('revisao', { ascending: false })
  if (error) throw error
  return data ?? []
}

const TAMANHO_LOTE_INSERT = 500

async function inserirEmLotes(tabela, linhas) {
  for (let i = 0; i < linhas.length; i += TAMANHO_LOTE_INSERT) {
    const lote = linhas.slice(i, i + TAMANHO_LOTE_INSERT)
    const { error } = await supabase.from(tabela).insert(lote)
    if (error) throw error
  }
}

// --- Busca paginada (ver bug achado testando o espelhamento Fase I/Fase
//     II: PostgREST tem um limite padrão de linhas por resposta —
//     ~1000 — e um `.select('*').in('envio_id', [...]).` sem paginação
//     volta SILENCIOSAMENTE truncado quando a soma dos itens dos envios
//     ativos passa disso (ex.: os 2 baselines da Fase I somados já têm
//     1.407 linhas). O corte não dá erro — só omite linhas aleatórias
//     (sem ORDER BY, a ordem devolvida não é estável), e no snapshot isso
//     aparecia como massa de EQUIPAMENTOS baseline sumindo quase inteira
//     num carregamento e voltando no outro. Usado em toda busca de
//     avint_envio_itens por uma lista de envio_id — ver fetchDadosIndicadoresFase/itensSemBaselineQualisolda.
const TAMANHO_PAGINA_SELECT = 1000

async function selecionarTudoEmLotes(montarQuery) {
  // `.order('id')` é OBRIGATÓRIO aqui: LIMIT/OFFSET (".range()") sem ORDER
  // BY não tem ordem garantida entre chamadas pelo padrão SQL — sem isso,
  // 2 páginas seguidas podem repetir ou pular linhas (achado testando: o
  // mesmo carregamento voltava com conjuntos diferentes de linha em
  // recarregamentos seguidos, nada reproduzível). `id` existe em toda
  // tabela daqui (uuid primary key).
  let offset = 0
  const tudo = []
  for (;;) {
    const { data, error } = await montarQuery().order('id', { ascending: true }).range(offset, offset + TAMANHO_PAGINA_SELECT - 1)
    if (error) throw error
    tudo.push(...(data ?? []))
    if (!data || data.length < TAMANHO_PAGINA_SELECT) break
    offset += TAMANHO_PAGINA_SELECT
  }
  return tudo
}

function totaisPorCategoria(itens) {
  const totais = { tubulacao: 0, suporte: 0, equipamento: 0, geral: 0 }
  for (const item of itens) {
    totais[item.tipo] = (totais[item.tipo] ?? 0) + item.massaKg
    totais.geral += item.massaKg
  }
  return totais
}

/**
 * Grava uma revisão NOVA da base de massas da fase (ver item 1.5/5 do
 * prompt original): desativa a revisão anterior (sem apagar — o histórico
 * de avanços referencia avint_itens.id da revisão em que foi gravado) e
 * insere os itens extraídos (ver avintMcSbendParse.js/avintMcQualisoldaParse.js).
 */
export async function importarBaseMassas({ fase, origem, itens, usuario }) {
  const { data: atual, error: erroAtual } = await supabase
    .from('avint_bases_massas')
    .select('revisao')
    .eq('fase', fase)
    .order('revisao', { ascending: false })
    .limit(1)
    .maybeSingle()
  if (erroAtual) throw erroAtual
  const proximaRevisao = (atual?.revisao ?? 0) + 1

  await supabase.from('avint_bases_massas').update({ ativa: false }).eq('fase', fase).eq('ativa', true)

  const { data: novaBase, error: erroInsert } = await supabase
    .from('avint_bases_massas')
    .insert({
      fase,
      revisao: proximaRevisao,
      origem,
      // Sempre o peso padrão (ver PESO_ETAPA_PADRAO/avintConfig.js) —
      // decisão explícita de ponderar Fase I e Fase II pelo mesmo critério,
      // independente do que o memorial de origem usa internamente.
      peso_fabricacao: PESO_ETAPA_PADRAO.fabricacao,
      peso_montagem: PESO_ETAPA_PADRAO.montagem,
      ativa: true,
      importado_por: usuario?.id ?? null,
      importado_por_nome: usuario?.nome ?? usuario?.email ?? null,
      importado_por_email: usuario?.email ?? null,
      totais: totaisPorCategoria(itens),
    })
    .select()
    .single()
  if (erroInsert) throw erroInsert

  const linhasItens = itens.map((item) => ({
    base_id: novaBase.id,
    fase,
    chave_normalizada: normalizarChave(item.nome, item.tipo),
    nome: item.nome,
    tipo: item.tipo,
    material: item.material ?? null,
    diametro: item.diametro ?? null,
    faixa: item.faixa ?? null,
    categoria_equipamento: item.categoriaEquipamento ?? null,
    grupo_sistema: item.grupoSistema ?? null,
    massa_kg: item.massaKg,
  }))
  await inserirEmLotes('avint_itens', linhasItens)

  return novaBase
}

// --- Envios semanais --------------------------------------------------

export async function fetchEnvios(fase, { empresa, ativo = true } = {}) {
  let query = supabase.from('avint_envios').select('*').eq('fase', fase).order('data_referencia', { ascending: false })
  if (empresa) query = query.eq('empresa', empresa)
  if (ativo !== null) query = query.eq('ativo', ativo)
  const { data, error } = await query
  if (error) throw error
  return data ?? []
}

export async function fetchEnvioItens(envioId) {
  const { data, error } = await supabase.from('avint_envio_itens').select('*').eq('envio_id', envioId)
  if (error) throw error
  return data ?? []
}

/** Todos os envios ativos (semanais) de uma fase + os itens de cada um — base pra Visão Geral/Fluxos (ver avintIndicadores.js). */
export async function fetchDadosIndicadoresFase(fase) {
  const baseAtiva = await fetchBaseAtiva(fase)
  const envios = await fetchEnvios(fase, { ativo: true })
  const enviosSemanais = envios.filter((e) => e.tipo_envio === 'semanal')

  const idsEnvios = enviosSemanais.map((e) => e.id)
  const itensPorEnvio = new Map()
  if (idsEnvios.length > 0) {
    const data = await selecionarTudoEmLotes(() => supabase.from('avint_envio_itens').select('*').in('envio_id', idsEnvios))
    for (const linha of data) {
      if (!itensPorEnvio.has(linha.envio_id)) itensPorEnvio.set(linha.envio_id, [])
      itensPorEnvio.get(linha.envio_id).push(linha)
    }
  }

  // Baseline: AGORA pode haver vários envios ativos ao mesmo tempo (1 por
  // escopo + data_referencia — ver migration 0032), formando um HISTÓRICO
  // por escopo, não um valor único — mesmo padrão dos envios semanais por
  // empresa (ver item 3 do pedido: "cada baseline vale a partir da sua
  // data; pra datas anteriores, usa o anterior daquele escopo"). Devolve a
  // lista crua de envios+itens; quem decide qual vale pra uma data é
  // construirLinhasDoTempoBaseline (avintIndicadores.js), com a mesma
  // lógica de "último <= data" já usada pros envios semanais.
  const enviosBaseline = envios.filter((e) => e.tipo_envio === 'baseline_qualisolda')
  const itensPorEnvioBaseline = new Map()
  if (faseTemBaseline(fase) && enviosBaseline.length > 0) {
    const idsBaseline = enviosBaseline.map((e) => e.id)
    const data = await selecionarTudoEmLotes(() => supabase.from('avint_envio_itens').select('*').in('envio_id', idsBaseline))
    for (const linha of data) {
      if (!itensPorEnvioBaseline.has(linha.envio_id)) itensPorEnvioBaseline.set(linha.envio_id, [])
      itensPorEnvioBaseline.get(linha.envio_id).push(linha)
    }
  }

  const lancamentosBandejas = await fetchBandejasLancamentos(fase)

  return { baseAtiva, envios: enviosSemanais, itensPorEnvio, enviosBaseline, itensPorEnvioBaseline, lancamentosBandejas }
}

// --- Bandejas (controle manual semanal — item 3 do pedido "Ajuste no
//     casamento dos CRs + Bandejas"/migration 0033) ------------------------

/**
 * Degrada graciosamente (devolve []) enquanto a migration 0033 ainda não
 * foi aplicada — Visão Geral/Fluxos precisam continuar funcionando
 * normalmente ANTES da migration rodar (ver instrução do pedido: "crie a
 * migration, NÃO aplique"); só a sub-aba "Bandejas" fica sem dado até lá.
 */
export async function fetchBandejasLancamentos(fase) {
  try {
    return await selecionarTudoEmLotes(() => supabase.from('avint_bandejas_lancamentos').select('*').eq('fase', fase))
  } catch (err) {
    if (err?.message?.includes('avint_bandejas_lancamentos')) return []
    throw err
  }
}

/**
 * Registra o(s) nível(eis) concluído(s) (acumulado) de 1 ou mais
 * equipamentos com bandejamento, numa data de referência — upsert por
 * (fase, tag, data_referencia): reenvio da MESMA data substitui o valor
 * anterior (mesmo espírito dos outros envios do Avanço Integrado), datas
 * diferentes formam o histórico semanal (ver item 3c do pedido).
 */
export async function lancarNiveisBandeja({ fase, tag, dataReferencia, niveisConcluidos, observacao, usuario }) {
  const { error } = await supabase.from('avint_bandejas_lancamentos').upsert(
    {
      fase,
      tag,
      data_referencia: dataReferencia,
      niveis_concluidos: niveisConcluidos,
      observacao: observacao ?? null,
      criado_por: usuario?.id ?? null,
      criado_por_nome: usuario?.nome ?? usuario?.email ?? null,
    },
    { onConflict: 'fase,tag,data_referencia' },
  )
  if (error) throw error
}

// --- Alertas ------------------------------------------------------------

async function criarAlerta(alerta) {
  const { error } = await supabase.from('avint_alertas').insert(alerta)
  if (error) throw error
}

/**
 * Gera os alertas do item 1.7 (exceto SEM ENVIO, feito à parte em
 * verificarAlertasSemEnvio) pra um envio recém-confirmado: FORA DE ESCOPO
 * e NÃO ENCONTRADO vêm direto das linhas processadas (ver
 * processarLinhasEnvio); MULTI-EMPRESA e REGRESSÃO precisam comparar com
 * os outros envios ativos da mesma fase/data.
 */
async function gerarAlertasDoEnvio({ envio, linhas, fase }) {
  // Monta TODOS os alertas em memória e grava com 1 insert em lote no
  // final — nada de await dentro de loop por item (ver bug corrigido:
  // a versão anterior fazia 1-2 round-trips ao banco POR item/etapa do
  // envio, ~280-560 queries sequenciais pra um envio típico da Fase II,
  // travando a confirmação por dezenas de segundos).
  const alertas = []

  const linhasForaDeEscopo = linhas.filter((l) => l.foraDeEscopo)
  if (linhasForaDeEscopo.length > 0) {
    alertas.push({
      fase,
      tipo: 'fora_escopo',
      data_referencia: envio.data_referencia,
      envio_id: envio.id,
      titulo: `${envio.empresa} reportou avanço fora do escopo esperado`,
      descricao: `${linhasForaDeEscopo.length} item(ns) de material/categoria que não é da empresa.`,
      detalhes: { itens: linhasForaDeEscopo.slice(0, 50).map((l) => ({ nome: l.itemNomeBruto, material: l.material, tipo: l.tipo })) },
    })
  }

  // Linhas exclusivas da Fase I (item 5 do pedido "Ajuste no casamento dos
  // CRs + Bandejas", ex. P-231708/P-231709 — tubulação inox sem
  // contrapartida no MC da Fase II) viram alerta INFORMATIVO separado, não
  // "erro de casamento": são uma exclusão CONHECIDA/esperada (mantém a
  // mesma massa nas 2 fases), não um problema no arquivo ou na base.
  const todasNaoCasadas = linhas.filter((l) => !l.casado)
  const linhasExclusivasFaseI = todasNaoCasadas.filter((l) => ehLinhaExclusivaFaseI(l.itemNomeBruto, l.tipo))
  const linhasNaoCasadas = todasNaoCasadas.filter((l) => !ehLinhaExclusivaFaseI(l.itemNomeBruto, l.tipo))

  if (linhasExclusivasFaseI.length > 0) {
    // Reaproveita o tipo 'nao_encontrado' (a coluna avint_alertas.tipo tem
    // check constraint fechado — ver migration 0030; criar um tipo novo
    // exigiria migration só pra isso) com `detalhes.informativo` marcando
    // que NÃO é erro — ver AvintAlertasPainel.jsx (exibição diferenciada).
    alertas.push({
      fase,
      tipo: 'nao_encontrado',
      data_referencia: envio.data_referencia,
      envio_id: envio.id,
      titulo: `${linhasExclusivasFaseI.length} linha(s) exclusiva(s) da Fase I em ${envio.empresa}`,
      descricao: 'Linhas que só existem no cronograma/memorial da Fase I (sem contrapartida no MC da Fase II) — fora da base de propósito, pra manter a mesma massa nas 2 fases. Não é erro.',
      detalhes: { informativo: true, motivo: 'linha_exclusiva_fase1', itens: linhasExclusivasFaseI.slice(0, 100).map((l) => l.itemNomeBruto) },
    })
  }
  if (linhasNaoCasadas.length > 0) {
    alertas.push({
      fase,
      tipo: 'nao_encontrado',
      data_referencia: envio.data_referencia,
      envio_id: envio.id,
      titulo: `${linhasNaoCasadas.length} item(ns) de ${envio.empresa} não encontrados na base de massas`,
      descricao: 'Itens lidos do arquivo que não casaram com nenhum item da base de massas ativa.',
      detalhes: { itens: linhasNaoCasadas.slice(0, 100).map((l) => l.itemNomeBruto) },
    })
  }

  // MULTI-EMPRESA: estado mais recente (<= data deste envio) de CADA
  // outra empresa da fase, pra cada item+etapa — 1 query de cabeçalho +
  // 1 query de itens (bulk), não por item.
  const { data: outrosEnvios, error } = await supabase
    .from('avint_envios')
    .select('id, empresa, data_referencia')
    .eq('fase', fase)
    .eq('tipo_envio', 'semanal')
    .eq('ativo', true)
    .neq('id', envio.id)
    .lte('data_referencia', envio.data_referencia)
  if (error) throw error

  const idsOutros = outrosEnvios.map((e) => e.id)
  let itensOutros = []
  if (idsOutros.length > 0) {
    itensOutros = await selecionarTudoEmLotes(() =>
      supabase.from('avint_envio_itens').select('envio_id, item_id, etapa, percentual_considerado').in('envio_id', idsOutros).not('item_id', 'is', null),
    )
  }
  const envioPorId = new Map(outrosEnvios.map((e) => [e.id, e]))

  // último (maior data) registro de cada (empresa, item, etapa) entre os
  // "outros" envios — usa o envio mais recente de cada empresa, como pede
  // o item 1.7a. Agrupado por item+etapa (sem o prefixo de empresa) pra
  // consulta O(1) no loop principal, em vez de filtrar o Map inteiro a
  // cada item.
  const ultimoPorItemEtapa = new Map() // `${itemId}|${etapa}` -> Map<empresa, {data_referencia, percentual}>
  for (const linha of itensOutros) {
    const envioRef = envioPorId.get(linha.envio_id)
    if (!envioRef) continue
    const chaveItemEtapa = `${linha.item_id}|${linha.etapa}`
    if (!ultimoPorItemEtapa.has(chaveItemEtapa)) ultimoPorItemEtapa.set(chaveItemEtapa, new Map())
    const porEmpresa = ultimoPorItemEtapa.get(chaveItemEtapa)
    const atual = porEmpresa.get(envioRef.empresa)
    if (!atual || envioRef.data_referencia > atual.data_referencia) {
      porEmpresa.set(envioRef.empresa, { data_referencia: envioRef.data_referencia, percentual: Number(linha.percentual_considerado) || 0 })
    }
  }

  // REGRESSÃO: só precisa do ÚLTIMO envio ANTERIOR desta MESMA empresa —
  // é sempre o mesmo envio pra todo item/etapa deste envio (não muda por
  // item), então busca 1x fora do loop, não por item.
  const { data: envioAnteriorMesmaEmpresa } = await supabase
    .from('avint_envios')
    .select('id, data_referencia')
    .eq('fase', fase)
    .eq('empresa', envio.empresa)
    .eq('tipo_envio', 'semanal')
    .eq('ativo', true)
    .lt('data_referencia', envio.data_referencia)
    .order('data_referencia', { ascending: false })
    .limit(1)
    .maybeSingle()

  const itensAnterioresPorItemEtapa = new Map()
  if (envioAnteriorMesmaEmpresa) {
    const { data: itensAnteriores, error: erroAnteriores } = await supabase
      .from('avint_envio_itens')
      .select('item_id, etapa, percentual_considerado')
      .eq('envio_id', envioAnteriorMesmaEmpresa.id)
      .not('item_id', 'is', null)
    if (erroAnteriores) throw erroAnteriores
    for (const linha of itensAnteriores ?? []) {
      itensAnterioresPorItemEtapa.set(`${linha.item_id}|${linha.etapa}`, Number(linha.percentual_considerado) || 0)
    }
  }

  // Última ocorrência DESTE envio pra cada (item, etapa) — se o arquivo
  // trouxer a mesma line mais de uma vez (ex.: GSE/SB END na Fase I, ver
  // item 1.7a), usa a última lida.
  const desteEnvioPorItemEtapa = new Map()
  for (const linha of linhas) {
    if (!linha.itemId) continue
    desteEnvioPorItemEtapa.set(`${linha.itemId}|${linha.etapa}`, linha)
  }

  for (const [chaveItemEtapa, linha] of desteEnvioPorItemEtapa) {
    const percentualAnterior = itensAnterioresPorItemEtapa.get(chaveItemEtapa)
    if (percentualAnterior !== undefined && ehRegressao(linha.percentualConsiderado, percentualAnterior)) {
      alertas.push({
        fase,
        tipo: 'regressao',
        data_referencia: envio.data_referencia,
        envio_id: envio.id,
        item_chave: linha.itemChaveBruta,
        titulo: `Regressão em "${linha.itemNomeBruto}" (${envio.empresa})`,
        descricao: `${percentualAnterior}% no envio anterior → ${linha.percentualConsiderado.toFixed(1)}% agora.`,
        detalhes: { anterior: percentualAnterior, atual: linha.percentualConsiderado },
      })
    }

    // MULTI-EMPRESA: outras empresas com avanço > 0 no mesmo item/etapa.
    const outrasComAvanco = [...(ultimoPorItemEtapa.get(chaveItemEtapa)?.entries() ?? [])]
      .map(([empresa, v]) => ({ empresa, percentual: v.percentual }))
      .filter((v) => v.percentual > 0)
    if (outrasComAvanco.length > 0 && linha.percentualConsiderado > 0) {
      alertas.push({
        fase,
        tipo: 'multi_empresa',
        data_referencia: envio.data_referencia,
        envio_id: envio.id,
        item_chave: linha.itemChaveBruta,
        titulo: `Mais de uma empresa reportando "${linha.itemNomeBruto}"`,
        descricao: `${envio.empresa}: ${linha.percentualConsiderado.toFixed(1)}% · ${outrasComAvanco.map((o) => `${o.empresa}: ${o.percentual.toFixed(1)}%`).join(' · ')}`,
        detalhes: { empresas: [{ empresa: envio.empresa, percentual: linha.percentualConsiderado }, ...outrasComAvanco] },
      })
    }
  }

  if (alertas.length > 0) await inserirEmLotes('avint_alertas', alertas)
}

/** SEM ENVIO (item 1.7e): empresas esperadas da fase sem nenhum envio ativo exatamente nesta data_referencia. */
export async function verificarAlertasSemEnvio(fase, dataReferencia) {
  const esperadas = empresasDaFase(fase)
  const { data, error } = await supabase
    .from('avint_envios')
    .select('empresa')
    .eq('fase', fase)
    .eq('tipo_envio', 'semanal')
    .eq('ativo', true)
    .eq('data_referencia', dataReferencia)
  if (error) throw error
  const enviaram = new Set((data ?? []).map((e) => e.empresa))
  const faltantes = esperadas.filter((empresa) => !enviaram.has(empresa))
  for (const empresa of faltantes) {
    const { data: existente } = await supabase
      .from('avint_alertas')
      .select('id')
      .eq('fase', fase)
      .eq('tipo', 'sem_envio')
      .eq('data_referencia', dataReferencia)
      .eq('item_chave', empresa)
      .maybeSingle()
    if (existente) continue
    await criarAlerta({
      fase,
      tipo: 'sem_envio',
      data_referencia: dataReferencia,
      item_chave: empresa,
      titulo: `${empresa} sem envio em ${dataReferencia.split('-').reverse().join('/')}`,
      descricao: 'Empresa esperada para esta fase sem envio semanal na data de referência selecionada.',
    })
  }
}

export async function fetchAlertas(fase, { status } = {}) {
  let query = supabase.from('avint_alertas').select('*').eq('fase', fase).order('criado_em', { ascending: false })
  if (status) query = query.eq('status', status)
  const { data, error } = await query
  if (error) throw error
  return data ?? []
}

export async function tratarAlerta(alertaId, observacao, usuario) {
  const { error } = await supabase
    .from('avint_alertas')
    .update({
      status: 'tratado',
      observacao_tratativa: observacao,
      tratado_por: usuario?.id ?? null,
      tratado_por_nome: usuario?.nome ?? usuario?.email ?? null,
      tratado_em: new Date().toISOString(),
    })
    .eq('id', alertaId)
  if (error) throw error
}

// --- Confirmar envio (semanal) -------------------------------------------

/**
 * Grava um envio semanal já processado (ver processarLinhasEnvio em
 * avintRegras.js, chamado pela aba Input antes da prévia) — reenvio da
 * mesma Fase+Empresa+Data substitui o anterior (item 2 do prompt
 * original).
 */
export async function confirmarEnvioSemanal({ fase, empresa, dataReferencia, nomeArquivo, tamanhoBytes, linhas, totais, usuario }) {
  const { data: existente } = await supabase
    .from('avint_envios')
    .select('id')
    .eq('fase', fase)
    .eq('empresa', empresa)
    .eq('data_referencia', dataReferencia)
    .eq('tipo_envio', 'semanal')
    .eq('ativo', true)
    .maybeSingle()

  // Desativa o envio existente ANTES de inserir o novo — a unique index
  // parcial (fase, empresa, data_referencia) WHERE ativo só permite 1 linha
  // ativa por combinação; inserir o novo com ativo=true ENQUANTO o antigo
  // ainda está ativo=true violava essa constraint (bug achado testando
  // reenvio de verdade — toda tentativa de substituir um envio existente
  // falhava com "duplicate key value").
  if (existente) {
    await supabase.from('avint_envios').update({ ativo: false }).eq('id', existente.id)
  }

  const { data: novoEnvio, error } = await supabase
    .from('avint_envios')
    .insert({
      fase,
      tipo_envio: 'semanal',
      empresa,
      data_referencia: dataReferencia,
      nome_arquivo: nomeArquivo,
      tamanho_bytes: tamanhoBytes,
      itens_lidos: totais.itensLidos,
      itens_casados: totais.itensCasados,
      itens_nao_casados: totais.itensNaoCasados,
      massa_realizada_kg: totais.massaRealizadaKg,
      aderencia_percentual: totais.aderenciaPercentual,
      ...usuarioAtual(usuario),
    })
    .select()
    .single()
  if (error) throw error

  if (existente) {
    await supabase.from('avint_envios').update({ substituido_por: novoEnvio.id }).eq('id', existente.id)
  }

  const linhasInsert = linhas.map((l) => ({
    envio_id: novoEnvio.id,
    item_id: l.itemId,
    item_chave_bruta: l.itemChaveBruta,
    // Comentário de escopo (item 1 do pedido "Ajuste no casamento dos CRs +
    // Bandejas", ex. "E-716 – alinhamento e fixação") guardado DENTRO de
    // item_nome_bruto (sem coluna nova no banco) — splitComentarioEscopo
    // recupera os 2 de volta pra exibição (ver construirLinhasDoTempo em
    // avintIndicadores.js).
    item_nome_bruto: l.comentario ? `${l.itemNomeBruto} – ${l.comentario}` : l.itemNomeBruto,
    etapa: l.etapa,
    percentual_reportado: l.percentualReportado,
    percentual_considerado: l.percentualConsiderado,
    percentual_previsto: l.percentualPrevisto,
    massa_etapa_kg: l.massaEtapaKg,
    massa_realizada_kg: l.massaRealizadaKg,
  }))
  await inserirEmLotes('avint_envio_itens', linhasInsert)

  await gerarAlertasDoEnvio({ envio: novoEnvio, linhas, fase })
  await verificarAlertasSemEnvio(fase, dataReferencia)

  return novoEnvio
}

/**
 * "Lançamento manual por item" (aba Input, admin — ver item 3 do pedido
 * "Empresa Citrotec": registrar que o E-720 da Fase I já está 100%
 * montado, sem esperar o cronograma da Citrotec). Gravado como um envio
 * 'semanal' NORMAL da empresa escolhida (reaproveita 100% o pipeline já
 * testado — processarLinhasEnvio/confirmarEnvioSemanal: aparece no
 * histórico, é substituído pelo próximo envio da MESMA empresa+data,
 * gera os mesmos alertas de multi-empresa/regressão/fora-de-escopo, pode
 * ser editado/excluído). A observação vai no próprio `nome_arquivo`
 * (prefixado "Lançamento manual —") — sem coluna nova no banco.
 */
export async function lancarAvancoManual({ fase, empresa, dataReferencia, item, etapa, percentual, observacao, usuario }) {
  const baseAtiva = await fetchBaseAtiva(fase)
  if (!baseAtiva) throw new Error(`A fase "${fase}" não tem Base de massas ativa.`)

  const indiceBase = construirIndiceBase(baseAtiva.itens)
  const etapaEfetiva = item.tipo === 'equipamento' ? 'montagem' : etapa
  const linhasBrutas = [
    { nomeOriginal: item.nome, tipo: item.tipo, material: item.material, grupoSistema: item.grupo_sistema, etapa: etapaEfetiva, percentualReportado: Number(percentual) || 0, percentualPrevisto: null },
  ]
  const { linhas, totais } = processarLinhasEnvio(linhasBrutas, {
    indiceBase,
    pesoFabricacao: baseAtiva.base.peso_fabricacao,
    pesoMontagem: baseAtiva.base.peso_montagem,
    fase,
    empresa,
  })

  return confirmarEnvioSemanal({
    fase,
    empresa,
    dataReferencia,
    nomeArquivo: `Lançamento manual — ${observacao || 'sem observação'}`,
    tamanhoBytes: null,
    linhas,
    totais,
    usuario,
  })
}

export async function editarDataEnvio(envioId, novaData) {
  const { data: envio, error: erroEnvio } = await supabase.from('avint_envios').select('*').eq('id', envioId).single()
  if (erroEnvio) throw erroEnvio

  if (envio.tipo_envio === 'semanal') {
    const { data: colisao } = await supabase
      .from('avint_envios')
      .select('id')
      .eq('fase', envio.fase)
      .eq('empresa', envio.empresa)
      .eq('data_referencia', novaData)
      .eq('tipo_envio', 'semanal')
      .eq('ativo', true)
      .neq('id', envioId)
      .maybeSingle()
    if (colisao) throw new Error('Já existe um envio ativo desta empresa nesta data — exclua ou edite o outro envio primeiro.')
  }

  const { error } = await supabase.from('avint_envios').update({ data_referencia: novaData }).eq('id', envioId)
  if (error) throw error
}

export async function excluirEnvio(envioId) {
  const { error } = await supabase.from('avint_envios').update({ ativo: false }).eq('id', envioId)
  if (error) throw error
}

// --- Baseline QUALISOLDA (item 1.6/2 do prompt original; por escopo ver
//     item 1 do pedido de ajuste — migration 0032) --------------------------

/** Datas de referência disponíveis nos envios antigos da QUALISOLDA (módulo antigo) PARA UM escopo — pro seletor da aba Input (Baseline QUALISOLDA → "Importar das tabelas antigas"). */
export async function fetchDatasQualisoldaAntigas(escopo) {
  const escopoAntigo = ESCOPOS_QUALISOLDA.find((e) => e.chave === escopo)?.escopoAntigo
  let query = supabase.from('avanco_arquivos').select('data_referencia').eq('empresa', 'QUALISOLDA').order('data_referencia', { ascending: false })
  if (escopoAntigo) query = query.eq('escopo', escopoAntigo)
  const { data, error } = await query
  if (error) throw error
  return [...new Set((data ?? []).map((d) => d.data_referencia))]
}

/**
 * Monta o baseline QUALISOLDA de UM escopo a partir do ÚLTIMO envio antigo
 * daquele escopo com data ≤ `dataReferencia` — ver item 1.6/2 do prompt
 * original ("importar do último envio da QUALISOLDA já gravado") e item 1
 * do pedido de ajuste (1 escopo por vez, cada um com sua própria data).
 * Casa cada item antigo com a base de massas ATIVA da Fase I pela chave
 * normalizada (mesmo casarItem de avintRegras.js) e aplica a regra dos 80%
 * nos equipamentos. Devolve também `dataReferenciaReal` (a data do arquivo
 * antigo encontrado, que pode ser ANTERIOR à `dataReferencia` pedida — é
 * essa data real que deve ser gravada em avint_envios, não o corte
 * escolhido na tela).
 */
export async function montarBaselineQualisolda(escopo, dataReferencia, baseItens, fase = 'destilaria_fase_1') {
  const escopoAntigo = ESCOPOS_QUALISOLDA.find((e) => e.chave === escopo)?.escopoAntigo
  if (!escopoAntigo) throw new Error(`Escopo desconhecido: "${escopo}".`)
  // Equipamento fora do escopo ATUAL da QUALISOLDA (ex.: E-720, que passou
  // pro contrato da CITROTEC — ver pedido "Empresa Citrotec") nunca entra
  // no baseline, mesmo que o memorial antigo dela ainda traga o item —
  // ignorado silenciosamente aqui (não é "não encontrado": é exclusão de
  // escopo intencional).
  const escopoQualisolda = escopoEmpresa(fase, 'QUALISOLDA')

  const indiceBase = construirIndiceBase(baseItens.map((i) => ({ id: i.id, nome: i.nome, tipo: i.tipo, massa_kg: i.massa_kg })))
  const usoPorChave = new Map()

  const { data: arquivo } = await supabase
    .from('avanco_arquivos')
    .select('id, data_referencia')
    .eq('empresa', 'QUALISOLDA')
    .eq('escopo', escopoAntigo)
    .lte('data_referencia', dataReferencia)
    .order('data_referencia', { ascending: false })
    .limit(1)
    .maybeSingle()
  if (!arquivo) return { linhas: [], dataReferenciaReal: null }

  const linhas = []
  const { data: itensTubulacao } = await supabase.from('avanco_itens_tubulacao').select('*').eq('arquivo_id', arquivo.id)
  for (const item of itensTubulacao ?? []) {
    const nome = item.isometrico
    const tipo = item.tipo_registro === 'suporte_resumo' ? 'suporte' : 'tubulacao'
    const encontrado = casarItem(indiceBase, nome, tipo, usoPorChave)
    const massaOriginal = Number(item.peso_total) || null
    if (item.tipo_registro === 'suporte_resumo') {
      const montagem = combinarMontagemComPintura(Number(item.percentual_montagem) || 0, Number(item.percentual_pintura) || 0)
      linhas.push({ itemId: encontrado?.id ?? null, nomeOriginal: nome, tipo, etapa: 'fabricacao', percentualReportado: Number(item.percentual_fabricacao) || 0, massaOriginal })
      linhas.push({ itemId: encontrado?.id ?? null, nomeOriginal: nome, tipo, etapa: 'montagem', percentualReportado: montagem, massaOriginal })
    } else {
      linhas.push({ itemId: encontrado?.id ?? null, nomeOriginal: nome, tipo, etapa: 'fabricacao', percentualReportado: Number(item.percentual_fabricacao) || 0, massaOriginal })
      linhas.push({ itemId: encontrado?.id ?? null, nomeOriginal: nome, tipo, etapa: 'montagem', percentualReportado: Number(item.percentual_montagem) || 0, massaOriginal })
    }
  }

  // Tabela antiga (migration 0024) guarda o avanço de equipamento em 3
  // critérios pesados 30/35/35 (içamento/alinhamento/fixação, sem
  // "fechamento" — coluna que só existe nos memoriais mais novos, ver
  // avintQualisoldaBaselineParse.js) — já como CONTRIBUIÇÃO PONDERADA 0–100
  // (ex.: 30 = 100% de içamento). Convertido aqui pro mesmo modelo de 4
  // sub-etapas usado em todo o resto do Avanço Integrado (ver item 2 do
  // pedido "Ajuste no casamento dos CRs + Bandejas"); fechamento fica
  // sempre 0 (nunca existiu nesta fonte).
  const PESOS_ANTIGO = { icamento: 0.3, alinhamento: 0.35, fixacao: 0.35 }
  const { data: itensEquip } = await supabase.from('avanco_itens_equipamento').select('*').eq('arquivo_id', arquivo.id)
  for (const item of itensEquip ?? []) {
    if (escopoQualisolda && !empresaCobreEquipamento(escopoQualisolda, normalizarChave(item.tag, 'equipamento'))) continue
    // TAG duplicada (ex. "E-708"): casa pela massa do próprio registro
    // antigo, não pela ordem de leitura — ver item 5 do pedido de
    // padronização da EAP / comentário em casarItem (avintRegras.js).
    const massaOriginal = Number(item.peso_total) || null
    const encontrado = casarItem(indiceBase, item.tag, 'equipamento', usoPorChave, { massaReferencia: massaOriginal })
    const brutosSubEtapa = {
      icamento: (Number(item.percentual_icamento) || 0) / PESOS_ANTIGO.icamento,
      alinhamento: (Number(item.percentual_alinhamento) || 0) / PESOS_ANTIGO.alinhamento,
      fixacao: (Number(item.percentual_fixacao) || 0) / PESOS_ANTIGO.fixacao,
      fechamento: 0,
    }
    for (const [etapa, percentualReportado] of Object.entries(brutosSubEtapa)) {
      linhas.push({
        itemId: encontrado?.id ?? null,
        nomeOriginal: item.tag,
        tipo: 'equipamento',
        etapa,
        percentualReportado: Math.min(100, Math.max(0, percentualReportado)),
        massaOriginal,
      })
    }
  }

  return {
    // Regra dos 80% NÃO entra aqui pra equipamento (ver item 2 do pedido
    // "Ajuste no casamento dos CRs + Bandejas") — só sobre a soma ponderada
    // das 4 sub-etapas, em calcularSnapshot (avintIndicadores.js); pra
    // tubulação/suporte é clamp simples mesmo, igual sempre foi.
    linhas: linhas.map((l) => ({ ...l, percentualConsiderado: Math.min(100, Math.max(0, Number(l.percentualReportado) || 0)) })),
    dataReferenciaReal: arquivo.data_referencia,
  }
}

/**
 * Grava o Baseline QUALISOLDA de UM escopo — reenvio da MESMA data do
 * MESMO escopo substitui (soft-delete, mesmo padrão de
 * confirmarEnvioSemanal); data DIFERENTE do mesmo escopo é só mais um
 * ponto no histórico daquele escopo (ver migration 0032/item 3 do pedido
 * de ajuste: "cada baseline vale a partir da sua data de referência").
 */
export async function confirmarBaselineQualisolda({ fase, escopo, dataReferencia, linhas, usuario, nomeArquivo }) {
  const { data: existente } = await supabase
    .from('avint_envios')
    .select('id')
    .eq('fase', fase)
    .eq('tipo_envio', 'baseline_qualisolda')
    .eq('escopo', escopo)
    .eq('data_referencia', dataReferencia)
    .eq('ativo', true)
    .maybeSingle()

  // Mesma correção de confirmarEnvioSemanal: desativa o baseline existente
  // (mesmo escopo+data) ANTES de inserir o novo (unique index parcial só
  // permite 1 ativo por fase+escopo+data_referencia).
  if (existente) {
    await supabase.from('avint_envios').update({ ativo: false }).eq('id', existente.id)
  }

  const casados = linhas.filter((l) => l.itemId).length
  const { data: novoEnvio, error } = await supabase
    .from('avint_envios')
    .insert({
      fase,
      tipo_envio: 'baseline_qualisolda',
      escopo,
      empresa: 'QUALISOLDA',
      data_referencia: dataReferencia,
      nome_arquivo: nomeArquivo ?? `Baseline QUALISOLDA — ${ESCOPOS_QUALISOLDA.find((e) => e.chave === escopo)?.titulo ?? escopo} (${dataReferencia})`,
      itens_lidos: linhas.length,
      itens_casados: casados,
      itens_nao_casados: linhas.length - casados,
      aderencia_percentual: linhas.length > 0 ? (casados / linhas.length) * 100 : 0,
      ...usuarioAtual(usuario),
    })
    .select()
    .single()
  if (error) throw error

  if (existente) {
    await supabase.from('avint_envios').update({ substituido_por: novoEnvio.id }).eq('id', existente.id)
  }

  await inserirEmLotes(
    'avint_envio_itens',
    linhas.map((l) => ({
      envio_id: novoEnvio.id,
      item_id: l.itemId,
      item_chave_bruta: l.nomeOriginal,
      item_nome_bruto: l.nomeOriginal,
      etapa: l.etapa,
      percentual_reportado: l.percentualReportado,
      percentual_considerado: l.percentualConsiderado,
    })),
  )

  // Item do baseline que não casou com a base de massas ativa vira alerta
  // "não encontrado" (mesmo tipo já usado pro avanço semanal, ver
  // gerarAlertasDoEnvio) — ver item "c" do pedido "Fase I = Fase II": "o
  // que não casar... vira alerta". Conta 1x por item antigo, não por etapa
  // (tubulação/suporte têm 2 linhas — fabricação+montagem — com o mesmo
  // nomeOriginal/itemId; equipamento só tem 1).
  const naoCasados = linhas.filter((l) => !l.itemId && (l.etapa === 'fabricacao' || l.tipo === 'equipamento'))
  if (naoCasados.length > 0) {
    await criarAlerta({
      fase,
      tipo: 'nao_encontrado',
      data_referencia: dataReferencia,
      titulo: `${naoCasados.length} item(ns) do baseline QUALISOLDA (${tituloEscopoQualisolda(escopo)}) não encontrados na base de massas`,
      descricao: 'Itens do baseline QUALISOLDA que não casaram com a base de massas ativa — ignorados do avanço herdado.',
      detalhes: { itens: naoCasados.slice(0, 100).map((l) => ({ nome: l.nomeOriginal, tipo: l.tipo, massa: l.massaOriginal, percentual: l.percentualReportado })) },
    })
  }

  return novoEnvio
}

// --- Fase I espelha a Fase II (áreas gêmeas — ver pedido "Fase I = Fase
//     II" e AREAS_GEMEAS/avintConfig.js) -----------------------------------

/**
 * Gera uma NOVA revisão da base de massas de `fase` copiando item por item
 * a base ATIVA da fase espelhada (ver configAreaGemea) — mesma massa,
 * material, faixa, categoria Torre/Demais; só o NOME muda (código de área
 * traduzido). Vale pra tubulação E equipamento (ver "ajustes do
 * espelhamento" — TAGs tipo "TK-2408002" também têm código de área embutido
 * e precisam virar "TK-2308002" na Fase I; traduzirCodigoArea não altera
 * nada em TAGs sem esse padrão, tipo "E-720"/"LG-514", então aplicar em
 * TODO item é seguro). Rótulo de suporte ("Suportes (Inox)") também passa
 * pela função sem efeito (não tem dígitos nesse formato). Não apaga a
 * revisão anterior (mesmo padrão de importarBaseMassas: histórico de
 * avanços preservado).
 */
export async function espelharBaseDeAreaGemea(fase, usuario) {
  const config = configAreaGemea(fase)
  if (!config) throw new Error(`A fase "${fase}" não tem área gêmea configurada (ver AREAS_GEMEAS em avintConfig.js).`)

  const baseOrigem = await fetchBaseAtiva(config.faseEspelhada)
  if (!baseOrigem) throw new Error(`A fase espelhada (${tituloFase(config.faseEspelhada)}) ainda não tem Base de massas ativa.`)

  const itensTraduzidos = baseOrigem.itens.map((item) => ({
    nome: traduzirCodigoArea(item.nome, config.codigoAreaEspelhada, config.codigoArea),
    tipo: item.tipo,
    material: item.material,
    diametro: item.diametro,
    faixa: item.faixa,
    categoriaEquipamento: item.categoria_equipamento,
    grupoSistema: item.grupo_sistema,
    massaKg: item.massa_kg,
  }))

  return importarBaseMassas({
    fase,
    origem: `Espelho da ${tituloFase(config.faseEspelhada)} (revisão ${baseOrigem.base.revisao})`,
    itens: itensTraduzidos,
    usuario,
  })
}

/**
 * Quantos itens da base ATIVA de `fase` têm pelo menos 1 ponto de
 * baseline QUALISOLDA ativo casado (qualquer escopo) — pro relatório "itens
 * sem avanço herdado da QUALISOLDA" (ver item "me mostre" do pedido "Fase
 * I = Fase II"). Chamar DEPOIS de recalcular/reenviar os baselines sobre a
 * base nova (ver espelharBaseDeAreaGemea) — baseline antigo ainda
 * apontando pra uma revisão anterior não conta (item_id não existe mais na
 * base ativa).
 */
export async function itensSemBaselineQualisolda(fase) {
  const baseAtiva = await fetchBaseAtiva(fase)
  if (!baseAtiva) return []
  const idsBase = new Set(baseAtiva.itens.map((i) => i.id))

  const { data: envios } = await supabase
    .from('avint_envios')
    .select('id')
    .eq('fase', fase)
    .eq('tipo_envio', 'baseline_qualisolda')
    .eq('ativo', true)
  const idsEnvios = (envios ?? []).map((e) => e.id)
  if (idsEnvios.length === 0) return baseAtiva.itens.map((i) => ({ nome: i.nome, tipo: i.tipo, massa: i.massa_kg }))

  const itensCasados = await selecionarTudoEmLotes(() => supabase.from('avint_envio_itens').select('item_id').in('envio_id', idsEnvios).not('item_id', 'is', null))
  const idsComBaseline = new Set(itensCasados.map((l) => l.item_id).filter((id) => idsBase.has(id)))

  return baseAtiva.itens.filter((i) => !idsComBaseline.has(i.id)).map((i) => ({ nome: i.nome, tipo: i.tipo, massa: i.massa_kg }))
}
