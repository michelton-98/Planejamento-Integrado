import { useEffect, useMemo, useState } from 'react'
import Spinner from '../Spinner'
import {
  EAP_EQUIPAMENTOS,
  EAP_EQUIPAMENTOS_CODIGO_EXTRA,
  EAP_TUBULACAO_SISTEMAS,
  TUBULACAO_MATERIAL_CODIGO,
  TUBULACAO_MATERIAL_TITULO,
  TUBULACAO_SISTEMA_CODIGO_EXTRA,
  classificarEquipamento,
  classificarTubulacao,
  resolverDuplicatasEquipamento,
} from '../../lib/avintEap'
import {
  CATEGORIA_EQUIP_LABEL,
  FAIXA_LABEL,
  FASES_AVINT,
  MATERIAL_LABEL,
  categoriaEquipamentoEfetiva,
  empresasDaFase,
  formatarDataBR,
  formatarKg,
  formatarPercentual,
  listarQuartasFeiras,
  tituloFase,
} from '../../lib/avintConfig'
import { fetchAlertas, fetchDadosIndicadoresFase } from '../../lib/avintData'
import { calcularSnapshot, construirLinhasDoTempo, construirLinhasDoTempoBaseline, construirLinhasDoTempoBandejas } from '../../lib/avintIndicadores'
import AvintAlertaPopover from './AvintAlertaPopover'

// Árvore da aba Fluxos — EAP PADRÃO igual ao CR da SB END de Inox e
// Equipamentos (Fase II), a mesma pra Fase I e Fase II (ver padronização
// da EAP: item 1 do pedido). Classificação de item -> família/sistema fica
// toda em src/lib/avintEap.js (puro, sem React/Supabase); aqui só a
// montagem do esqueleto (com os grupos vazios aparecendo) + agregação de
// massa/realizado pra exibição.

function criarContainer(codigo, titulo, extra = {}) {
  return { tipo: 'container', codigo, titulo, filhos: new Map(), massaEtapa: 0, massaRealizada: 0, ...extra }
}

/** Monta o esqueleto COMPLETO da EAP (todos os grupos, mesmo vazios) — idêntico pras 2 fases, ver item 4 do pedido ("mostre todos os grupos, mesmo os vazios, pra árvore ser idêntica entre Fase I e Fase II"). */
function criarEsqueletoEap() {
  const raiz = criarContainer('', 'raiz')

  raiz.filhos.set('MARCOS', criarContainer('1', 'Marcos', { informativo: true }))

  const equipamentos = criarContainer('2', 'Equipamentos')
  for (const familia of EAP_EQUIPAMENTOS) {
    const contFamilia = criarContainer(familia.codigo, familia.titulo)
    for (const sub of familia.subgrupos ?? []) {
      contFamilia.filhos.set(sub.chave, criarContainer(sub.codigo, sub.titulo))
    }
    equipamentos.filhos.set(familia.chave, contFamilia)
  }
  raiz.filhos.set('EQUIPAMENTOS', equipamentos)

  const tubulacao = criarContainer('3', 'Tubulação')
  for (const etapa of [
    { chave: 'FABRICAÇÃO', codigo: '3.1', titulo: 'Fabricação' },
    { chave: 'MONTAGEM', codigo: '3.2', titulo: 'Montagem' },
  ]) {
    const contEtapa = criarContainer(etapa.codigo, etapa.titulo)
    for (const material of ['inox', 'carbono']) {
      const codigoMaterial = `${etapa.codigo}.${TUBULACAO_MATERIAL_CODIGO[material]}`
      const contMaterial = criarContainer(codigoMaterial, TUBULACAO_MATERIAL_TITULO[material])
      for (const sistema of EAP_TUBULACAO_SISTEMAS[material]) {
        contMaterial.filhos.set(sistema.chave, criarContainer(`${codigoMaterial}.${sistema.codigo}`, sistema.titulo))
      }
      contEtapa.filhos.set(material, contMaterial)
    }
    tubulacao.filhos.set(etapa.chave, contEtapa)
  }
  raiz.filhos.set('TUBULAÇÃO', tubulacao)

  const suportes = criarContainer('4', 'Suportes')
  suportes.filhos.set('FABRICAÇÃO', criarContainer('4.1', 'Fabricação dos suportes'))
  suportes.filhos.set('MONTAGEM', criarContainer('4.2', 'Montagem dos suportes'))
  raiz.filhos.set('SUPORTES', suportes)

  return raiz
}

