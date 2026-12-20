// Extrai o avanço semanal por item/etapa de um cronograma MS Project
// (.xml, schema MSPDI) enviado por uma empresa do Avanço Integrado — Fase
// I (RGE/GSE/SB END) ou Fase II (GLM/SB END). Roda dentro de um Web Worker
// (ver src/workers/avintXmlParser.worker.js), reaproveitando a MESMA
// técnica de src/lib/fortysXmlParse.js: varredura de texto por indexOf/
// regex, NÃO DOMParser (indisponível/instável dentro de Worker em alguns
// navegadores — ver comentário longo em fortysXmlParse.js) nem árvore DOM
// (arquivos de referência chegam a 5 MB; os reais das empresas podem ser
// maiores).
//
// Schema observado nos 2 arquivos de referência da SB END (Fase II): a
// estrutura muda por fase/empresa (nomes de tarefa diferentes), mas o
// formato MSPDI em si (ExtendedAttributes com FieldID/FieldName/Alias,
// Tasks FLAT com WBS/OutlineLevel/Summary/PercentComplete) é padrão do MS
// Project — por isso a extração aqui NUNCA hardcoda FieldID (só Alias) e
// identifica a etapa/grupo pelo NOME do ancestral na árvore (resolvida via
// prefixo de WBS), não por posição.

import { ehLinhaContratual, ehTarefaBandeja, identificarSubEtapasEquipamento, splitComentarioEscopo } from './avintConfig'

const FIELDNAME_POR_ALIAS_PREVISTO = '% Prev. Fís.-EAP'
const FIELDNAME_POR_ALIAS_EXECUTADO = '% Concl. Fís.-EAP'

const REGEX_ACENTOS_NFD = /[̀-ͯ]/g

function normalizar(texto) {
  return (texto ?? '')
    .normalize('NFD')
    .replace(REGEX_ACENTOS_NFD, '')
    .toLowerCase()
    .trim()
}

function decodeEntidades(texto) {
  if (!texto) return texto
  return texto
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&amp;/g, '&')
}

function extrairBloco(texto, tagAbertura, tagFechamento, posInicial) {
  const inicio = texto.indexOf(tagAbertura, posInicial)
  if (inicio === -1) return null
  const inicioConteudo = inicio + tagAbertura.length
  const fim = texto.indexOf(tagFechamento, inicioConteudo)
  if (fim === -1) return null
  return { conteudo: texto.slice(inicioConteudo, fim), fimBloco: fim + tagFechamento.length }
}

function* iterarBlocos(texto, tagAbertura, tagFechamento) {
  let pos = 0
  for (;;) {
    const bloco = extrairBloco(texto, tagAbertura, tagFechamento, pos)
    if (!bloco) return
    yield bloco.conteudo
    pos = bloco.fimBloco
  }
}

const RE_NAME = /<Name>([^<]*)<\/Name>/
const RE_WBS = /<WBS>([^<]*)<\/WBS>/
const RE_OUTLINE = /<OutlineLevel>([^<]*)<\/OutlineLevel>/
const RE_SUMMARY = /<Summary>([^<]*)<\/Summary>/
const RE_PERCENT_COMPLETE = /<PercentComplete>([^<]*)<\/PercentComplete>/
const RE_DURATION = /<Duration>([^<]*)<\/Duration>/
const RE_FIELD_ID = /<FieldID>([^<]*)<\/FieldID>/
const RE_FIELD_NAME = /<FieldName>([^<]*)<\/FieldName>/
const RE_ALIAS = /<Alias>([^<]*)<\/Alias>/
const RE_VALUE = /<Value>([^<]*)<\/Value>/

function primeiroGrupo(regex, texto) {
  const match = regex.exec(texto)
  return match ? decodeEntidades(match[1]) : null
}

function lerAtributosDoBloco(blocoTexto) {
  const atributos = []
  for (const bloco of iterarBlocos(blocoTexto, '<ExtendedAttribute>', '</ExtendedAttribute>')) {
    atributos.push({
      fieldId: primeiroGrupo(RE_FIELD_ID, bloco),
      fieldName: primeiroGrupo(RE_FIELD_NAME, bloco),
      alias: primeiroGrupo(RE_ALIAS, bloco),
      value: primeiroGrupo(RE_VALUE, bloco),
    })
  }
  return atributos
}

