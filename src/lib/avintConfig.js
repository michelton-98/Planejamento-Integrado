// Catálogo da ferramenta NOVA "Avanço Integrado" (Destilarias) — fases ->
// empresas -> material/categoria esperada (escopo), mesmo espírito de
// AVANCO_CONFIG em avancoIntegradoConfig.js (módulo antigo, ver prompt
// original item 0): lista pequena, muda com frequência (fase nova, empresa
// nova), fica só aqui — sem tabela/migration dedicada — pra crescer sem
// atrito. Modelado de forma genérica: uma área nova (ex. Extração de Óleo)
// só precisa de uma entrada nova em FASES_AVINT + AVINT_ESCOPO_EMPRESAS.

// Reaproveita a MESMA chave de ferramenta 'avanco_integrado' do módulo
// antigo (ver temAcessoFerramenta em ferramentas.jsx) — o card antigo foi
// removido da navegação, então a chave está livre; reaproveitá-la evita
// pedir pro admin reconfigurar "Personalizar Acesso" do zero.
export const FERRAMENTA_CHAVE = 'avanco_integrado'

export const FASES_AVINT = [
  { chave: 'destilaria_fase_1', titulo: 'Destilaria Fase I' },
  { chave: 'destilaria_fase_2', titulo: 'Destilaria Fase II' },
]

export function tituloFase(chave) {
  return FASES_AVINT.find((f) => f.chave === chave)?.titulo || chave
}

// Escopos do Baseline QUALISOLDA (Fase I) — cada um com seu próprio
// memorial de cálculo e sua própria data de referência (ver migration
// 0032: 1 baseline ativo por fase+escopo, não mais 1 por fase inteira).
// `escopoAntigo`: nome usado nas tabelas do módulo ANTIGO (avanco_arquivos.
// escopo) — só pra "importar do último envio já gravado" continuar
// funcionando por escopo.
export const ESCOPOS_QUALISOLDA = [
  { chave: 'carbono', titulo: 'Interligação de Carbono', escopoAntigo: 'Interligação de Carbono' },
  { chave: 'inox_equipamentos', titulo: 'Interligação de Inox e Equipamentos', escopoAntigo: 'Interligação de Inox e Equipamentos' },
]

export function tituloEscopoQualisolda(chave) {
  return ESCOPOS_QUALISOLDA.find((e) => e.chave === chave)?.titulo || chave
}

/**
 * Combina o % de Montagem com o % de Pintura de um item QUALISOLDA numa
 * única "montagem" (etapa do Avanço Integrado só tem Fabricação/Montagem —
 * ver item 1.3) — pesos fixos 0.65 montagem / 0.05 pintura (dentro dos
 * 0.70 que sobram do 0.30 de Fabricação), mesma proporção usada desde o
 * módulo antigo (ver PESO_FABRICACAO/PESO_MONTAGEM/PESO_PINTURA em
 * qualisoldaXlsxParse.js) — deliberadamente NÃO lida do memorial (os pesos
 * internos mudam de revisão pra revisão — ver "Decisões tomadas" do
 * resumo; usar sempre a MESMA proporção aqui mantém o baseline comparável
 * entre uploads diferentes). `percentualPintura` ausente (null/undefined)
 * = escopo sem pintura própria (ex.: tubulação Inox) — devolve o % de
 * Montagem sem ajuste nenhum.
 */
export function combinarMontagemComPintura(percentualMontagem, percentualPintura) {
  if (percentualPintura === null || percentualPintura === undefined) return percentualMontagem ?? 0
  const mont = percentualMontagem ?? 0
  const pint = percentualPintura ?? 0
  return (mont * 0.65 + pint * 0.05) / 0.7
}