/** Caminha/auto-vivifica (pros grupos-escape "A classificar"/"Outros", que não fazem parte da EAP padrão — ver avintEap.js) e encaixa a folha no fim do caminho. */
function inserir(raiz, caminho, leaf) {
  let atual = raiz
  for (const parte of caminho) {
    if (!atual.filhos.has(parte.chave)) atual.filhos.set(parte.chave, criarContainer(parte.codigo, parte.titulo))
    atual = atual.filhos.get(parte.chave)
  }
  leaf.codigoPai = atual.codigo
  atual.filhos.set(leaf.chave, leaf)
}

function construirArvore(fase, itens, snapshot, alertasPorChave) {
  const infoPorItemEtapa = new Map(snapshot.porItem.map((l) => [`${l.itemId}|${l.etapa}`, l]))

  function noLeaf(item, etapa, tagExibicao) {
    const info = infoPorItemEtapa.get(`${item.id}|${etapa}`)
    return {
      tipo: 'leaf',
      chave: `${item.id}|${etapa}`,
      titulo: item.tipo === 'suporte' ? `Suportes (${MATERIAL_LABEL[item.material] ?? item.material})` : (tagExibicao ?? item.nome),
      // Selo "Condensador Evaporativo" no item — a categoria nova só afeta
      // Visão Geral/indicadores, não a família da EAP (ver pedido "Empresa
      // Citrotec", item 1: E-720 continua em TROCADORES DE CALOR).
      categoriaBadge: item.tipo === 'equipamento' && categoriaEquipamentoEfetiva(item) === 'condensador_evaporativo' ? CATEGORIA_EQUIP_LABEL.condensador_evaporativo : null,
      item,
      etapa,
      diametro: item.diametro,
      massaEtapa: info?.massaEtapa ?? 0,
      massaRealizada: info?.massaRealizada ?? 0,
      percentual: info?.percentual ?? 0,
      percentualReportado: info?.percentualReportado ?? 0,
      empresas: info?.empresas ?? [],
      ultimoEnvio: info?.ultimoEnvio ?? null,
      // Alertas ABERTOS deste item (ver item 3 do pedido "Correções no
      // Avanço Integrado + Bandejas": cartão interativo ao clicar no ⚠) —
      // guarda os objetos de verdade (não só um boolean) pra alimentar o
      // popover sem precisar buscar de novo.
      alertasAbertos: alertasPorChave.get(item.chave_normalizada) ?? [],
      // Comentário de escopo (item 1 do pedido "Ajuste no casamento dos CRs
      // + Bandejas", ex. "alinhamento e fixação") — reconstituído a partir
      // de item_nome_bruto (ver splitComentarioEscopo/construirLinhasDoTempo).
      comentarios: info?.comentarios ?? [],
    }
  }

  const raiz = criarEsqueletoEap()
  const overridesDuplicatas = resolverDuplicatasEquipamento(itens.filter((i) => i.tipo === 'equipamento'))

  for (const item of itens) {
    if (item.tipo === 'equipamento') {
      const classif = classificarEquipamento(fase, item, overridesDuplicatas.get(item.id))
      const caminho = [{ chave: 'EQUIPAMENTOS', codigo: '2', titulo: 'Equipamentos' }]
      const familiaEntry = EAP_EQUIPAMENTOS.find((f) => f.chave === classif.familia)
      if (familiaEntry) {
        caminho.push({ chave: familiaEntry.chave, codigo: familiaEntry.codigo, titulo: familiaEntry.titulo })
        const subEntry = familiaEntry.subgrupos?.find((s) => s.chave === classif.subgrupo)
        if (subEntry) caminho.push({ chave: subEntry.chave, codigo: subEntry.codigo, titulo: subEntry.titulo })
      } else {
        caminho.push({ chave: classif.familia, codigo: EAP_EQUIPAMENTOS_CODIGO_EXTRA.codigo, titulo: EAP_EQUIPAMENTOS_CODIGO_EXTRA.titulo })
      }
      inserir(raiz, caminho, noLeaf(item, 'montagem', classif.tagExibicao))
    } else if (item.tipo === 'tubulacao') {
      const classif = classificarTubulacao(fase, item)
      const sistemas = EAP_TUBULACAO_SISTEMAS[item.material] ?? []
      const sistemaEntry = sistemas.find((s) => s.chave === classif.sistema)
      for (const etapaInfo of [
        { chave: 'FABRICAÇÃO', codigo: '3.1', etapa: 'fabricacao' },
        { chave: 'MONTAGEM', codigo: '3.2', etapa: 'montagem' },
      ]) {
        const codigoMaterial = `${etapaInfo.codigo}.${TUBULACAO_MATERIAL_CODIGO[item.material] ?? '?'}`
        const caminho = [
          { chave: 'TUBULAÇÃO', codigo: '3', titulo: 'Tubulação' },
          { chave: etapaInfo.chave, codigo: etapaInfo.codigo, titulo: etapaInfo.chave === 'FABRICAÇÃO' ? 'Fabricação' : 'Montagem' },
          { chave: item.material, codigo: codigoMaterial, titulo: TUBULACAO_MATERIAL_TITULO[item.material] ?? item.material },
        ]
        caminho.push(
          sistemaEntry
            ? { chave: sistemaEntry.chave, codigo: `${codigoMaterial}.${sistemaEntry.codigo}`, titulo: sistemaEntry.titulo }
            : { chave: classif.sistema, codigo: `${codigoMaterial}.${TUBULACAO_SISTEMA_CODIGO_EXTRA.codigo}`, titulo: TUBULACAO_SISTEMA_CODIGO_EXTRA.titulo },
        )
        inserir(raiz, caminho, noLeaf(item, etapaInfo.etapa))
      }
    } else {
      for (const etapaInfo of [
        { chave: 'FABRICAÇÃO', codigo: '4.1', etapa: 'fabricacao' },
        { chave: 'MONTAGEM', codigo: '4.2', etapa: 'montagem' },
      ]) {
        inserir(
          raiz,
          [
            { chave: 'SUPORTES', codigo: '4', titulo: 'Suportes' },
            { chave: etapaInfo.chave, codigo: etapaInfo.codigo, titulo: etapaInfo.chave === 'FABRICAÇÃO' ? 'Fabricação dos suportes' : 'Montagem dos suportes' },
          ],
          noLeaf(item, etapaInfo.etapa),
        )
      }
    }
  }

  // Ordena folhas: tubulação por ∅ decrescente + nome; equipamentos por TAG — ver item 1 do pedido ("regras de exibição").
  function ordenarRecursivo(no) {
    if (no.tipo !== 'container') return
    const filhosArray = [...no.filhos.values()]
    const todasFolhas = filhosArray.length > 0 && filhosArray.every((f) => f.tipo === 'leaf')
    if (todasFolhas) {
      const tipoItem = filhosArray[0].item.tipo
      if (tipoItem === 'tubulacao') {
        filhosArray.sort((a, b) => (b.diametro ?? -1) - (a.diametro ?? -1) || a.titulo.localeCompare(b.titulo, 'pt-BR'))
      } else {
        filhosArray.sort((a, b) => a.titulo.localeCompare(b.titulo, 'pt-BR', { numeric: true }))
      }
      no.filhos = new Map(filhosArray.map((f) => [f.chave, f]))
    } else {
      for (const filho of no.filhos.values()) ordenarRecursivo(filho)
    }
  }
  ordenarRecursivo(raiz)

  // Agrega massa/realizado de baixo pra cima + conta FOLHAS recursivamente
  // (não só os filhos diretos — uma família com subgrupo, ex. "Colunas"
  // com "Torres com bandejas" dentro, tem mais itens físicos do que filhos
  // diretos no Map).
  function agregar(no) {
    if (no.tipo === 'leaf') return { massaEtapa: no.massaEtapa, massaRealizada: no.massaRealizada, totalFolhas: 1, alertas: no.alertasAbertos }
    let massaEtapa = 0
    let massaRealizada = 0
    let totalFolhas = 0
    let alertas = []
    for (const filho of no.filhos.values()) {
      const r = agregar(filho)
      massaEtapa += r.massaEtapa
      massaRealizada += r.massaRealizada
      totalFolhas += r.totalFolhas
      alertas = alertas.concat(r.alertas)
    }
    no.massaEtapa = massaEtapa
    no.massaRealizada = massaRealizada
    no.percentual = massaEtapa > 0 ? (massaRealizada / massaEtapa) * 100 : 0
    no.totalFolhas = totalFolhas
    // Alertas de TODOS os descendentes (não só filhos diretos — ver
    // comentário acima sobre família com subgrupo) — pro ⚠ do grupo (item
    // 3 do pedido: "mostre o ⚠ com o número de alertas abertos dos itens
    // filhos").
    no.alertasAbertos = alertas
    return { massaEtapa, massaRealizada, totalFolhas, alertas }
  }
  agregar(raiz)

  return raiz
}