/** Resolve o FieldID de um Alias dentro de <ExtendedAttributes> (definição dos campos) — nunca hardcoded (ver cabeçalho do arquivo). */
function resolverFieldIdsPorAlias(xmlTexto) {
  const container = extrairBloco(xmlTexto, '<ExtendedAttributes>', '</ExtendedAttributes>', 0)
  if (!container) {
    throw new Error('Arquivo XML inválido: não contém a seção <ExtendedAttributes> (definição dos campos customizados).')
  }
  const porAlias = new Map()
  for (const atributo of lerAtributosDoBloco(container.conteudo)) {
    if (atributo.alias) porAlias.set(atributo.alias, atributo.fieldId)
  }
  return { porAlias, fimBloco: container.fimBloco }
}

function paraNumero(texto) {
  if (texto === null || texto === undefined || texto === '') return null
  const numero = Number(texto)
  return Number.isFinite(numero) ? numero : null
}

/** Lê todas as <Task> do documento (lista FLAT), com os valores já resolvidos pros 2 aliases de % físico. */
function lerTarefas(xmlTexto, fimExtendedAttributes) {
  const { porAlias } = resolverFieldIdsPorAlias(xmlTexto)
  const fieldIdPrevisto = porAlias.get(FIELDNAME_POR_ALIAS_PREVISTO)
  const fieldIdExecutado = porAlias.get(FIELDNAME_POR_ALIAS_EXECUTADO)

  const containerTarefas = extrairBloco(xmlTexto, '<Tasks>', '</Tasks>', fimExtendedAttributes)
  if (!containerTarefas) {
    throw new Error('Arquivo XML inválido: não contém a seção <Tasks>.')
  }

  const tarefas = []
  for (const blocoTask of iterarBlocos(containerTarefas.conteudo, '<Task>', '</Task>')) {
    let previstoEap = null
    let executadoEap = null
    if (fieldIdPrevisto || fieldIdExecutado) {
      for (const atributo of lerAtributosDoBloco(blocoTask)) {
        if (fieldIdPrevisto && atributo.fieldId === fieldIdPrevisto) previstoEap = paraNumero(atributo.value)
        if (fieldIdExecutado && atributo.fieldId === fieldIdExecutado) executadoEap = paraNumero(atributo.value)
      }
    }

    const wbs = primeiroGrupo(RE_WBS, blocoTask) ?? ''
    const percentCompleteTag = RE_PERCENT_COMPLETE.exec(blocoTask)

    tarefas.push({
      nome: primeiroGrupo(RE_NAME, blocoTask) ?? '',
      wbs,
      outlineLevel: Number(primeiroGrupo(RE_OUTLINE, blocoTask) ?? '0'),
      resumo: primeiroGrupo(RE_SUMMARY, blocoTask) === '1',
      // "% Complete" ausente (tag não existe) → cai pro alias "% Concl.
      // Fís.-EAP"; tag presente com valor "0" É um 0% de verdade, não
      // "sem dado" (ver mesmo raciocínio em fortysXmlParse.js).
      percentComplete: percentCompleteTag ? paraNumero(decodeEntidades(percentCompleteTag[1])) : null,
      percentCompleteAusente: !percentCompleteTag,
      previstoEap,
      executadoEap,
      duracaoIso: primeiroGrupo(RE_DURATION, blocoTask),
    })
  }
  return tarefas
}

// Nomes de ancestral que fazem o item inteiro ser ignorado (marcos,
// mobilização, canteiro — ver item 2 do prompt original).
const PALAVRAS_IGNORAR = ['marco', 'mobilizacao', 'canteiro']

