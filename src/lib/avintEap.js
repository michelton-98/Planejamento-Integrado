// EAP (Estrutura Analítica de Projeto) padrão da aba Fluxos do Avanço
// Integrado — mesma árvore pra Fase I e Fase II, igual ao CR da SB END de
// INOX E EQUIPAMENTOS da Fase II (fonte da verdade). Arquivo PURO (sem
// Supabase, sem React): só classificação de item -> família/sistema da EAP.
//
// A Fase II casa por DADOS (avintEapFaseIIDados.json, extraído 1x dos 2
// CRs de referência da SB END — ver tmp-referencia/avanco-integrado/,
// fora do Git): não há coluna nova no banco nem migration — a família de
// cada TAG/linha da Fase II já é 100% determinística a partir do nome do
// item (verificado contra os memoriais da SB END: 152/152 equipamentos,
// 358/358 linhas de inox, 278/278 linhas de carbono casaram). Pra Fase I,
// que não tem XML próprio, casamos a TAG do equipamento com a mesma tabela
// da Fase II (SB END reaproveita a numeração) e caímos num fallback por
// prefixo/descrição só quando não casa (ver item 2 do pedido original).
import eapFaseIIDados from './avintEapFaseIIDados.json'
import { configAreaGemea, ehItemBandeja, ehItemTorreDividida, tagBaseItemDividido, traduzirCodigoArea } from './avintConfig'

/**
 * Sufixo " (Torre)"/" (Bandejas)" pro tagExibicao de um item dividido (ver
 * item 1 do pedido "Correções no Avanço Integrado": T-507A/B/T-533 casam
 * pela TAG BASE com a EAP padrão da SB END — ficam na MESMA família/
 * subgrupo da torre original — mas precisam de algo que distinga as 2
 * linhas na árvore, já que o tagExibicao da EAP (ex. "T-507 A*") é
 * IDÊNTICO pras duas metades.
 */
function comSufixoDivisao(tagExibicao, nomeOriginal) {
  if (ehItemTorreDividida(nomeOriginal)) return `${tagExibicao} (Torre)`
  if (ehItemBandeja(nomeOriginal)) return `${tagExibicao} (Bandejas)`
  return tagExibicao
}

const REGEX_ACENTOS_NFD = /[̀-ͯ]/g