// Escopo esperado por empresa, dentro de cada fase — usado pro dropdown de
// Empresa (filtrado pela fase) e pro alerta FORA DE ESCOPO (empresa
// reportando avanço em material/categoria que não é dela). `materiais`:
// subconjunto de ('carbono','inox'); `equipamentos`:
//   - `false`  → não cobre equipamento nenhum
//   - `true`   → cobre TODOS os equipamentos
//   - `{ exceto: ['TAG', ...] }` → cobre todos MENOS as TAGs listadas
//   - `{ apenas: ['TAG', ...] }` → cobre SÓ as TAGs listadas
// (ver empresaCobreEquipamento). QUALISOLDA entra só como 'baseline' (não
// envia avanço semanal — ver AVINT_REGRA_BASELINE).
//
// CITROTEC (ver pedido "Empresa Citrotec"): o contrato do equipamento
// E-720 (Condensador Evaporativo) passou da QUALISOLDA/SB END pra ela —
// por isso ela entra com escopo EXCLUSIVO (`apenas: ['E-720']`) e as
// empresas que antes cobriam equipamento geral (SB END nas 2 fases,
// QUALISOLDA no baseline da Fase I) passam a ter um `exceto` pra essa
// mesma TAG, nas duas fases.
export const AVINT_ESCOPO_EMPRESAS = {
  destilaria_fase_1: {
    RGE: { materiais: ['carbono'], equipamentos: false },
    GSE: { materiais: ['inox'], equipamentos: false },
    'SB END': { materiais: ['inox'], equipamentos: { exceto: ['E-720'] } },
    CITROTEC: { materiais: [], equipamentos: { apenas: ['E-720'] } },
    QUALISOLDA: { materiais: ['carbono', 'inox'], equipamentos: { exceto: ['E-720'] }, baseline: true },
  },
  destilaria_fase_2: {
    GLM: { materiais: ['carbono'], equipamentos: false },
    'SB END': { materiais: ['inox'], equipamentos: { exceto: ['E-720'] } },
    CITROTEC: { materiais: [], equipamentos: { apenas: ['E-720'] } },
  },
}

/** TAG de equipamento (já normalizada por normalizarChave) que `escopo.equipamentos` cobre — ver formatos acima/AVINT_ESCOPO_EMPRESAS. */
export function empresaCobreEquipamento(escopo, tagNormalizada) {
  const config = escopo?.equipamentos
  if (!config) return false
  if (config === true) return true
  if (Array.isArray(config.apenas)) return config.apenas.some((tag) => normalizarChave(tag, 'equipamento') === tagNormalizada)
  if (Array.isArray(config.exceto)) return !config.exceto.some((tag) => normalizarChave(tag, 'equipamento') === tagNormalizada)
  return false
}

/** Empresas que enviam avanço semanal de verdade (exclui a QUALISOLDA, que só entra como baseline). */
export function empresasDaFase(fase) {
  const escopo = AVINT_ESCOPO_EMPRESAS[fase] || {}
  return Object.keys(escopo).filter((empresa) => !escopo[empresa].baseline)
}

export function escopoEmpresa(fase, empresa) {
  return AVINT_ESCOPO_EMPRESAS[fase]?.[empresa] ?? null
}

export function faseTemBaseline(fase) {
  return Object.values(AVINT_ESCOPO_EMPRESAS[fase] || {}).some((e) => e.baseline)
}

// --- Etapas, pesos e a regra dos 80% (item 1.3/1.4 do prompt original) ---

export const ETAPAS = [
  { chave: 'fabricacao', titulo: 'Fabricação' },
  { chave: 'montagem', titulo: 'Montagem' },
]

// Peso de etapa (fração da massa do item) aplicado a TODA base de massas
// importada — Fase I (QUALISOLDA) e Fase II (SB END) — na gravação de
// avint_bases_massas (ver importarBaseMassas em avintData.js). Decisão
// explícita: 60% Fabricação / 40% Montagem nas DUAS fases, mesmo a
// QUALISOLDA usando 30%/70% nos PRÓPRIOS relatórios internamente (ver
// qualisoldaXlsxParse.js) — o Avanço Integrado pondera por este valor
// único pra Fase I e Fase II ficarem comparáveis na coluna "Geral" da
// Visão Geral. Só muda a DISTRIBUIÇÃO entre etapas; a massa total do item
// é sempre a mesma. Na Montagem de Suportes, a composição interna
// continua fixação 30% + pintura 10% (dentro dos 40% — ver
// PESO_FIXACAO_DENTRO_MONTAGEM/PESO_PINTURA_DENTRO_MONTAGEM em
// avintMspdiParse.js). Equipamentos são sempre 100% Montagem,
// independente deste valor (ver percentualConsiderado/regra dos 80%
// abaixo, e massaDaEtapa em avintIndicadores.js).
export const PESO_ETAPA_PADRAO = { fabricacao: 0.6, montagem: 0.4 }

// Fração do avanço reportado de um EQUIPAMENTO que de fato conta — a
// medição das empresas para em 80% (os 20% finais são fechamento/
// interligação, fora do controle daqui). Considerado = min(100%,
// reportado ÷ LIMITE_MEDICAO_EQUIPAMENTO). Mesma regra vale pro baseline
// da QUALISOLDA (seu MC já soma içamento 24 + alinhamento 28 + fixação
// 28 = 80, + fechamento 20 de fora).
export const LIMITE_MEDICAO_EQUIPAMENTO = 0.8