function ehEtapaFabricacao(nomeNormalizado) {
  return nomeNormalizado.startsWith('fabricacao')
}
function ehEtapaMontagem(nomeNormalizado) {
  return nomeNormalizado.startsWith('montagem')
}
function ehEtapaPintura(nomeNormalizado) {
  return nomeNormalizado.startsWith('pintura')
}
function ehContainerSuportes(nomeNormalizado) {
  return nomeNormalizado === 'suportes'
}
function ehContainerEquipamentos(nomeNormalizado) {
  return nomeNormalizado === 'equipamentos'
}
/** Dentro da proporção de 40% (Montagem) de Suportes: fixação 30% + pintura 10% — ver item 1.3. */
const PESO_FIXACAO_DENTRO_MONTAGEM = 0.3 / 0.4
const PESO_PINTURA_DENTRO_MONTAGEM = 0.1 / 0.4

// CITROTEC pode detalhar o E-720 (Condensador Evaporativo) como uma
// tarefa-RESUMO com subtarefas (casco, feixe, pintura etc.) em vez de uma
// única linha — ver item 4 do pedido "Empresa Citrotec". Quando isso
// acontecer, a tarefa-resumo é tratada como se fosse a própria folha do
// equipamento: usa o % físico dela mesma; se vier vazio (tag ausente OU
// presente e vazia), usa a média das folhas descendentes ponderada pela
// Duration de cada uma (não temos massa por subtarefa no XML — ajustamos
// esta heurística com o arquivo real quando ele chegar).
const RE_NOME_E720 = /e[\s-]?720|condensador\s+evaporativo/i

function duracaoEmHoras(iso) {
  if (!iso) return 0
  const match = /PT(?:(\d+(?:\.\d+)?)H)?(?:(\d+(?:\.\d+)?)M)?(?:(\d+(?:\.\d+)?)S)?/.exec(iso)
  if (!match) return 0
  const [, h, m, s] = match
  return (Number(h) || 0) + (Number(m) || 0) / 60 + (Number(s) || 0) / 3600
}

/**
 * Núcleo puro: recebe o texto já lido do arquivo e devolve a lista de
 * itens/etapa prontos pra casar com a base de massas (ver avintRegras.js).
 * `materialUnico`: se a empresa só cobre 1 material (RGE=carbono,
 * GSE/SB END=inox — ver AVINT_ESCOPO_EMPRESAS), usado como fallback
 * quando o nome do ancestral não deixa o material óbvio.
 */