function filtrarArvore(no, predicadoLeaf) {
  if (no.tipo === 'leaf') return predicadoLeaf(no) ? no : null
  if (no.informativo) return { ...no } // MARCOS: nunca filtrado (não tem itens de massa) nem escondido
  const filhosFiltrados = new Map()
  for (const [chave, filho] of no.filhos) {
    const resultado = filtrarArvore(filho, predicadoLeaf)
    if (resultado) filhosFiltrados.set(chave, resultado)
  }
  // Esconde só quem ficou vazio POR CAUSA do filtro — grupo que já nasceu
  // vazio (0 itens na base, ver item 4 do pedido: "mostre todos os grupos,
  // mesmo os vazios") continua aparecendo.
  if (filhosFiltrados.size === 0 && no.filhos.size > 0) return null
  return { ...no, filhos: filhosFiltrados }
}

const GRID_COLUNAS = '84px minmax(220px,3fr) 56px 110px 72px 72px 110px 1fr 86px 28px'

function BarraProgresso({ percentual }) {
  const pct = Math.max(0, Math.min(100, percentual ?? 0))
  const cor = pct >= 100 ? '#178a54' : pct > 0 ? '#2f6fed' : '#c7ccd1'
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-gray-100 dark:bg-slate-700">
      <div className="h-full rounded-full" style={{ width: `${pct}%`, backgroundColor: cor }} />
    </div>
  )
}

