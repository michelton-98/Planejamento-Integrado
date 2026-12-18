import { useEffect, useMemo, useState } from 'react'
import Spinner from '../Spinner'
import {
  CATEGORIA_EQUIP_LABEL,
  FAIXA_LABEL,
  FASES_AVINT,
  MATERIAL_LABEL,
  empresasDaFase,
  formatarKg,
  formatarPercentual,
  listarQuartasFeiras,
  tituloFase,
} from '../../lib/avintConfig'
import { fetchAlertas, fetchDadosIndicadoresFase } from '../../lib/avintData'
import { calcularSnapshot, construirLinhasDoTempo, construirLinhasDoTempoBaseline } from '../../lib/avintIndicadores'

/** Monta a árvore (containers aninhados + folhas) a partir dos itens da base + o snapshot calculado — ver item 4 do prompt original. */
function construirArvore(itens, snapshot, chavesComAlerta) {
  const infoPorItemEtapa = new Map(snapshot.porItem.map((l) => [`${l.itemId}|${l.etapa}`, l]))

  function noLeaf(item, etapa) {
    const info = infoPorItemEtapa.get(`${item.id}|${etapa}`)
    return {
      tipo: 'leaf',
      chave: `${item.id}|${etapa}`,
      titulo: item.tipo === 'suporte' ? `Suportes (${MATERIAL_LABEL[item.material] ?? item.material})` : item.nome,
      item,
      etapa,
      massaEtapa: info?.massaEtapa ?? 0,
      massaRealizada: info?.massaRealizada ?? 0,
      percentual: info?.percentual ?? 0,
      percentualReportado: info?.percentualReportado ?? 0,
      empresaMax: info?.empresaMax ?? null,
      temAlerta: chavesComAlerta.has(item.chave_normalizada),
    }
  }

  function novoContainer(titulo) {
    return { tipo: 'container', titulo, filhos: new Map(), massaEtapa: 0, massaRealizada: 0 }
  }

  function inserir(container, caminho, leaf) {
    let atual = container
    for (const parte of caminho) {
      if (!atual.filhos.has(parte)) atual.filhos.set(parte, novoContainer(parte))
      atual = atual.filhos.get(parte)
    }
    atual.filhos.set(leaf.chave, leaf)
  }

  const raiz = novoContainer('raiz')
  const equipamentos = novoContainer('EQUIPAMENTOS')
  const tubulacao = novoContainer('TUBULAÇÃO')
  const suportes = novoContainer('SUPORTES')
  raiz.filhos.set('EQUIPAMENTOS', equipamentos)
  raiz.filhos.set('TUBULAÇÃO', tubulacao)
  raiz.filhos.set('SUPORTES', suportes)

  for (const item of itens) {
    if (item.tipo === 'equipamento') {
      inserir(equipamentos, [item.grupo_sistema || 'Sem família', CATEGORIA_EQUIP_LABEL[item.categoria_equipamento] || ''], noLeaf(item, 'montagem'))
    } else if (item.tipo === 'tubulacao') {
      inserir(tubulacao, ['Fabricação', item.grupo_sistema || 'Sem sistema'], noLeaf(item, 'fabricacao'))
      inserir(tubulacao, ['Montagem', item.grupo_sistema || 'Sem sistema'], noLeaf(item, 'montagem'))
    } else {
      inserir(suportes, ['Fabricação'], noLeaf(item, 'fabricacao'))
      inserir(suportes, ['Montagem'], noLeaf(item, 'montagem'))
    }
  }

  // Agrega massa/realizado de baixo pra cima.
  function agregar(no) {
    if (no.tipo === 'leaf') return { massaEtapa: no.massaEtapa, massaRealizada: no.massaRealizada }
    let massaEtapa = 0
    let massaRealizada = 0
    for (const filho of no.filhos.values()) {
      const r = agregar(filho)
      massaEtapa += r.massaEtapa
      massaRealizada += r.massaRealizada
    }
    no.massaEtapa = massaEtapa
    no.massaRealizada = massaRealizada
    no.percentual = massaEtapa > 0 ? (massaRealizada / massaEtapa) * 100 : 0
    return { massaEtapa, massaRealizada }
  }
  agregar(raiz)

  return raiz
}

function filtrarArvore(no, predicadoLeaf) {
  if (no.tipo === 'leaf') return predicadoLeaf(no) ? no : null
  const filhosFiltrados = new Map()
  for (const [chave, filho] of no.filhos) {
    const resultado = filtrarArvore(filho, predicadoLeaf)
    if (resultado) filhosFiltrados.set(chave, resultado)
  }
  if (filhosFiltrados.size === 0) return null
  return { ...no, filhos: filhosFiltrados }
}