export function parseAvintXmlTexto(xmlTexto, { materialUnico } = {}) {
  if (!xmlTexto.includes('<Project')) {
    throw new Error('Não foi possível ler este arquivo como XML. Confirme se é um cronograma exportado do MS Project.')
  }

  const extAttrBlock = extrairBloco(xmlTexto, '<ExtendedAttributes>', '</ExtendedAttributes>', 0)
  const tarefas = lerTarefas(xmlTexto, extAttrBlock ? extAttrBlock.fimBloco : 0)

  const porWbs = new Map(tarefas.filter((t) => t.wbs).map((t) => [t.wbs, t]))

  function ancestrais(wbs) {
    const partes = wbs.split('.')
    const lista = []
    for (let i = partes.length - 1; i >= 1; i--) {
      const wbsAncestral = partes.slice(0, i).join('.')
      const tarefa = porWbs.get(wbsAncestral)
      if (tarefa) lista.push(tarefa)
    }
    return lista
  }

  function filhosDiretos(wbsPai) {
    return tarefas.filter((t) => {
      if (!t.wbs) return false
      const partes = t.wbs.split('.')
      return partes.length > 1 && partes.slice(0, -1).join('.') === wbsPai
    })
  }
  function folhasDescendentes(tarefa) {
    const folhas = []
    for (const filho of filhosDiretos(tarefa.wbs)) {
      if (filho.resumo) folhas.push(...folhasDescendentes(filho))
      else folhas.push(filho)
    }
    return folhas
  }

  // Linhas "cruas" extraídas de cada tarefa-folha, antes de combinar
  // Montagem+Pintura de Suportes (ver combinarPinturaEmSuportes abaixo).
  const brutos = []

  // Tarefas-resumo do E-720/Condensador Evaporativo (ver RE_NOME_E720): a
  // tarefa-resumo vira UMA linha só de equipamento, e suas folhas
  // descendentes são marcadas pra não entrar de novo no loop principal.
  const wbsAbsorvidosPorResumoEquipamento = new Set()
  for (const tarefa of tarefas) {
    if (!tarefa.resumo || !tarefa.wbs || !RE_NOME_E720.test(tarefa.nome)) continue
    const cadeia = ancestrais(tarefa.wbs)
    if (!cadeia.some((t) => ehContainerEquipamentos(normalizar(t.nome)))) continue

    const folhas = folhasDescendentes(tarefa)
    wbsAbsorvidosPorResumoEquipamento.add(tarefa.wbs)
    for (const folha of folhas) wbsAbsorvidosPorResumoEquipamento.add(folha.wbs)

    const percentualProprio = tarefa.percentCompleteAusente ? tarefa.executadoEap : tarefa.percentComplete
    let percentualReportado
    let percentualPrevisto = tarefa.previstoEap
    if (percentualProprio !== null && percentualProprio !== undefined) {
      percentualReportado = percentualProprio
    } else if (folhas.length > 0) {
      const pesos = folhas.map((f) => duracaoEmHoras(f.duracaoIso))
      const pesoTotal = pesos.reduce((soma, p) => soma + p, 0)
      const valores = folhas.map((f) => (f.percentCompleteAusente ? (f.executadoEap ?? 0) : (f.percentComplete ?? 0)))
      percentualReportado =
        pesoTotal > 0
          ? valores.reduce((soma, v, i) => soma + v * pesos[i], 0) / pesoTotal
          : valores.reduce((soma, v) => soma + v, 0) / valores.length
      if (percentualPrevisto === null || percentualPrevisto === undefined) {
        const previstos = folhas.map((f) => f.previstoEap).filter((v) => v !== null && v !== undefined)
        percentualPrevisto = previstos.length ? previstos.reduce((soma, v) => soma + v, 0) / previstos.length : null
      }
    } else {
      percentualReportado = 0
    }

    const familia = cadeia.find((t) => !ehContainerEquipamentos(normalizar(t.nome)))
    const { tag: tagE720, comentario: comentarioE720 } = splitComentarioEscopo(tarefa.nome)
    brutos.push({
      tipo: 'equipamento',
      material: null,
      grupoSistema: familia?.nome ?? null,
      nomeOriginal: tagE720,
      comentario: comentarioE720,
      subEtapa: 'montagem',
      percentualReportado,
      percentualPrevisto,
      etapa: 'montagem',
    })
  }

  for (const tarefa of tarefas) {
    if (tarefa.resumo || !tarefa.wbs) continue // só tarefa-folha
    if (wbsAbsorvidosPorResumoEquipamento.has(tarefa.wbs)) continue // já virou/alimentou a linha mesclada do E-720 acima
    const cadeia = ancestrais(tarefa.wbs)
    const nomesCadeiaNormalizados = cadeia.map((t) => normalizar(t.nome))

    if (nomesCadeiaNormalizados.some((n) => PALAVRAS_IGNORAR.some((palavra) => n.includes(palavra)))) continue
    // Linhas contratuais (item 4 do pedido "Ajuste no casamento dos CRs +
    // Bandejas"): "Saldo do contrato", "equipamentos a definir", "reserva"
    // etc. — ignoradas sem alerta (lista configurável, ver
    // PALAVRAS_IGNORAR_CONTRATUAL em avintConfig.js).
    if (ehLinhaContratual(tarefa.nome)) continue

    const nomeProprioNormalizado = normalizar(tarefa.nome)

    const percentualReportado = tarefa.percentCompleteAusente
      ? tarefa.executadoEap ?? 0
      : tarefa.percentComplete ?? 0

    // Material: procura "carbono"/"inox" em QUALQUER nível do nome
    // próprio ou da cadeia de ancestrais; sem isso, cai no material único
    // configurado pra empresa (ver chamada em avintXmlWorkerClient.js).
    const nomesParaMaterial = [nomeProprioNormalizado, ...nomesCadeiaNormalizados]
    let material = materialUnico ?? null
    if (nomesParaMaterial.some((n) => n.includes('carbono'))) material = 'carbono'
    else if (nomesParaMaterial.some((n) => n.includes('inox'))) material = 'inox'

    // Caso A: SUPORTES — a própria tarefa-folha é "FABRICAÇÃO DE/DOS
    // SUPORTES" / "MONTAGEM DE/DOS SUPORTES" / "PINTURA DE/DOS SUPORTES"
    // (ver estrutura real nos 2 CRs de referência da SB END).
    const estaDentroDeSuportes = nomesCadeiaNormalizados.some(ehContainerSuportes) || nomeProprioNormalizado.includes('suporte')
    if (estaDentroDeSuportes) {
      let subEtapa = null
      if (ehEtapaFabricacao(nomeProprioNormalizado)) subEtapa = 'fabricacao'
      else if (ehEtapaMontagem(nomeProprioNormalizado)) subEtapa = 'montagem'
      else if (ehEtapaPintura(nomeProprioNormalizado)) subEtapa = 'pintura'
      if (subEtapa) {
        brutos.push({
          tipo: 'suporte',
          material,
          grupoSistema: null,
          nomeOriginal: tarefa.nome,
          subEtapa,
          percentualReportado,
          percentualPrevisto: tarefa.previstoEap,
        })
      }
      continue
    }

    // Caso B: EQUIPAMENTOS — folha é um TAG, ancestral de 2 níveis (ou
    // mais) acima é "EQUIPAMENTOS"; o ancestral imediato é a família
    // (Colunas, Bombas, ...) usada como grupo/sistema.
    const estaDentroDeEquipamentos = nomesCadeiaNormalizados.some(ehContainerEquipamentos)
    if (estaDentroDeEquipamentos) {
      const familia = cadeia.find((t) => {
        const n = normalizar(t.nome)
        return !ehContainerEquipamentos(n)
      })
      // Comentário de escopo (item 1 do pedido): "E-716 – alinhamento e
      // fixação" -> tag="E-716", comentário="alinhamento e fixação". Tarefa
      // de BANDEJA ("... – montagem das bandejas"/"... – solda e montagem
      // das bandejas") é controlada manualmente à parte (ver item 3e/
      // avint_bandejas_lancamentos) — ignorada aqui SEM alerta de erro.
      const { tag, comentario } = splitComentarioEscopo(tarefa.nome)
      if (ehTarefaBandeja(comentario)) continue

      // Comentário identifica sub-etapa(s) específica(s) (içamento/
      // alinhamento/fixação/fechamento, ver item 2 do pedido): o %
      // reportado vale SÓ pra essas — 1 linha bruta por sub-etapa
      // reconhecida. Sem comentário (ou comentário não reconhecido), a
      // tarefa vale pro equipamento INTEIRO, como antes (subEtapa
      // 'montagem').
      const subEtapasIdentificadas = identificarSubEtapasEquipamento(comentario)
      if (subEtapasIdentificadas.length > 0) {
        for (const subEtapa of subEtapasIdentificadas) {
          brutos.push({
            tipo: 'equipamento',
            material: null,
            grupoSistema: familia?.nome ?? null,
            nomeOriginal: tag,
            comentario,
            subEtapa,
            percentualReportado,
            percentualPrevisto: tarefa.previstoEap,
          })
        }
      } else {
        brutos.push({
          tipo: 'equipamento',
          material: null,
          grupoSistema: familia?.nome ?? null,
          nomeOriginal: tag,
          comentario,
          subEtapa: 'montagem',
          percentualReportado,
          percentualPrevisto: tarefa.previstoEap,
        })
      }
      continue
    }

    // Caso C: TUBULAÇÃO — folha é uma LINE NUMBER; ancestral imediato é o
    // grupo/sistema (Processo, Vapor, ...), o próximo é FABRICAÇÃO ou
    // MONTAGEM.
    const indiceEtapa = cadeia.findIndex((t) => {
      const n = normalizar(t.nome)
      return ehEtapaFabricacao(n) || ehEtapaMontagem(n)
    })
    if (indiceEtapa !== -1) {
      const nomeEtapa = normalizar(cadeia[indiceEtapa].nome)
      const subEtapa = ehEtapaFabricacao(nomeEtapa) ? 'fabricacao' : 'montagem'
      const grupoSistema = indiceEtapa > 0 ? cadeia[indiceEtapa - 1].nome : null
      brutos.push({
        tipo: 'tubulacao',
        material,
        grupoSistema,
        nomeOriginal: tarefa.nome,
        subEtapa,
        percentualReportado,
        percentualPrevisto: tarefa.previstoEap,
      })
      continue
    }
    // Não casou em nenhuma estrutura conhecida (ex.: alguma seção do
    // próprio WBS fora do padrão FABRICAÇÃO/MONTAGEM/SUPORTES/
    // EQUIPAMENTOS) — ignora silenciosamente, mesmo espírito de MARCOS.
  }

  return combinarPinturaEmSuportes(brutos)
}

