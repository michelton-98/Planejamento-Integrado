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

function construirArvore(fase, itens, snapshot, chavesComAlerta) {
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
      temAlerta: chavesComAlerta.has(item.chave_normalizada),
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
    if (no.tipo === 'leaf') return { massaEtapa: no.massaEtapa, massaRealizada: no.massaRealizada, totalFolhas: 1 }
    let massaEtapa = 0
    let massaRealizada = 0
    let totalFolhas = 0
    for (const filho of no.filhos.values()) {
      const r = agregar(filho)
      massaEtapa += r.massaEtapa
      massaRealizada += r.massaRealizada
      totalFolhas += r.totalFolhas
    }
    no.massaEtapa = massaEtapa
    no.massaRealizada = massaRealizada
    no.percentual = massaEtapa > 0 ? (massaRealizada / massaEtapa) * 100 : 0
    no.totalFolhas = totalFolhas
    return { massaEtapa, massaRealizada, totalFolhas }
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

function No({ no, nivel, forcarAberto }) {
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
          {no.temAlerta && (
            <span title="Há alertas relacionados a este item" className="text-alert">
              ⚠
            </span>
          )}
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
  return (
    <div>
      <button
        type="button"
        onClick={() => !vazio && setAberto((a) => !a)}
        disabled={vazio}
        className={`grid w-full items-center gap-2 border-b border-gray-100 px-2 py-2 text-left text-sm font-medium dark:border-slate-700 ${vazio ? 'cursor-default' : 'hover:bg-gray-50 dark:hover:bg-slate-700/40'}`}
        style={{ gridTemplateColumns: GRID_COLUNAS }}
      >
        <span className="text-xs text-gray-400">{no.codigo}</span>
        <span className="flex min-w-0 items-center gap-2" style={{ paddingLeft: nivel * 16 }}>
          {!vazio && <span className={`inline-block shrink-0 transition-transform ${estaAberto ? 'rotate-90' : ''}`}>▶</span>}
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
      </button>
      {estaAberto && !vazio && (
        <div>
          {[...no.filhos.values()].map((filho) => (
            <No key={filho.chave ?? filho.titulo} no={filho} nivel={nivel + 1} forcarAberto={forcarAberto} />
          ))}
        </div>
      )}
    </div>
  )
}

export default function AvintFluxos({ dataReferencia, onMudarData }) {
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
    const chavesComAlerta = new Set(alertas.map((a) => a.item_chave).filter(Boolean))
    return construirArvore(fase, dados.baseAtiva.itens, snapshot, chavesComAlerta)
  }, [fase, dados, alertas, dataReferencia])

  const arvoreFiltrada = useMemo(() => {
    if (!arvore) return null
    const buscaNorm = busca.trim().toUpperCase()
    return filtrarArvore(arvore, (leaf) => {
      if (buscaNorm && !leaf.titulo.toUpperCase().includes(buscaNorm)) return false
      if (filtroMaterial && leaf.item.material !== filtroMaterial) return false
      if (filtroFaixa && leaf.item.faixa !== filtroFaixa) return false
      if (filtroEmpresa && !leaf.empresas.some((e) => e.empresa === filtroEmpresa)) return false
      if (soComAlerta && !leaf.temAlerta) return false
      if (soNaoIniciados && leaf.percentual > 0) return false
      return true
    })
  }, [arvore, busca, filtroMaterial, filtroFaixa, filtroEmpresa, soComAlerta, soNaoIniciados])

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
                <No key={no.chave ?? no.titulo} no={no} nivel={0} forcarAberto={forcarAberto} />
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