/**
 * Posição do popover de alertas ancorada perto do ⚠ clicado (item 3 do
 * pedido) — clampada pra não estourar a viewport. `null` em telas
 * estreitas (< 640px): o popover vira painel fixo na parte de baixo (ver
 * AvintAlertaPopover.jsx), não faz sentido ancorar perto de um elemento
 * que pode estar fora da área visível depois de rolar.
 */
function calcularAnchorPos(elemento) {
  if (typeof window === 'undefined' || window.innerWidth < 640) return null
  const rect = elemento.getBoundingClientRect()
  const larguraPopover = 384
  const alturaEstimada = 320
  let left = rect.left
  let top = rect.bottom + 4
  if (left + larguraPopover > window.innerWidth - 16) left = Math.max(16, window.innerWidth - larguraPopover - 16)
  if (top + alturaEstimada > window.innerHeight - 16) top = Math.max(16, rect.top - alturaEstimada - 4)
  return { top, left }
}

/** Botão ⚠ interativo (item 3 do pedido "Correções no Avanço Integrado +
 * Bandejas") — foco por teclado + aria-label, abre o popover de alertas
 * ancorado nesta linha. `contagem` > 1 mostra o número (linha de
 * grupo: soma dos filhos). */
function BotaoAlerta({ alertas, titulo, onAbrir }) {
  if (!alertas || alertas.length === 0) return null
  return (
    <button
      type="button"
      title={`${alertas.length} alerta${alertas.length === 1 ? '' : 's'} aberto${alertas.length === 1 ? '' : 's'}`}
      aria-label={`${alertas.length} alerta${alertas.length === 1 ? '' : 's'} aberto${alertas.length === 1 ? '' : 's'} em ${titulo} — abrir detalhes`}
      onClick={(e) => {
        e.stopPropagation()
        onAbrir(alertas, titulo, e.currentTarget)
      }}
      className="shrink-0 rounded px-1 text-alert hover:bg-alert/10 focus:outline-none focus:ring-2 focus:ring-alert/50"
    >
      ⚠{alertas.length > 1 ? <span className="ml-0.5 text-[11px] font-semibold">{alertas.length}</span> : null}
    </button>
  )
}