/**
 * Funde "PINTURA DE SUPORTES" dentro de "MONTAGEM DE SUPORTES" na
 * proporção 30/10 (ver item 1.3) quando o CR trouxer as duas tarefas
 * separadas pro mesmo material; quando só uma das duas existir, usa ela
 * sozinha como "montagem" (sem o ajuste de proporção — não há o que
 * combinar).
 */
function combinarPinturaEmSuportes(brutos) {
  const porMaterial = new Map()
  const resultado = []

  for (const item of brutos) {
    if (item.tipo !== 'suporte') {
      resultado.push({ ...item, etapa: item.subEtapa })
      continue
    }
    const chaveMaterial = item.material ?? '—'
    if (!porMaterial.has(chaveMaterial)) porMaterial.set(chaveMaterial, {})
    porMaterial.get(chaveMaterial)[item.subEtapa] = item
  }

  for (const [material, porEtapa] of porMaterial) {
    const materialFinal = material === '—' ? null : material
    // Nome CANÔNICO pro casamento com a base de massas — precisa ser
    // "Suportes (Carbono)"/"Suportes (Inox)" (mesmo rótulo usado em
    // avintMcSbendParse.js/avintMcQualisoldaParse.js), nunca o nome bruto
    // da tarefa do CR ("FABRICAÇÃO DE SUPORTES" etc.), que não identifica
    // o item da base nenhum.
    const nomeCanonico = `Suportes (${materialFinal === 'carbono' ? 'Carbono' : 'Inox'})`

    if (porEtapa.fabricacao) {
      resultado.push({ ...porEtapa.fabricacao, etapa: 'fabricacao', material: materialFinal, nomeOriginal: nomeCanonico })
    }
    const montagem = porEtapa.montagem
    const pintura = porEtapa.pintura
    if (montagem && pintura) {
      const percentualReportado =
        montagem.percentualReportado * PESO_FIXACAO_DENTRO_MONTAGEM + pintura.percentualReportado * PESO_PINTURA_DENTRO_MONTAGEM
      const previstos = [montagem.percentualPrevisto, pintura.percentualPrevisto].filter((v) => v !== null && v !== undefined)
      const percentualPrevisto = previstos.length
        ? montagem.percentualPrevisto * PESO_FIXACAO_DENTRO_MONTAGEM + (pintura.percentualPrevisto ?? 0) * PESO_PINTURA_DENTRO_MONTAGEM
        : null
      resultado.push({
        tipo: 'suporte',
        material: materialFinal,
        grupoSistema: null,
        nomeOriginal: nomeCanonico,
        etapa: 'montagem',
        percentualReportado,
        percentualPrevisto,
      })
    } else if (montagem || pintura) {
      const unico = montagem || pintura
      resultado.push({ ...unico, etapa: 'montagem', material: materialFinal, nomeOriginal: nomeCanonico })
    }
  }

  return resultado
}

/** Lê o arquivo (File/Blob) como texto e extrai — ponto de entrada usado pelo worker. */
export async function parseAvintXml(arquivo, opcoes) {
  const texto = await arquivo.text()
  return parseAvintXmlTexto(texto, opcoes)
}