// --- Sub-etapas de equipamento (pedido "Ajuste no casamento dos CRs +
// --- Bandejas", item 2) -------------------------------------------------
//
// O MC de equipamentos (SB END/QUALISOLDA) decompõe o avanço de CADA
// equipamento em 4 critérios pesados — IÇAMENTO/POSICIONAMENTO 24% +
// ALINHAMENTO/NIVELAMENTO 28% + FIXAÇÃO 28% + FECHAMENTO DE TUBULAÇÃO 20%
// (confirmado nos 2 memoriais de referência) — em vez de um único "%
// montagem" opaco. Quando o nome da tarefa do CR tem um COMENTÁRIO de
// escopo (ver splitComentarioEscopo) identificando quais desses critérios
// ela cobre (ex.: "E-716 – alinhamento e fixação"), o % reportado só vale
// pros critérios identificados; sem comentário, vale pro equipamento
// INTEIRO (comportamento antigo, ver calcularSnapshot/avintIndicadores.js).
// A regra dos 80% (percentualConsiderado acima) passa a valer só sobre a
// SOMA ponderada dos 4 critérios (ou sobre o valor "equipamento inteiro",
// o que for maior) — nunca mais aplicada linha a linha no upload (ver
// processarLinhasEnvio).
export const SUBETAPAS_EQUIPAMENTO = ['icamento', 'alinhamento', 'fixacao', 'fechamento']

export const PESOS_SUBETAPA_EQUIPAMENTO = { icamento: 0.24, alinhamento: 0.28, fixacao: 0.28, fechamento: 0.2 }

export const SUBETAPA_EQUIPAMENTO_LABEL = {
  icamento: 'Içamento/Posicionamento',
  alinhamento: 'Alinhamento/Nivelamento',
  fixacao: 'Fixação',
  fechamento: 'Fechamento de tubulação',
}

// Palavra (já sem acento/maiúsculas, ver normalizarBase) -> sub-etapa que
// ela identifica no comentário de uma tarefa. Lista pequena e configurável
// — uma palavra nova só precisa de uma entrada aqui.
const PALAVRA_POR_SUBETAPA_EQUIPAMENTO = {
  ICAMENTO: 'icamento',
  POSICIONAMENTO: 'icamento',
  ALINHAMENTO: 'alinhamento',
  NIVELAMENTO: 'alinhamento',
  FIXACAO: 'fixacao',
  FECHAMENTO: 'fechamento',
}

/** Quais sub-etapas (ver SUBETAPAS_EQUIPAMENTO) um comentário de tarefa identifica — [] se o comentário for null/vazio ou não reconhecer nenhuma palavra-chave (tarefa sem comentário de etapa vale pro equipamento inteiro, ver chamador). */
export function identificarSubEtapasEquipamento(comentario) {
  if (!comentario) return []
  const base = normalizarBase(comentario)
  const encontradas = new Set()
  for (const [palavra, subEtapa] of Object.entries(PALAVRA_POR_SUBETAPA_EQUIPAMENTO)) {
    if (base.includes(palavra)) encontradas.add(subEtapa)
  }
  return [...encontradas]
}

// --- Comentário de escopo no nome da tarefa (item 1 do pedido) ----------
//
// CRs reais trazem a TAG/linha seguida de um comentário livre depois de um
// traço cercado de espaço (en-dash " – " ou hífen " - "), ex.: "E-716 –
// alinhamento e fixação", "T-507A – montagem das bandejas". Separa na
// PRIMEIRA ocorrência (um comentário também pode ter traço dentro, ex.
// "Saldo do contrato – equipamentos a definir" — aqui o traço É o
// separador real; não há caso observado de traço DENTRO da TAG em si).
const REGEX_COMENTARIO_ESCOPO = /^(.*?)\s[–-]\s(.*)$/

/** { tag, comentario } — comentario é null se o nome não tiver o padrão " – "/" - ". */
export function splitComentarioEscopo(nomeCompleto) {
  const texto = (nomeCompleto ?? '').toString().trim()
  const match = REGEX_COMENTARIO_ESCOPO.exec(texto)
  if (!match) return { tag: texto, comentario: null }
  return { tag: match[1].trim(), comentario: match[2].trim() }
}

// --- Linhas contratuais ignoradas (item 4 do pedido) ---------------------
// Lista pequena e configurável de PALAVRAS (sem acento/maiúsculas) que,
// aparecendo em QUALQUER parte do nome completo da tarefa (TAG OU
// comentário), fazem a linha ser ignorada no casamento — sem alerta de
// erro (não é "não encontrado": é exclusão intencional, ex. "Saldo do
// contrato – equipamentos a definir", "reserva técnica").
export const PALAVRAS_IGNORAR_CONTRATUAL = ['SALDO DO CONTRATO', 'EQUIPAMENTOS A DEFINIR', 'RESERVA']