function No({ no, nivel, forcarAberto }) {
  const [aberto, setAberto] = useState(nivel < 1)
  const estaAberto = forcarAberto !== null ? forcarAberto : aberto

  if (no.tipo === 'leaf') {
    const cor = no.percentual >= 100 ? '#178a54' : no.percentual > 0 ? '#2f6fed' : '#8a949e'
    return (
      <div className="flex items-center justify-between gap-3 border-b border-gray-50 py-2 pl-6 pr-2 text-sm dark:border-slate-700/50" style={{ paddingLeft: 12 + nivel * 16 }}>
        <div className="flex min-w-0 flex-1 items-center gap-2">
          {no.temAlerta && (
            <span title="Há alertas relacionados a este item" className="text-alert">
              ⚠
            </span>
          )}
          <span className="truncate text-gray-700 dark:text-slate-300" title={no.titulo}>
            {no.titulo}
          </span>
          {no.item.diametro && <span className="shrink-0 text-xs text-gray-400">∅{no.item.diametro}&quot;</span>}
        </div>
        <div className="flex shrink-0 items-center gap-3 text-xs">
          <span className="text-gray-400">{formatarKg(no.massaEtapa)} kg</span>
          {no.empresaMax && <span className="text-gray-400">{no.empresaMax}</span>}
          <span title={`Reportado: ${formatarPercentual(no.percentualReportado, 1)}`} className="w-14 text-right font-medium" style={{ color: cor }}>
            {formatarPercentual(no.percentual, 1)}
          </span>
        </div>
      </div>
    )
  }

  return (
    <div>
      <button
        type="button"
        onClick={() => setAberto((a) => !a)}
        className="flex w-full items-center justify-between gap-3 border-b border-gray-100 py-2 pr-2 text-left text-sm font-medium hover:bg-gray-50 dark:border-slate-700 dark:hover:bg-slate-700/40"
        style={{ paddingLeft: 12 + nivel * 16 }}
      >
        <span className="flex items-center gap-2 text-navy dark:text-slate-100">
          <span className={`inline-block transition-transform ${estaAberto ? 'rotate-90' : ''}`}>▶</span>
          {no.titulo} <span className="text-xs font-normal text-gray-400">({no.filhos.size})</span>
        </span>
        <span className="flex items-center gap-3 text-xs">
          <span className="text-gray-400">{formatarKg(no.massaRealizada)} / {formatarKg(no.massaEtapa)} kg</span>
          <span className="w-14 text-right font-semibold text-navy dark:text-slate-100">{formatarPercentual(no.percentual, 1)}</span>
        </span>
      </button>
      {estaAberto && (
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
    const snapshot = calcularSnapshot({ itens: dados.baseAtiva.itens, linhasDoTempo, baselineLinhasDoTempo }, dataReferencia)
    const chavesComAlerta = new Set(alertas.map((a) => a.item_chave).filter(Boolean))
    return construirArvore(dados.baseAtiva.itens, snapshot, chavesComAlerta)
  }, [dados, alertas, dataReferencia])

  const arvoreFiltrada = useMemo(() => {
    if (!arvore) return null
    const buscaNorm = busca.trim().toUpperCase()
    return filtrarArvore(arvore, (leaf) => {
      if (buscaNorm && !leaf.titulo.toUpperCase().includes(buscaNorm)) return false
      if (filtroMaterial && leaf.item.material !== filtroMaterial) return false
      if (filtroFaixa && leaf.item.faixa !== filtroFaixa) return false
      if (filtroEmpresa && leaf.empresaMax !== filtroEmpresa) return false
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

      <div className="rounded-2xl bg-white p-2 shadow-md shadow-gray-200/70 dark:bg-slate-800 dark:shadow-black/30">
        {carregando ? (
          <div className="flex items-center gap-2 p-4 text-sm text-gray-500 dark:text-slate-400">
            <Spinner className="h-4 w-4" /> Carregando...
          </div>
        ) : !dados?.baseAtiva ? (
          <p className="p-4 text-sm text-gray-500 dark:text-slate-400">{tituloFase(fase)} ainda não tem Base de massas importada.</p>
        ) : !arvoreFiltrada ? (
          <p className="p-4 text-sm text-gray-500 dark:text-slate-400">Nenhum item casa com os filtros selecionados.</p>
        ) : (
          <div key={forcarAberto === null ? 'livre' : String(forcarAberto)}>
            {[...arvoreFiltrada.filhos.values()].map((no) => (
              <No key={no.titulo} no={no} nivel={0} forcarAberto={forcarAberto} />
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