function No({ no, nivel, forcarAberto, onAbrirAlertas }) {
  const [aberto, setAberto] = useState(nivel < 1)
  const estaAberto = forcarAberto !== null ? forcarAberto : aberto

  if (no.tipo === 'leaf') {
    const cor = no.percentual >= 100 ? '#178a54' : no.percentual > 0 ? '#2f6fed' : '#8a949e'
    const empresasTexto = no.empresas.length > 0 ? no.empresas.map((e) => e.empresa).join(', ') : '—'
    return (
      <div
        className="grid items-center gap-2 border-b border-gray-50 px-2 py-2 text-sm dark:border-slate-700/50"
        style={{ gridTemplateColumns: GRID_COLUNAS }}
      >
        <span className="truncate text-xs text-gray-400" title={no.codigoPai}>
          {no.codigoPai}
        </span>
        <div className="flex min-w-0 items-center gap-2" style={{ paddingLeft: nivel * 16 }}>
          <BotaoAlerta alertas={no.alertasAbertos} titulo={no.titulo} onAbrir={onAbrirAlertas} />
          <span className="truncate text-gray-700 dark:text-slate-300" title={no.titulo}>
            {no.titulo}
          </span>
          {no.categoriaBadge && (
            <span className="shrink-0 rounded-full bg-sky-100 px-2 py-0.5 text-[10px] font-medium text-sky-700 dark:bg-sky-900/40 dark:text-sky-300">
              {no.categoriaBadge}
            </span>
          )}
          {no.comentarios?.length > 0 && (
            <span
              className="shrink-0 truncate text-[11px] italic text-gray-400 dark:text-slate-500"
              title={no.comentarios.join(' · ')}
            >
              ({no.comentarios.join(' · ')})
            </span>
          )}
        </div>
        <span className="text-xs text-gray-400">{no.diametro ? `∅${no.diametro}"` : '—'}</span>
        <span className="text-right text-xs text-gray-400">{formatarKg(no.massaEtapa)} kg</span>
        <span className="text-right text-xs text-gray-400" title="% reportado (antes da regra dos 80% em equipamentos)">
          {formatarPercentual(no.percentualReportado, 1)}
        </span>
        <span className="text-right text-xs font-medium" style={{ color: cor }} title="% considerado">
          {formatarPercentual(no.percentual, 1)}
        </span>
        <span className="text-right text-xs text-gray-400">{formatarKg(no.massaRealizada)} kg</span>
        <span className="truncate text-xs text-gray-400" title={empresasTexto}>
          {empresasTexto}
        </span>
        <span className="text-right text-xs text-gray-400">{formatarDataBR(no.ultimoEnvio)}</span>
        <span />
      </div>
    )
  }

  if (no.informativo) {
    return (
      <div className="grid items-center gap-2 border-b border-gray-100 px-2 py-2 text-sm text-gray-400 dark:border-slate-700 dark:text-slate-500" style={{ gridTemplateColumns: GRID_COLUNAS }}>
        <span className="text-xs">{no.codigo}</span>
        <span className="italic">{no.titulo} <span className="text-xs">(apenas numeração da SB END — sem itens de massa)</span></span>
      </div>
    )
  }

  const vazio = no.filhos.size === 0
  // Linha de grupo: precisa aninhar o botão ⚠ (item 3 do pedido) dentro da
  // área clicável de expandir/recolher — <button> dentro de <button> é
  // HTML inválido, por isso esta linha virou um <div role="button"> com
  // onKeyDown próprio (Enter/Espaço), não mais um <button> nativo.
  return (
    <div>
      <div
        role="button"
        tabIndex={vazio ? -1 : 0}
        onClick={() => !vazio && setAberto((a) => !a)}
        onKeyDown={(e) => {
          if (!vazio && (e.key === 'Enter' || e.key === ' ')) {
            e.preventDefault()
            setAberto((a) => !a)
          }
        }}
        aria-disabled={vazio}
        className={`grid w-full items-center gap-2 border-b border-gray-100 px-2 py-2 text-left text-sm font-medium dark:border-slate-700 ${vazio ? 'cursor-default' : 'cursor-pointer hover:bg-gray-50 dark:hover:bg-slate-700/40'}`}
        style={{ gridTemplateColumns: GRID_COLUNAS }}
      >
        <span className="text-xs text-gray-400">{no.codigo}</span>
        <span className="flex min-w-0 items-center gap-2" style={{ paddingLeft: nivel * 16 }}>
          {!vazio && <span className={`inline-block shrink-0 transition-transform ${estaAberto ? 'rotate-90' : ''}`}>▶</span>}
          <BotaoAlerta
            alertas={no.alertasAbertos}
            titulo={no.titulo}
            onAbrir={(alertas, titulo, elemento) => {
              // Alerta de GRUPO (item 3 do pedido): expande o grupo + liga o
              // filtro "Só com alerta" (reaproveita o mecanismo já existente
              // de filtrar a árvore inteira) além de abrir o popover.
              setAberto(true)
              onAbrirAlertas(alertas, titulo, elemento, true)
            }}
          />
          <span className={`truncate ${vazio ? 'text-gray-400 dark:text-slate-500' : 'text-navy dark:text-slate-100'}`}>{no.titulo}</span>
          <span className="shrink-0 text-xs font-normal text-gray-400">
            ({no.totalFolhas} {no.totalFolhas === 1 ? 'item' : 'itens'})
          </span>
        </span>
        <span />
        <span className="text-right text-xs text-gray-400">{formatarKg(no.massaEtapa)} kg</span>
        <span />
        <span className="flex flex-col items-end gap-1">
          <span className="text-xs font-semibold text-navy dark:text-slate-100">{formatarPercentual(no.percentual, 1)}</span>
          {!vazio && <BarraProgresso percentual={no.percentual} />}
        </span>
        <span className="text-right text-xs text-gray-400">{formatarKg(no.massaRealizada)} kg</span>
        <span />
        <span />
        <span />
      </div>
      {estaAberto && !vazio && (
        <div>
          {[...no.filhos.values()].map((filho) => (
            <No key={filho.chave ?? filho.titulo} no={filho} nivel={nivel + 1} forcarAberto={forcarAberto} onAbrirAlertas={onAbrirAlertas} />
          ))}
        </div>
      )}
    </div>
  )
}