export function ehLinhaContratual(nomeCompleto) {
  const base = normalizarBase(nomeCompleto)
  return PALAVRAS_IGNORAR_CONTRATUAL.some((palavra) => base.includes(palavra))
}

// --- Bandejas (item 3 do pedido) — tarefas de bandeja no CR são IGNORADAS
// --- no casamento normal (controle manual à parte, ver avint_bandejas_
// --- lancamentos/migration 0033) --------------------------------------
export function ehTarefaBandeja(comentario) {
  if (!comentario) return false
  return normalizarBase(comentario).includes('BANDEJA')
}

// TAGs com bandejamento interno (ver MC EQUIPAMENTOS da SB END, colunas
// MASSA/MASSA EQUIPAMENTO VAZIO/MASSA BANDEJAS) — níveis totais mantidos
// em CÓDIGO (não em tabela nova, ver migration 0033/item 3h do pedido:
// "se não ficar em código"). Editável aqui pra qualquer ajuste futuro.
//
// Só T-507A/T-507B/T-533 têm bandejas A MONTAR em campo (ver pedido
// "Correções no Avanço Integrado + Bandejas", item 2) — T-552, T-575,
// D-632 e E-505 já vêm com as bandejas montadas de fábrica pelo
// fornecedor, por isso NÃO são divididas em Torre/Bandejas na base de
// massas (voltam a contar como equipamento inteiro, 100% içamento/
// alinhamento/fixação/fechamento + regra dos 80%).
export const NIVEIS_TOTAIS_BANDEJA = {
  'T-507A': 91,
  'T-507B': 91,
  'T-533': 70,
}

// Nenhuma TAG com "níveis a confirmar" nesta lista reduzida — D-632/E-505
// saíram do controle manual de bandejas (ver item 2 do pedido).
export const NIVEIS_A_CONFIRMAR_BANDEJA = []

export const BANDEJAS_TAGS = Object.keys(NIVEIS_TOTAIS_BANDEJA)

/** Sufixos usados pra dividir um equipamento com bandejamento em 2 itens na base de massas (ver item 3a do pedido) — "<TAG> – Torre" (massa vazia) e "<TAG> – Bandejas" (massa total − vazia). */
export const SUFIXO_ITEM_TORRE = ' – Torre'
export const SUFIXO_ITEM_BANDEJAS = ' – Bandejas'

export function ehItemBandeja(nome) {
  return (nome ?? '').endsWith(SUFIXO_ITEM_BANDEJAS)
}

export function ehItemTorreDividida(nome) {
  return (nome ?? '').endsWith(SUFIXO_ITEM_TORRE)
}

/** TAG base de um item dividido (sem o sufixo " – Torre"/" – Bandejas") — null se o nome não for um item dividido. */
export function tagBaseItemDividido(nome) {
  if (ehItemTorreDividida(nome)) return nome.slice(0, -SUFIXO_ITEM_TORRE.length)
  if (ehItemBandeja(nome)) return nome.slice(0, -SUFIXO_ITEM_BANDEJAS.length)
  return null
}

// --- Linhas exclusivas da Fase I (item 5 do pedido) ---------------------
// Linhas de tubulação que existem no CR/memorial da Fase I mas NÃO têm
// contrapartida no MC da Fase II (por isso ficam fora da base espelhada,
// mantendo a mesma massa nas 2 fases) — mostradas como alerta INFORMATIVO
// ("linha exclusiva da Fase I"), não como erro de casamento.
export const LINHAS_EXCLUSIVAS_FASE_I = ['3" P-231708-C1b/215-NR-0-2308', '1/2" P-231709-C1b/215-NR-0-2308']

export function ehLinhaExclusivaFaseI(nomeOriginal, tipo) {
  if (tipo !== 'tubulacao') return false
  const chave = normalizarChave(nomeOriginal, tipo)
  return LINHAS_EXCLUSIVAS_FASE_I.some((n) => normalizarChave(n, 'tubulacao') === chave)
}

// --- Textos/cores dos alertas (item 3 do pedido "Correções no Avanço
// --- Integrado + Bandejas") — ÚNICA fonte pro rótulo/cor/orientação de
// --- cada alerta, reaproveitada pelo painel da aba Input, pelo resumo da
// --- Visão Geral e pelo cartão interativo da aba Fluxos (nunca duplicar
// --- esse texto em mais de um componente).
export const TIPO_ALERTA_LABEL = {
  multi_empresa: 'Multi-empresa',
  fora_escopo: 'Fora de escopo',
  nao_encontrado: 'Não encontrado',
  regressao: 'Regressão',
  sem_envio: 'Sem envio',
}