function normalizarTexto(texto) {
  return (texto ?? '')
    .toString()
    .normalize('NFD')
    .replace(REGEX_ACENTOS_NFD, '')
    .toUpperCase()
    .replace(/["″'']/g, '')
    .trim()
    .replace(/\s+/g, ' ')
}

/** Mesma normalização usada na extração do XML (ver scripts de apoio, fora do Git) — chave exata pra casar TAG/linha da Fase II (nunca muda: é a própria tag/linha da SB END). */
function chaveTagEstrita(nome) {
  return normalizarTexto(nome).replace(/\*/g, '').replace(/\s+/g, '')
}
function chaveLinhaEstrita(nome) {
  return normalizarTexto(nome)
}

/** Casamento de TAG Fase I <-> Fase II (item 2.a do pedido): ignora maiúsc./minúsc., espaços, asterisco E hífen — "T-507 A*" = "T-507A" = "T507A". Só usada pra achar a família; a chave_normalizada do banco (avintConfig.js) continua intacta. */
function chaveTagFamilia(nome) {
  return chaveTagEstrita(nome).replace(/-/g, '')
}

const EQUIP_FASE_II_POR_CHAVE_FAMILIA = new Map()
for (const [chave, info] of Object.entries(eapFaseIIDados.inox.equipamentos)) {
  EQUIP_FASE_II_POR_CHAVE_FAMILIA.set(chave.replace(/-/g, ''), info)
}

// --- EAP padrão: códigos/títulos/ordem (igual ao CR da SB END) ----------

export const EAP_EQUIPAMENTOS = [
  { codigo: '2.1', chave: 'COLUNAS', titulo: 'Colunas', subgrupos: [{ codigo: '2.1.16', chave: 'TORRES COM BANDEJAS', titulo: 'Torres com bandejas' }] },
  { codigo: '2.2', chave: 'PENEIRA MOLECULAR (MOLS)', titulo: 'Peneira molecular (MOLs)' },
  { codigo: '2.3', chave: 'VENTILADOR', titulo: 'Ventilador' },
  { codigo: '2.4', chave: 'VASO DE PRESSÃO', titulo: 'Vaso de pressão', subgrupos: [{ codigo: '2.4.5', chave: 'COM BANDEJAMENTO', titulo: 'Com bandejamento' }] },
  { codigo: '2.5', chave: 'SEPARADOR', titulo: 'Separador' },
  { codigo: '2.6', chave: 'TROCADORES DE CALOR', titulo: 'Trocadores de calor', subgrupos: [{ codigo: '2.6.33', chave: 'COM BANDEJAMENTO', titulo: 'Com bandejamento' }] },
  { codigo: '2.7', chave: 'FILTRO', titulo: 'Filtro' },
  { codigo: '2.8', chave: 'VISOR DE NÍVEL', titulo: 'Visor de nível' },
  { codigo: '2.9', chave: 'BOMBAS', titulo: 'Bombas' },
  { codigo: '2.10', chave: 'TANQUES', titulo: 'Tanques', subgrupos: [{ codigo: '2.10.20', chave: 'COM BANDEJAMENTO', titulo: 'Com bandejamento' }] },
]
// Grupo-escape (não existe na numeração da SB END) — só aparece quando tem
// item de verdade (ver item 4 do pedido: "mostre todos os grupos, mesmo
// vazios" vale pra EAP padrão; este NÃO é EAP padrão, é overflow).
export const EAP_EQUIPAMENTOS_CODIGO_EXTRA = { codigo: '2.11', titulo: 'A classificar' }

export const EAP_TUBULACAO_SISTEMAS = {
  inox: [
    { codigo: '1', chave: 'AMOSTRA / ÁCIDO / ALÍVIO', titulo: 'Amostra / Ácido / Alívio' },
    { codigo: '2', chave: 'VAPOR', titulo: 'Vapor' },
    { codigo: '3', chave: 'DRENOS / EQUIPAMENTOS', titulo: 'Drenos / Equipamentos' },
    { codigo: '4', chave: 'ÁGUA DE PROCESSO (POTÁVEL)', titulo: 'Água de processo (potável)' },
    { codigo: '5', chave: 'VAPOR CONDENSADO', titulo: 'Vapor condensado' },
    { codigo: '6', chave: 'PROCESSO', titulo: 'Processo' },
    { codigo: '7', chave: 'SOLUÇÃO CÁUSTICA', titulo: 'Solução cáustica' },
    { codigo: '8', chave: 'VENT EQUIPAMENTOS', titulo: 'Vent equipamentos' },
  ],
  carbono: [
    { codigo: '1', chave: 'PROCESSO', titulo: 'Processo' },
    { codigo: '2', chave: 'CONDENSADO', titulo: 'Condensado' },
    { codigo: '3', chave: 'VAPOR', titulo: 'Vapor' },
    { codigo: '4', chave: 'ÁGUAS', titulo: 'Águas' },
    { codigo: '5', chave: 'PERIFÉRICOS / EQUIPAMENTOS', titulo: 'Periféricos / Equipamentos' },
  ],
}
export const TUBULACAO_MATERIAL_CODIGO = { inox: '1', carbono: '2' }
export const TUBULACAO_MATERIAL_TITULO = { inox: 'Inox', carbono: 'Carbono' }
export const TUBULACAO_SISTEMA_CODIGO_EXTRA = { codigo: '9', titulo: 'Outros' }

export const EAP_SUPORTES = [
  { material: 'inox', titulo: 'Suportes (Inox)' },
  { material: 'carbono', titulo: 'Suportes (Carbono)' },
]

// --- Fase II: classificação por dados extraídos do XML da SB END --------

export function classificarEquipamentoFaseII(item) {
  // Item dividido Torre/Bandejas (ver item 1 do pedido "Correções no
  // Avanço Integrado + Bandejas"): casa pela TAG BASE (sem o sufixo " –
  // Torre"/" – Bandejas"), senão cai no fallback "A classificar" — a EAP
  // padrão da SB END não conhece esse sufixo, só a TAG do equipamento.
  const tagBase = tagBaseItemDividido(item.nome) ?? item.nome
  const info = eapFaseIIDados.inox.equipamentos[chaveTagEstrita(tagBase)]
  if (info) return { familia: info.familia, subgrupo: info.subgrupo, tagExibicao: comSufixoDivisao(info.tagExibicao, item.nome), origem: 'xml' }
  return { familia: EAP_EQUIPAMENTOS_CODIGO_EXTRA.titulo, subgrupo: null, tagExibicao: item.nome, origem: 'sem-correspondencia' }
}

export function classificarTubulacaoFaseII(item) {
  const mapa = eapFaseIIDados[item.material]?.tubulacao ?? {}
  const sistema = mapa[chaveLinhaEstrita(item.nome)]
  if (sistema) return { sistema, origem: 'xml' }
  return { sistema: TUBULACAO_SISTEMA_CODIGO_EXTRA.titulo, origem: 'sem-correspondencia' }
}

// --- Fase I: casamento de TAG com a Fase II + fallback -------------------

/** Prefixo (primeiros caracteres não-dígito, antes de hífen/número) do fluido/sistema, lido do início da LINE NUMBER já sem o diâmetro — ex.: "16 P-05143-..." -> "P"; "4 LPS-07042-..." -> "LPS". */
const REGEX_PREFIXO_DIAMETRO = /^(\d+\s+\d+\/\d+|\d+\/\d+|\d+(?:[.,]\d+)?)\s*["″]?\s*/
export function extrairPrefixoFluido(nome) {
  const semDiametro = normalizarTexto(nome).replace(REGEX_PREFIXO_DIAMETRO, '')
  const match = semDiametro.match(/^([A-ZÀ-Ú]+)/)
  return match ? match[1] : null
}

// Tabelas (material, prefixo) -> sistema — EXTRAÍDAS automaticamente dos
// 2 CRs de referência da SB END (358 linhas inox / 278 linhas carbono),
// contando o sistema mais frequente de cada prefixo (ver item 2 do pedido:
// "confirme essas regras extraindo do XML"; "se o XML discordar, vale o
// XML"). Única diferença encontrada vs. a lista manual do pedido original:
// no CARBONO, o prefixo "C" não é 100% CONDENSADO — no CR de referência são
// 41 linhas "C-..." em CONDENSADO e 4 em VAPOR (retornos de condensado de
// vapor, classificados pela SB END dentro do sistema de Vapor). Fica valendo
// o majoritário (CONDENSADO); os outros 4 casos raros não são
// distinguíveis só pelo prefixo — ver "Decisões tomadas" no resumo.
export const FASE_I_PREFIXO_SISTEMA = {
  inox: {
    A: 'AMOSTRA / ÁCIDO / ALÍVIO',
    ACIDO: 'AMOSTRA / ÁCIDO / ALÍVIO',
    ALIVIO: 'AMOSTRA / ÁCIDO / ALÍVIO',
    AMOSTRA: 'AMOSTRA / ÁCIDO / ALÍVIO',
    HPS: 'VAPOR',
    LPS: 'VAPOR',
    PSV: 'VAPOR',
    DRENO: 'DRENOS / EQUIPAMENTOS',
    PURGA: 'DRENOS / EQUIPAMENTOS',
    W: 'ÁGUA DE PROCESSO (POTÁVEL)',
    C: 'VAPOR CONDENSADO',
    P: 'PROCESSO',
    CA: 'SOLUÇÃO CÁUSTICA',
    VENT: 'VENT EQUIPAMENTOS',
  },
  carbono: {
    P: 'PROCESSO',
    C: 'CONDENSADO',
    HPS: 'VAPOR',
    LPS: 'VAPOR',
    CTW: 'ÁGUAS',
    CW: 'ÁGUAS',
    W: 'ÁGUAS',
    EF: 'ÁGUAS',
    PSV: 'PERIFÉRICOS / EQUIPAMENTOS',
    DRENO: 'PERIFÉRICOS / EQUIPAMENTOS',
    PURGA: 'PERIFÉRICOS / EQUIPAMENTOS',
    VENT: 'PERIFÉRICOS / EQUIPAMENTOS',
    AMOSTRA: 'PERIFÉRICOS / EQUIPAMENTOS',
  },
}
// Prefixos que são, na verdade, a TAG de um equipamento vizinho (D-, E-,
// T-...) — contam como "VENT EQUIPAMENTOS" no inox (ver item 2 do pedido).
// Resolvido à parte (não dá pra listar toda TAG de equipamento aqui): se o
// prefixo não bateu em nenhuma regra acima E tem o formato de TAG
// (1-2 letras + número), cai em VENT EQUIPAMENTOS no inox antes de ir pra
// "OUTROS".
const REGEX_PREFIXO_TAG_EQUIPAMENTO = /^[A-Z]{1,3}$/

/**
 * Fase I agora é um ESPELHO da base ativa da Fase II (ver pedido "Fase I =
 * Fase II"/avintData.js:espelharBaseDeAreaGemea): a linha já nasce com o
 * nome da Fase II traduzido pro código de área da Fase I (23xx), então dá
 * pra "destraduzir" e casar pela MESMA tabela exata da Fase II — 100%
 * determinístico, sem fallback nenhum (nada cai em "Outros"). Só recorre
 * ao fallback por prefixo/descrição se a fase não tiver área gêmea
 * cadastrada (`configAreaGemea`) ou, por algum motivo, a linha espelhada
 * não bater (defensivo — não deveria acontecer numa base 100% espelhada).
 */
export function classificarTubulacaoFaseI(item, fase = 'destilaria_fase_1') {
  const areaGemea = configAreaGemea(fase)
  if (areaGemea) {
    const nomeEspelhado = traduzirCodigoArea(item.nome, areaGemea.codigoArea, areaGemea.codigoAreaEspelhada)
    const mapa = eapFaseIIDados[item.material]?.tubulacao ?? {}
    const sistema = mapa[chaveLinhaEstrita(nomeEspelhado)]
    if (sistema) return { sistema, origem: 'espelho' }
  }

  const prefixo = extrairPrefixoFluido(item.nome)
  let sistema = prefixo ? FASE_I_PREFIXO_SISTEMA[item.material]?.[prefixo] : null
  if (!sistema && item.material === 'inox' && prefixo && REGEX_PREFIXO_TAG_EQUIPAMENTO.test(prefixo)) {
    sistema = 'VENT EQUIPAMENTOS'
  }
  return { sistema: sistema ?? TUBULACAO_SISTEMA_CODIGO_EXTRA.titulo, prefixo, origem: sistema ? 'prefixo' : 'sem-regra' }
}

// Fallback de EQUIPAMENTO por prefixo da TAG (item 2.b do pedido) — só usado
// quando a TAG não casou com a Fase II.
const PREFIXO_EQUIPAMENTO_FASE_I = [
  { prefixo: 'P-', familia: 'BOMBAS' },
  { prefixo: 'E-', familia: 'TROCADORES DE CALOR' },
  { prefixo: 'LG-', familia: 'VISOR DE NÍVEL' },
  { prefixo: 'MOL-', familia: 'PENEIRA MOLECULAR (MOLS)' },
  { prefixo: 'FTD-', familia: 'FILTRO' },
  { prefixo: 'B-', familia: 'VENTILADOR' },
  { prefixo: 'SI-', familia: 'TANQUES' },
  { prefixo: 'TK-', familia: 'TANQUES' },
]

// Fallback por PALAVRA na descrição (coluna "tipo de equipamento" do
// memorial, ver grupo_sistema) — cobre tanto o "D-/T- pela descrição" do
// item 2.b do pedido quanto TAGs que não seguem nenhum prefixo conhecido
// (ex.: achado testando a base real: "SC-003A".."E", descritos como
// "Resfriador", são trocador de calor; "FT-D-2108", descrito "Filtro",
// tem um hífen a mais que o prefixo "FTD-" não cobre — por isso a
// descrição entra como 2ª tentativa antes de "A classificar").
const DESCRICAO_PALAVRA_FAMILIA = [
  { palavras: ['VASO DE PRESSAO'], familia: 'VASO DE PRESSÃO' },
  { palavras: ['RESFRIADOR', 'TROCADOR'], familia: 'TROCADORES DE CALOR' },
  { palavras: ['TANQUE'], familia: 'TANQUES' },
  { palavras: ['SEPARADOR'], familia: 'SEPARADOR' },
  { palavras: ['COLUNA', 'TORRE'], familia: 'COLUNAS' },
  { palavras: ['FILTRO'], familia: 'FILTRO' },
  { palavras: ['VENTILADOR'], familia: 'VENTILADOR' },
  { palavras: ['PENEIRA'], familia: 'PENEIRA MOLECULAR (MOLS)' },
  { palavras: ['VISOR'], familia: 'VISOR DE NÍVEL' },
  { palavras: ['BOMBA'], familia: 'BOMBAS' },
]
function classificarPorDescricao(descricaoNorm) {
  const encontrada = DESCRICAO_PALAVRA_FAMILIA.find((d) => d.palavras.some((p) => descricaoNorm.includes(p)))
  return encontrada?.familia ?? null
}

export function classificarEquipamentoFaseI(item, fase = 'destilaria_fase_1') {
  // Item dividido Torre/Bandejas (ver item 1 do pedido "Correções no
  // Avanço Integrado + Bandejas"): casa pela TAG BASE (sem o sufixo " –
  // Torre"/" – Bandejas") — a EAP/espelhamento não conhecem esse sufixo.
  const tagBase = tagBaseItemDividido(item.nome) ?? item.nome

  // TAGs com código de área embutido (ex.: "TK-2308002") precisam
  // "destraduzir" pra bater com a TAG da Fase II ("TK-2408002") antes de
  // comparar — mesma lógica de classificarTubulacaoFaseI. traduzirCodigoArea
  // é inofensivo em TAGs sem esse padrão (ex.: "E-720", "LG-514"), então dá
  // pra aplicar incondicionalmente (ver pedido "ajustes do espelhamento").
  const areaGemea = configAreaGemea(fase)
  const nomeParaComparar = areaGemea ? traduzirCodigoArea(tagBase, areaGemea.codigoArea, areaGemea.codigoAreaEspelhada) : tagBase
  const chaveFamilia = chaveTagFamilia(nomeParaComparar)
  const match = EQUIP_FASE_II_POR_CHAVE_FAMILIA.get(chaveFamilia)
  if (match) return { familia: match.familia, subgrupo: match.subgrupo, tagExibicao: comSufixoDivisao(match.tagExibicao, item.nome), origem: 'tag' }

  // Prefixo comparado SEM hífen (ver chaveTagFamilia) — a base real tem
  // variação de grafia (ex.: "FT-D-2108" pro mesmo prefixo "FTD-").
  const prefixoEntry = PREFIXO_EQUIPAMENTO_FASE_I.find((p) => chaveFamilia.startsWith(p.prefixo.replace(/-/g, '')))
  const descNorm = normalizarTexto(item.grupo_sistema ?? '')
  let familia = prefixoEntry?.familia ?? classificarPorDescricao(descNorm)
  if (!familia) return { familia: EAP_EQUIPAMENTOS_CODIGO_EXTRA.titulo, subgrupo: null, tagExibicao: item.nome, origem: 'sem-regra' }

  const temBandeja = descNorm.includes('BANDEJA')
  const subgrupo = temBandeja ? (familia === 'COLUNAS' ? 'TORRES COM BANDEJAS' : 'COM BANDEJAMENTO') : null
  return { familia, subgrupo, tagExibicao: comSufixoDivisao(tagBase, item.nome), origem: prefixoEntry ? 'prefixo' : 'descricao' }
}

// --- TAG duplicada (item 5 do pedido) -------------------------------------

/**
 * Acha TAGs de equipamento repetidas DENTRO de uma mesma base (ex.: "E-708"
 * na Fase I = Evaporador-torre 110,5t + Plataforma 5,3t) e devolve, por
 * item.id, como exibir/casar cada ocorrência — maior massa fica com a TAG
 * "oficial" (casa normalmente com a Fase II/outras empresas); as demais
 * ganham uma TAG de exibição sufixada e NÃO tentam casar com a família da
 * Fase II pela TAG (ela pertence por acaso à TAG da maior, não à família
 * real do item menor — ex.: a Plataforma do E-708 não é um trocador de
 * calor só porque "E-708" é). Puramente de exibição/classificação: não
 * mexe em massa_kg nem grava nada no banco (ver item 5: "a massa de cada
 * item e os totais não podem mudar").
 */
export function resolverDuplicatasEquipamento(itensEquipamento) {
  const porChave = new Map()
  for (const item of itensEquipamento) {
    if (!porChave.has(item.chave_normalizada)) porChave.set(item.chave_normalizada, [])
    porChave.get(item.chave_normalizada).push(item)
  }

  const overrides = new Map()
  for (const grupo of porChave.values()) {
    if (grupo.length <= 1) continue
    const ordenado = [...grupo].sort((a, b) => (b.massa_kg ?? 0) - (a.massa_kg ?? 0))
    for (let i = 1; i < ordenado.length; i++) {
      const item = ordenado[i]
      const descNorm = normalizarTexto(item.grupo_sistema ?? '')
      const sufixo = descNorm.includes('PLATAFORMA') ? '-PLAT' : `-${i + 1}`
      overrides.set(item.id, { tagExibicaoForcada: `${item.nome}${sufixo}`, ignorarMatchFaseII: true })
    }
  }
  return overrides
}

// --- Entradas únicas usadas pela árvore da aba Fluxos (AvintFluxos.jsx) --

export function classificarEquipamento(fase, item, overrideDuplicata) {
  if (overrideDuplicata?.ignorarMatchFaseII) {
    return { familia: EAP_EQUIPAMENTOS_CODIGO_EXTRA.titulo, subgrupo: null, tagExibicao: overrideDuplicata.tagExibicaoForcada, origem: 'duplicata' }
  }
  const base = fase === 'destilaria_fase_2' ? classificarEquipamentoFaseII(item) : classificarEquipamentoFaseI(item, fase)
  return overrideDuplicata?.tagExibicaoForcada ? { ...base, tagExibicao: overrideDuplicata.tagExibicaoForcada } : base
}

export function classificarTubulacao(fase, item) {
  return fase === 'destilaria_fase_2' ? classificarTubulacaoFaseII(item) : classificarTubulacaoFaseI(item, fase)
}