export default function AvintFluxos({ dataReferencia, onMudarData, usuario, podeTratar = false }) {
  const [fase, setFase] = useState(FASES_AVINT[0].chave)
  const quartas = useMemo(() => listarQuartasFeiras(), [])
  const [dados, setDados] = useState(null)
  const [alertas, setAlertas] = useState([])
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState(null)

  const [busca, setBusca] = useState('')
  const [filtroMaterial, setFiltroMaterial] = useState('')
  const [filtroFaixa, setFiltroFaixa] = useState('')
  const [filtroEmpresa, setFiltroEmpresa] = useState('')
  const [soComAlerta, setSoComAlerta] = useState(false)
  const [soNaoIniciados, setSoNaoIniciados] = useState(false)
  const [forcarAberto, setForcarAberto] = useState(null)

  // Popover de alertas (item 3 do pedido "Correções no Avanço Integrado +
  // Bandejas") — guarda só os IDs (não os objetos): o popover deriva a
  // lista de alertas AO VIVO de `alertas` a cada render, então "Marcar
  // como tratado" atualiza o cartão na hora (sem recarregar a página) e
  // fecha sozinho quando o último alerta daquele item é tratado.
  const [popover, setPopover] = useState(null) // { alertaIds, titulo, anchorPos } | null

  function handleAbrirAlertas(alertasDoItem, titulo, elemento, isGrupo = false) {
    const alertaIds = alertasDoItem.map((a) => a.id)
    const anchorPos = calcularAnchorPos(elemento)
    setPopover({ alertaIds, titulo, anchorPos })
    // Grupo (item 3 do pedido: "ao clicar, expanda o grupo e filtre os
    // filhos com alerta") — reaproveita o filtro "Só com alerta" já
    // existente em vez de implementar um filtro de subárvore separado.
    if (isGrupo) setSoComAlerta(true)
  }

  function handleTratado() {
    // tratarAlerta já gravou no banco (ver AvintAlertaPopover) — aqui só
    // remove da lista local (buscamos só status:'aberto'), que recalcula a
    // árvore e o próprio popover (derivado de `alertas`) automaticamente.
    fetchAlertas(fase, { status: 'aberto' }).then(setAlertas)
  }

  useEffect(() => {
    let ativo = true
    setCarregando(true)
    setErro(null)
    Promise.all([fetchDadosIndicadoresFase(fase), fetchAlertas(fase, { status: 'aberto' })])
      .then(([d, a]) => {
        if (!ativo) return
        setDados(d)
        setAlertas(a)
      })
      .catch((err) => ativo && setErro(err.message))
      .finally(() => ativo && setCarregando(false))
    return () => {
      ativo = false
    }
  }, [fase])

  const arvore = useMemo(() => {
    if (!dados?.baseAtiva) return null
    const linhasDoTempo = construirLinhasDoTempo(dados)
    const baselineLinhasDoTempo = construirLinhasDoTempoBaseline(dados)
    const bandejaLinhasDoTempo = construirLinhasDoTempoBandejas(dados.lancamentosBandejas)
    const snapshot = calcularSnapshot({ itens: dados.baseAtiva.itens, linhasDoTempo, baselineLinhasDoTempo, bandejaLinhasDoTempo }, dataReferencia)
    const alertasPorChave = new Map()
    for (const a of alertas) {
      if (!a.item_chave) continue
      if (!alertasPorChave.has(a.item_chave)) alertasPorChave.set(a.item_chave, [])
      alertasPorChave.get(a.item_chave).push(a)
    }
    return construirArvore(fase, dados.baseAtiva.itens, snapshot, alertasPorChave)
  }, [fase, dados, alertas, dataReferencia])

  const arvoreFiltrada = useMemo(() => {
    if (!arvore) return null
    const buscaNorm = busca.trim().toUpperCase()
    return filtrarArvore(arvore, (leaf) => {
      if (buscaNorm && !leaf.titulo.toUpperCase().includes(buscaNorm)) return false
      if (filtroMaterial && leaf.item.material !== filtroMaterial) return false
      if (filtroFaixa && leaf.item.faixa !== filtroFaixa) return false
      if (filtroEmpresa && !leaf.empresas.some((e) => e.empresa === filtroEmpresa)) return false
      if (soComAlerta && leaf.alertasAbertos.length === 0) return false
      if (soNaoIniciados && leaf.percentual > 0) return false
      return true
    })
  }, [arvore, busca, filtroMaterial, filtroFaixa, filtroEmpresa, soComAlerta, soNaoIniciados])

  // Popover deriva a lista AO VIVO de `alertas` (ver handleTratado) — some
  // sozinho quando o último alerta daquele item é tratado.
  const alertasDoPopover = useMemo(() => {
    if (!popover) return []
    const idsSet = new Set(popover.alertaIds)
    return alertas.filter((a) => idsSet.has(a.id))
  }, [popover, alertas])

  useEffect(() => {
    if (popover && alertasDoPopover.length === 0) setPopover(null)
  }, [popover, alertasDoPopover])

  if (erro) return <p className="text-sm text-alert">{erro}</p>

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex gap-1 rounded-lg bg-gray-100 p-1 dark:bg-slate-900">
          {FASES_AVINT.map((f) => (
            <button
              key={f.chave}
              type="button"
              onClick={() => setFase(f.chave)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium ${
                fase === f.chave ? 'bg-white text-navy shadow dark:bg-slate-700 dark:text-slate-100' : 'text-gray-500 dark:text-slate-400'
              }`}
            >
              {f.titulo}
            </button>
          ))}
        </div>
        <select
          className="rounded-lg border border-gray-300 bg-white px-2 py-1.5 text-sm dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100"
          value={dataReferencia}
          onChange={(e) => onMudarData(e.target.value)}
        >
          {quartas.map((q) => (
            <option key={q.iso} value={q.iso}>
              {q.br}
            </option>
          ))}
        </select>
      </div>

      <div className="flex flex-wrap items-center gap-2 rounded-2xl bg-white p-3 shadow-md shadow-gray-200/70 dark:bg-slate-800 dark:shadow-black/30">
        <input
          type="text"
          placeholder="Buscar por TAG/linha..."
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
          className="min-w-[180px] flex-1 rounded-lg border border-gray-300 px-3 py-1.5 text-sm dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100"
        />
        <select value={filtroMaterial} onChange={(e) => setFiltroMaterial(e.target.value)} className="rounded-lg border border-gray-300 px-2 py-1.5 text-sm dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100">
          <option value="">Material: todos</option>
          <option value="carbono">Carbono</option>
          <option value="inox">Inox</option>
        </select>
        <select value={filtroFaixa} onChange={(e) => setFiltroFaixa(e.target.value)} className="rounded-lg border border-gray-300 px-2 py-1.5 text-sm dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100">
          <option value="">Faixa: todas</option>
          <option value="ate18">{FAIXA_LABEL.ate18}</option>
          <option value="maior18">{FAIXA_LABEL.maior18}</option>
        </select>
        <select value={filtroEmpresa} onChange={(e) => setFiltroEmpresa(e.target.value)} className="rounded-lg border border-gray-300 px-2 py-1.5 text-sm dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100">
          <option value="">Empresa: todas</option>
          {empresasDaFase(fase).map((e) => (
            <option key={e} value={e}>
              {e}
            </option>
          ))}
        </select>
        <label className="flex items-center gap-1 text-xs text-gray-600 dark:text-slate-300">
          <input type="checkbox" checked={soComAlerta} onChange={(e) => setSoComAlerta(e.target.checked)} /> Só com alerta
        </label>
        <label className="flex items-center gap-1 text-xs text-gray-600 dark:text-slate-300">
          <input type="checkbox" checked={soNaoIniciados} onChange={(e) => setSoNaoIniciados(e.target.checked)} /> Só não iniciados
        </label>
        <div className="ml-auto flex gap-2">
          <button type="button" onClick={() => setForcarAberto(true)} className="rounded-lg border border-gray-300 px-2 py-1 text-xs dark:border-slate-600">
            Expandir tudo
          </button>
          <button type="button" onClick={() => setForcarAberto(false)} className="rounded-lg border border-gray-300 px-2 py-1 text-xs dark:border-slate-600">
            Recolher tudo
          </button>
        </div>
      </div>

      <div className="overflow-x-auto rounded-2xl bg-white p-2 shadow-md shadow-gray-200/70 dark:bg-slate-800 dark:shadow-black/30">
        <div className="min-w-[960px]">
          <div
            className="grid items-center gap-2 border-b border-gray-200 px-2 pb-2 text-[11px] font-semibold uppercase tracking-wide text-gray-400 dark:border-slate-600 dark:text-slate-500"
            style={{ gridTemplateColumns: GRID_COLUNAS }}
          >
            <span>Código EAP</span>
            <span>Item</span>
            <span className="text-right">∅</span>
            <span className="text-right">Massa etapa</span>
            <span className="text-right">% rep.</span>
            <span className="text-right">% cons.</span>
            <span className="text-right">Realizado</span>
            <span>Empresa(s)</span>
            <span className="text-right">Último envio</span>
            <span />
          </div>
          {carregando ? (
            <div className="flex items-center gap-2 p-4 text-sm text-gray-500 dark:text-slate-400">
              <Spinner className="h-4 w-4" /> Carregando...
            </div>
          ) : !dados?.baseAtiva ? (
            <p className="p-4 text-sm text-gray-500 dark:text-slate-400">{tituloFase(fase)} ainda não tem Base de massas importada.</p>
          ) : !arvoreFiltrada || ![...arvoreFiltrada.filhos.values()].some((no) => !no.informativo) ? (
            <p className="p-4 text-sm text-gray-500 dark:text-slate-400">Nenhum item casa com os filtros selecionados.</p>
          ) : (
            <div key={forcarAberto === null ? 'livre' : String(forcarAberto)}>
              {[...arvoreFiltrada.filhos.values()].map((no) => (
                <No key={no.chave ?? no.titulo} no={no} nivel={0} forcarAberto={forcarAberto} onAbrirAlertas={handleAbrirAlertas} />
              ))}
            </div>
          )}
        </div>
      </div>
      {popover && (
        <AvintAlertaPopover
          alertas={alertasDoPopover}
          podeTratar={podeTratar}
          usuario={usuario}
          anchorPos={popover.anchorPos}
          titulo={popover.titulo}
          onClose={() => setPopover(null)}
          onTratado={handleTratado}
        />
      )}
    </div>
  )
}