export const TIPO_ALERTA_COR = {
  multi_empresa: '#a9791f',
  fora_escopo: '#d1495b',
  nao_encontrado: '#8a949e',
  regressao: '#d1495b',
  sem_envio: '#2f6fed',
}

// "linha exclusiva da Fase I" reaproveita o tipo 'nao_encontrado' (a
// coluna avint_alertas.tipo tem check constraint fechado — ver migration
// 0030; criar um tipo novo exigiria migration só pra isso), marcado por
// `detalhes.informativo`/`detalhes.motivo` — ver gerarAlertasDoEnvio em
// avintData.js. Rótulo/cor abaixo tratam esse caso à parte, ANTES de
// caírem no TIPO_ALERTA_LABEL/COR genérico por tipo.
const MOTIVO_INFORMATIVO_LABEL = {
  linha_exclusiva_fase1: 'Linha exclusiva da Fase I',
}

export function rotuloAlerta(alerta) {
  if (alerta?.detalhes?.informativo) return MOTIVO_INFORMATIVO_LABEL[alerta.detalhes.motivo] ?? 'Informativo'
  return TIPO_ALERTA_LABEL[alerta?.tipo] ?? alerta?.tipo ?? '—'
}

export function corAlerta(alerta) {
  if (alerta?.detalhes?.informativo) return '#2f6fed'
  return TIPO_ALERTA_COR[alerta?.tipo] ?? '#8a949e'
}

// "O que fazer" — 1 orientação curta por tipo (item 3 do pedido), mostrada
// no cartão de alerta da aba Fluxos e reaproveitada em qualquer outro
// lugar que explique o alerta pro usuário.
const ORIENTACAO_POR_TIPO = {
  multi_empresa: 'Duas empresas reportaram avanço nesta linha. Confirme com as empresas quem executa; depois marque como tratado.',
  fora_escopo: 'A empresa reportou um item fora do escopo dela. Peça a correção do cronograma ou valide a exceção.',
  nao_encontrado: 'O nome/TAG do cronograma não existe na base de massas. Verifique a grafia ou se a linha é exclusiva de outra fase.',
  regressao: 'O % reportado caiu em relação ao envio anterior. Peça confirmação à empresa.',
  sem_envio: 'A empresa não enviou o cronograma nesta semana.',
}

const ORIENTACAO_INFORMATIVA = {
  linha_exclusiva_fase1: 'Linha esperada só nesta fase (sem contrapartida na outra) — não precisa de ação, é só informativo.',
}

export function orientacaoAlerta(alerta) {
  if (alerta?.detalhes?.informativo) return ORIENTACAO_INFORMATIVA[alerta.detalhes.motivo] ?? 'Alerta informativo — não precisa de ação.'
  return ORIENTACAO_POR_TIPO[alerta?.tipo] ?? null
}

export function percentualConsiderado(tipo, percentualReportado) {
  const reportado = Number(percentualReportado) || 0
  if (tipo !== 'equipamento') return Math.min(100, Math.max(0, reportado))
  return Math.min(100, reportado / LIMITE_MEDICAO_EQUIPAMENTO)
}

// --- Categorias de item e faixas de bitola (item 1.2) ----------------

export const FAIXA_LIMITE_POLEGADAS = 18

export function faixaPorDiametro(diametroPol) {
  const d = Number(diametroPol)
  if (!Number.isFinite(d)) return null
  return d <= FAIXA_LIMITE_POLEGADAS ? 'ate18' : 'maior18'
}

export const FAIXA_LABEL = { ate18: 'Até 18"', maior18: 'Maior de 18"' }
export const MATERIAL_LABEL = { carbono: 'Carbono', inox: 'Inox' }

// --- Categoria de equipamento na Visão Geral (item 1 do pedido "Condensador
// --- Evaporativo") -------------------------------------------------------
//
// `categoria_equipamento` no banco continua só 'torre'/'equipamento' (sem
// migration — ver "Decisões tomadas" do resumo); a 3ª categoria da Visão
// Geral (Condensador Evaporativo) é uma SOBRESCRITA por TAG, calculada em
// código (categoriaEquipamentoEfetiva), igual ao padrão já usado pra EAP
// da Fase I/Fase II (avintEap.js). Lista pequena e configurável — outro
// equipamento entra na categoria só acrescentando uma entrada em
// CATEGORIA_EQUIPAMENTO_POR_TAG. NÃO muda a família da EAP na aba Fluxos
// (E-720 continua em TROCADORES DE CALOR) — só a categoria usada pela
// Visão Geral/indicadores/PDF (ver categoriaEquipamentoEfetiva).
export const CATEGORIAS_EQUIPAMENTO = [
  { codigo: '5.1', chave: 'torre', titulo: 'Torres' },
  { codigo: '5.2', chave: 'condensador_evaporativo', titulo: 'Condensador Evaporativo' },
  { codigo: '5.3', chave: 'equipamento', titulo: 'Demais equipamentos' },
]

export const CATEGORIA_EQUIP_LABEL = Object.fromEntries(CATEGORIAS_EQUIPAMENTO.map((c) => [c.chave, c.titulo]))

/** TAG (normalizada por normalizarChave) -> categoria que sobrescreve a categoria_equipamento gravada no banco. */
export const CATEGORIA_EQUIPAMENTO_POR_TAG = {
  'E-720': 'condensador_evaporativo',
  // Equipamentos com bandejamento interno (item 3a do pedido "Ajuste no
  // casamento dos CRs + Bandejas"): "<TAG> – Torre"/"<TAG> – Bandejas"
  // HERDAM a categoria_equipamento crua do item original na hora do split
  // (ver script de divisão) — nenhuma sobrescrita aqui de propósito.
  // T-507A/B, T-533, T-552 já são 'torre' no MC (ficam lá naturalmente);
  // D-632/E-505/T-575 são 'equipamento' no MC e CONTINUAM em "Demais
  // equipamentos" — o critério de aceite fixa Torres em 902.712 kg
  // (inalterado), então as 2 metades desses 3 não migram de categoria, só
  // a massa é que fica dividida em 2 linhas dentro da MESMA categoria.
}

// CATEGORIA_POR_TAG_NORMALIZADA é montado mais abaixo, logo após
// normalizarChave ser declarada (ela precisa de REGEX_ACENTOS_NFD, um
// `const` definido mais pra frente no arquivo — montar o Map aqui em cima
// causava "Cannot access before initialization" no load do módulo).

/** Categoria "efetiva" de um item de equipamento pra Visão Geral/indicadores/PDF — ver comentário de CATEGORIAS_EQUIPAMENTO acima. */
export function categoriaEquipamentoEfetiva(item) {
  const porTag = CATEGORIA_POR_TAG_NORMALIZADA.get(normalizarChave(item.nome, 'equipamento'))
  return porTag ?? item.categoria_equipamento
}

// --- Regra de combinação do Baseline QUALISOLDA (item 1.6) ------------

// Interpretação ativa: "estado físico acumulado" — o avanço físico de um
// item/etapa é o MAIOR valor entre o baseline herdado da QUALISOLDA e o
// que as empresas atuais reportaram (RGE/GSE/SB END não "somam" a partir
// de onde ela parou, elas retomam o item do ponto em que ele já estava).
// Trocar pra interpretação alternativa ("empresa reporta só o saldo":
// físico = baseline + (1 − baseline) × reportado) é só trocar o corpo
// desta função — nada mais no app depende de qual das duas está ativa.
export function combinarComBaseline(percentualBaselineQualisolda, percentualEmpresasAtuais) {
  const baseline = Number(percentualBaselineQualisolda) || 0
  const atual = Number(percentualEmpresasAtuais) || 0
  return Math.max(baseline, atual)
}

// --- Datas de referência: só quartas-feiras (item 2) -------------------

const MS_POR_DIA = 24 * 60 * 60 * 1000

function proximaQuartaOuHoje(data) {
  const d = new Date(Date.UTC(data.getUTCFullYear(), data.getUTCMonth(), data.getUTCDate()))
  const diaSemana = d.getUTCDay() // 0=domingo ... 3=quarta
  const diff = (3 - diaSemana + 7) % 7
  d.setUTCDate(d.getUTCDate() + diff)
  return d
}

function formatarISO(d) {
  return d.toISOString().slice(0, 10)
}

function formatarBR(d) {
  const [ano, mes, dia] = formatarISO(d).split('-')
  return `${dia}/${mes}/${ano}`
}

/**
 * Lista de quartas-feiras (mais recente primeiro) pro seletor de "Data de
 * referência" — da quarta mais próxima (hoje, se já for quarta; senão a
 * próxima) voltando `semanas` semanas (cobre "desde o início da obra",
 * ver item 2 do prompt original — não há uma data de início de obra
 * cadastrada em lugar nenhum do sistema, então usamos uma janela generosa
 * fixa em vez de inventar uma data).
 */
export function listarQuartasFeiras(semanas = 180, referencia = new Date()) {
  const ultima = proximaQuartaOuHoje(referencia)
  const lista = []
  for (let i = 0; i <= semanas; i++) {
    const d = new Date(ultima.getTime() - i * 7 * MS_POR_DIA)
    lista.push({ iso: formatarISO(d), br: formatarBR(d) })
  }
  return lista
}

/** A quarta-feira mais recente que já passou (ou hoje, se hoje for quarta) — padrão do seletor de data. */
export function quartaMaisRecente(referencia = new Date()) {
  const proxima = proximaQuartaOuHoje(referencia)
  const hojeUTC = new Date(Date.UTC(referencia.getUTCFullYear(), referencia.getUTCMonth(), referencia.getUTCDate()))
  if (proxima.getTime() === hojeUTC.getTime()) return formatarISO(proxima)
  return formatarISO(new Date(proxima.getTime() - 7 * MS_POR_DIA))
}

export function quartaAnterior(dataISO) {
  const [ano, mes, dia] = dataISO.split('-').map(Number)
  const d = new Date(Date.UTC(ano, mes - 1, dia))
  d.setUTCDate(d.getUTCDate() - 7)
  return formatarISO(d)
}

export function formatarDataBR(dataISO) {
  if (!dataISO) return '—'
  const [ano, mes, dia] = dataISO.split('-')
  return `${dia}/${mes}/${ano}`
}

// --- Normalização de chave / diâmetro (item 2 e 1.5) -------------------

const REGEX_ACENTOS_NFD = /[̀-ͯ]/g
const REGEX_ASPAS_POLEGADA = /["″'']/g
const REGEX_PREFIXO_DIAMETRO = /^(\d+\s+\d+\/\d+|\d+\/\d+|\d+(?:[.,]\d+)?)\s*["″]?\s*/

function normalizarBase(texto) {
  return (texto ?? '')
    .toString()
    .normalize('NFD')
    .replace(REGEX_ACENTOS_NFD, '')
    .toUpperCase()
    .replace(REGEX_ASPAS_POLEGADA, '')
    .trim()
    .replace(/\s+/g, ' ')
}

/** Chave normalizada pra casar item do envio com item da base de massas — ver item 2 do prompt original. */
export function normalizarChave(nome, tipo) {
  const base = normalizarBase(nome)
  if (tipo === 'equipamento') return base.replace(/\*/g, '').replace(/\s+/g, '')
  return base
}

/** Mesma linha sem o prefixo de diâmetro (fallback de casamento pra tubulação — ver item 2). */
export function chaveSemPrefixoDiametro(nome) {
  return normalizarBase(nome).replace(REGEX_PREFIXO_DIAMETRO, '').trim()
}

const CATEGORIA_POR_TAG_NORMALIZADA = new Map(
  Object.entries(CATEGORIA_EQUIPAMENTO_POR_TAG).map(([tag, categoria]) => [normalizarChave(tag, 'equipamento'), categoria]),
)

// --- Áreas gêmeas: "Fase I espelha a base da Fase II" -------------------
// (ver pedido de padronização "Fase I = Fase II") — unidades fisicamente
// idênticas, só com o código de área da numeração de linha trocado (SB
// END usa "24xx" pra Fase II e "23xx" pra Fase I — confirmado nos 2
// memoriais de referência, tmp-referencia/avanco-integrado/, fora do Git).
// Lista pequena e genérica de propósito: uma área gêmea nova no futuro
// (outra unidade duplicada) só precisa de uma entrada nova aqui — nenhum
// código do Avanço Integrado é específico de "Fase I"/"Fase II" (ver
// avintData.js:espelharBaseDeAreaGemea e avintEap.js).
export const AREAS_GEMEAS = [
  { fase: 'destilaria_fase_1', faseEspelhada: 'destilaria_fase_2', codigoArea: '23', codigoAreaEspelhada: '24' },
]

export function configAreaGemea(fase) {
  return AREAS_GEMEAS.find((a) => a.fase === fase) ?? null
}

/**
 * Troca o código de área embutido no nome de uma linha de tubulação (ex.:
 * "P-241710-C1b/215-NR-0-2408" -> "P-231710-C1b/215-NR-0-2308", trocando
 * TODA ocorrência de `deCodigo` — tanto o sufixo isolado no fim ("-0-24NN")
 * quanto o embutido no meio do número da linha ("24NNNN") — por
 * `paraCodigo`. Só usado em tubulação (equipamentos usam a MESMA TAG nas 2
 * fases, sem tradução — ver item 2.a do pedido). Não mexe no diâmetro no
 * início do nome (ex. `24" ...`) porque ali o "24" nunca é seguido de mais
 * dígitos (vem a aspa/espaço).
 */
export function traduzirCodigoArea(nome, deCodigo, paraCodigo) {
  if (!nome) return nome
  const regex = new RegExp(`(?<![0-9])${deCodigo}(?=\\d{2,})`, 'g')
  return nome.replace(regex, paraCodigo)
}

// Exige espaço ANTES do hífen e aspa de polegada DEPOIS do número (ex.:
// " - 42\"") — assim nunca colide com o hífen "colado" dos segmentos
// estruturados da própria linha (ex.: "...-0-2308", sem espaço nem aspa).
const REGEX_SUFIXO_TAMANHO_FINAL = /\s-\s*\d+(?:[.,]\d+)?\s*["″]\s*$/
const REGEX_SEGMENTO_ISOLAMENTO = /^(NR|\d{2,3}B\d?P?)$/

/**
 * Normalização BEM mais tolerante que `normalizarChave` — só usada como
 * ÚLTIMO fallback pra casar nomes de uma linha física entre convenções
 * DIFERENTES da mesma numeração-base (ex.: baseline antigo da QUALISOLDA,
 * com suas próprias variações de grafia, contra a base espelhada da nova
 * Fase II — ver item 2 do pedido de padronização da EAP). Ignora, nessa
 * ordem: diâmetro no início, aspas/maiúsculas (via chaveSemPrefixoDiametro),
 * sufixo de tamanho no fim (ex.: ' - 42"'), o segmento de especificação de
 * isolamento (NR/25B1P/50B1/...) e zeros à esquerda em cada segmento
 * numérico, e por fim unifica o código de área (23/24) de QUALQUER área
 * gêmea cadastrada — não só a 23/24 da Destilaria, pra já valer pra
 * qualquer par novo cadastrado em AREAS_GEMEAS. NUNCA use isto pra decidir
 * massa ou identidade "oficial" do item (isso é sempre chave_normalizada) —
 * é só uma rede de segurança de casamento, com risco pequeno de colisão
 * (2 linhas físicas diferentes, mesma chave flexível) aceito deliberadamente
 * (ver "Decisões tomadas" no resumo).
 */
export function normalizarChaveFlexivel(nome, tipo) {
  if (tipo === 'equipamento') return normalizarChave(nome, tipo)
  // O sufixo de tamanho só é reconhecível ANTES de normalizarBase (que já
  // remove toda aspa de polegada, inclusive a desse sufixo) — por isso
  // roda em cima do nome CRU, não do resultado de chaveSemPrefixoDiametro.
  let base = chaveSemPrefixoDiametro((nome ?? '').replace(REGEX_SUFIXO_TAMANHO_FINAL, ''))
  base = base
    .split('-')
    .filter((seg) => !REGEX_SEGMENTO_ISOLAMENTO.test(seg.trim()))
    .map((seg) => {
      const t = seg.trim()
      return /^\d+$/.test(t) ? String(Number(t)) : t
    })
    .join('-')
  for (const area of AREAS_GEMEAS) {
    base = base.replace(new RegExp(`(?<![0-9])(${area.codigoArea}|${area.codigoAreaEspelhada})(?=\\d{2,})`, 'g'), 'AA')
  }
  return base
}

function fracaoParaNumero(txt) {
  if (txt.includes('/')) {
    const partes = txt.trim().split(/\s+/)
    if (partes.length === 2) {
      const inteiro = Number(partes[0])
      const [n, d] = partes[1].split('/').map(Number)
      return inteiro + n / d
    }
    const [n, d] = txt.split('/').map(Number)
    return n / d
  }
  return Number(txt.replace(',', '.'))
}

/** Extrai o diâmetro (polegadas) do início do nome da linha (ex.: "16 P-05143-...", '6" PSV-581A-...', '1 1/2" W-05810-...', "3/4 PURGA1-..."). */
export function extrairDiametroDoNome(nome) {
  const base = normalizarBase(nome)
  const match = base.match(REGEX_PREFIXO_DIAMETRO)
  if (!match) return null
  const numero = fracaoParaNumero(match[1])
  return Number.isFinite(numero) ? numero : null
}

// --- Formatação pt-BR ---------------------------------------------------

export function formatarKg(valor, casasDecimais = 0) {
  if (valor === null || valor === undefined || !Number.isFinite(Number(valor))) return '—'
  return Number(valor).toLocaleString('pt-BR', { minimumFractionDigits: casasDecimais, maximumFractionDigits: casasDecimais })
}

export function formatarPercentual(valor, casasDecimais = 1) {
  if (valor === null || valor === undefined || !Number.isFinite(Number(valor))) return '—'
  return `${Number(valor).toLocaleString('pt-BR', { minimumFractionDigits: casasDecimais, maximumFractionDigits: casasDecimais })}%`
}
