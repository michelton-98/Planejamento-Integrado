import { Fragment, useEffect, useMemo, useState } from 'react'
import Spinner from '../Spinner'
import {
  PESO_ETAPA_PADRAO,
  faseTemBaseline,
  formatarKg,
  formatarPercentual,
  listarQuartasFeiras,
  quartaAnterior,
  tituloFase,
} from '../../lib/avintConfig'
import { fetchDadosIndicadoresFase } from '../../lib/avintData'
import {
  LINHAS_TABELA_PRINCIPAL,
  calcularSnapshot,
  calcularSpi,
  construirLinhasDoTempo,
  construirLinhasDoTempoBaseline,
  construirLinhasDoTempoBandejas,
  farolSpi,
  montarLinhasTabela,
  percentualPrevistoAcumulado,
  totalGeral,
} from '../../lib/avintIndicadores'
import { BarrasAgrupadas, CORES_FASE, CurvaS, SetaDelta, Sparkline } from './AvintCharts'
import AvintAlertasPainel from './AvintAlertasPainel'
import { gerarPdfVisaoGeral } from '../../lib/avintPdf'

const N_SEMANAS_SPARKLINE = 8

function ultimasNQuartas(dataISO, n) {
  const lista = [dataISO]
  let atual = dataISO
  for (let i = 1; i < n; i++) {
    atual = quartaAnterior(atual)
    lista.unshift(atual)
  }
  return lista
}

/** Carrega os dados brutos de 1 fase 1x e expõe um cache de snapshots por data — evita recalcular o mesmo snapshot 2x (card + sparkline usam a mesma data). */
function useSnapshotsFase(fase, datas) {
  const [dados, setDados] = useState(null)
  const [erro, setErro] = useState(null)

  useEffect(() => {
    let ativo = true
    fetchDadosIndicadoresFase(fase)
      .then((res) => ativo && setDados(res))
      .catch((err) => ativo && setErro(err.message))
    return () => {
      ativo = false
    }
  }, [fase])

  const linhasDoTempo = useMemo(() => (dados ? construirLinhasDoTempo(dados) : null), [dados])
  const baselineLinhasDoTempo = useMemo(() => (dados ? construirLinhasDoTempoBaseline(dados) : null), [dados])
  const bandejaLinhasDoTempo = useMemo(() => (dados ? construirLinhasDoTempoBandejas(dados.lancamentosBandejas) : null), [dados])

  const snapshots = useMemo(() => {
    if (!dados || !linhasDoTempo) return null
    const mapa = new Map()
    for (const dataISO of datas) {
      mapa.set(dataISO, calcularSnapshot({ itens: dados.baseAtiva?.itens ?? [], linhasDoTempo, baselineLinhasDoTempo, bandejaLinhasDoTempo }, dataISO))
    }
    return mapa
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dados, linhasDoTempo, baselineLinhasDoTempo, bandejaLinhasDoTempo, datas.join(',')])

  return { temBase: Boolean(dados?.baseAtiva), snapshots, erro, carregando: !dados && !erro }
}

function CardFase({ titulo, cor, snapshot, snapshotAnterior, sparklineValores, extra }) {
  const deltaPP = snapshot && snapshotAnterior ? snapshot.percentualGeral - snapshotAnterior.percentualGeral : 0
  return (
    <div className="flex flex-col overflow-hidden rounded-2xl bg-white shadow-md shadow-gray-200/70 dark:bg-slate-800 dark:shadow-black/30">
      <div className="px-4 py-2 text-xs font-semibold uppercase tracking-wide text-white" style={{ backgroundColor: cor }}>
        {titulo}
      </div>
      <div className="flex flex-col gap-1 p-4">
        <p className="text-3xl font-bold" style={{ color: cor }}>
          {formatarPercentual(snapshot?.percentualGeral, 1)}
        </p>
        <p className="text-xs text-gray-500 dark:text-slate-400">
          {formatarKg(snapshot?.realizadoTotal)} kg de {formatarKg(snapshot?.previstoTotal)} kg
        </p>
        <div className="mt-1 flex items-center justify-between">
          <span className="text-xs text-gray-500 dark:text-slate-400">
            Avanço na última semana: <SetaDelta valor={deltaPP} />
          </span>
          {sparklineValores && <Sparkline valores={sparklineValores} cor={cor} />}
        </div>
        {extra}
      </div>
    </div>
  )
}

function CelulaAvanco({ avanco, cor }) {
  return (
    <td className="px-3 py-1.5 text-right tabular-nums">
      <div className="flex items-center justify-end gap-2">
        <div className="h-2 w-14 overflow-hidden rounded-full bg-gray-100 dark:bg-slate-700">
          <div className="h-full rounded-full" style={{ width: `${Math.max(0, Math.min(100, avanco))}%`, backgroundColor: cor }} />
        </div>
        <span className="w-12 text-xs">{formatarPercentual(avanco, 1)}</span>
      </div>
    </td>
  )
}

export default function AvintVisaoGeral({ dataReferencia, onMudarData }) {
  const quartas = useMemo(() => listarQuartasFeiras(), [])
  const datasSparkline = useMemo(() => ultimasNQuartas(dataReferencia, N_SEMANAS_SPARKLINE), [dataReferencia])
  const dataAnterior = useMemo(() => quartaAnterior(dataReferencia), [dataReferencia])

  const faseI = useSnapshotsFase('destilaria_fase_1', datasSparkline)
  const faseII = useSnapshotsFase('destilaria_fase_2', datasSparkline)
  const [exportando, setExportando] = useState(false)
  const [mostrarIndicador, setMostrarIndicador] = useState('curva-s')

  const carregando = faseI.carregando || faseII.carregando
  const erro = faseI.erro || faseII.erro

  const snapI = faseI.snapshots?.get(dataReferencia)
  const snapII = faseII.snapshots?.get(dataReferencia)
  const snapIAnterior = faseI.snapshots?.get(dataAnterior)
  const snapIIAnterior = faseII.snapshots?.get(dataAnterior)

  const linhasI = snapI ? montarLinhasTabela(snapI) : null
  const linhasII = snapII ? montarLinhasTabela(snapII) : null
  const totalI = snapI ? totalGeral(snapI) : { previsto: 0, realizado: 0, avanco: 0 }
  const totalII = snapII ? totalGeral(snapII) : { previsto: 0, realizado: 0, avanco: 0 }

  const previstoGeral = totalI.previsto + totalII.previsto
  const realizadoGeral = totalI.realizado + totalII.realizado
  const percentualGeral = previstoGeral > 0 ? (realizadoGeral / previstoGeral) * 100 : 0
  const geralAnteriorPrevisto = (snapIAnterior?.previstoTotal ?? 0) + (snapIIAnterior?.previstoTotal ?? 0)
  const geralAnteriorRealizado = (snapIAnterior?.realizadoTotal ?? 0) + (snapIIAnterior?.realizadoTotal ?? 0)
  const percentualGeralAnterior = geralAnteriorPrevisto > 0 ? (geralAnteriorRealizado / geralAnteriorPrevisto) * 100 : 0

  const sparklineGeral = datasSparkline.map((d) => {
    const a = faseI.snapshots?.get(d)
    const b = faseII.snapshots?.get(d)
    const p = (a?.previstoTotal ?? 0) + (b?.previstoTotal ?? 0)
    const r = (a?.realizadoTotal ?? 0) + (b?.realizadoTotal ?? 0)
    return p > 0 ? (r / p) * 100 : 0
  })

  async function handleExportarPdf() {
    if (!linhasI || !linhasII) return
    setExportando(true)
    try {
      await gerarPdfVisaoGeral({
        dataReferencia,
        cards: [
          {
            titulo: `FASE I — ${tituloFase('destilaria_fase_1')}`,
            percentual: formatarPercentual(totalI.avanco, 1),
            linhaKg: `${formatarKg(totalI.realizado)} kg de ${formatarKg(totalI.previsto)} kg`,
            delta: { texto: `Semana: ${(snapI.percentualGeral - (snapIAnterior?.percentualGeral ?? 0)).toFixed(1)} p.p.`, cor: '#178a54' },
            cor: CORES_FASE.destilaria_fase_1,
          },
          {
            titulo: `FASE II — ${tituloFase('destilaria_fase_2')}`,
            percentual: formatarPercentual(totalII.avanco, 1),
            linhaKg: `${formatarKg(totalII.realizado)} kg de ${formatarKg(totalII.previsto)} kg`,
            delta: { texto: `Semana: ${(snapII.percentualGeral - (snapIIAnterior?.percentualGeral ?? 0)).toFixed(1)} p.p.`, cor: '#178a54' },
            cor: CORES_FASE.destilaria_fase_2,
          },
          {
            titulo: 'GERAL — DESTILARIAS',
            percentual: formatarPercentual(percentualGeral, 1),
            linhaKg: `${formatarKg(realizadoGeral)} kg de ${formatarKg(previstoGeral)} kg`,
            delta: { texto: `Saldo: ${formatarKg(previstoGeral - realizadoGeral)} kg`, cor: '#178a54' },
            cor: '#178a54',
          },
        ],
        linhasFaseI: linhasI,
        linhasFaseII: linhasII,
        totalFaseI: totalI,
        totalFaseII: totalII,
      })
    } catch (err) {
      window.alert(`Falha ao gerar PDF: ${err.message}`)
    } finally {
      setExportando(false)
    }
  }

  if (erro) return <p className="text-sm text-alert">{erro}</p>
  if (carregando) {
    return (
      <div className="flex items-center gap-2 text-sm text-gray-500 dark:text-slate-400">
        <Spinner className="h-4 w-4" /> Carregando indicadores...
      </div>
    )
  }

  const semBaseAlguma = !faseI.temBase && !faseII.temBase

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <label className="text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-slate-400">Data de referência</label>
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
        <button
          type="button"
          disabled={exportando || semBaseAlguma}
          onClick={handleExportarPdf}
          className="rounded-lg bg-navy px-4 py-2 text-sm font-medium text-white hover:bg-navy/90 disabled:opacity-50 dark:bg-slate-700"
        >
          {exportando ? <Spinner className="h-4 w-4" /> : 'Exportar PDF'}
        </button>
      </div>

      {semBaseAlguma && (
        <p className="rounded-xl bg-amber-50 p-4 text-sm text-amber-700 dark:bg-amber-900/20 dark:text-amber-300">
          Nenhuma fase tem Base de massas importada ainda — use a aba Input para importar a base de massas da Fase I e da Fase II.
        </p>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <CardFase
          titulo={`FASE I — ${tituloFase('destilaria_fase_1')}`}
          cor={CORES_FASE.destilaria_fase_1}
          snapshot={snapI}
          snapshotAnterior={snapIAnterior}
          sparklineValores={datasSparkline.map((d) => faseI.snapshots?.get(d)?.percentualGeral ?? 0)}
        />
        <CardFase
          titulo={`FASE II — ${tituloFase('destilaria_fase_2')}`}
          cor={CORES_FASE.destilaria_fase_2}
          snapshot={snapII}
          snapshotAnterior={snapIIAnterior}
          sparklineValores={datasSparkline.map((d) => faseII.snapshots?.get(d)?.percentualGeral ?? 0)}
        />
        <CardFase
          titulo="GERAL — DESTILARIAS"
          cor="#178a54"
          snapshot={{ percentualGeral, realizadoTotal: realizadoGeral, previstoTotal: previstoGeral }}
          snapshotAnterior={{ percentualGeral: percentualGeralAnterior }}
          sparklineValores={sparklineGeral}
          extra={
            <p className="mt-1 text-xs text-gray-500 dark:text-slate-400">Saldo: {formatarKg(previstoGeral - realizadoGeral)} kg</p>
          }
        />
      </div>

      {/* Tabela principal */}
      <p className="text-xs text-gray-500 dark:text-slate-400">
        Critério de ponderação: Tubulação e suportes — Fabricação {formatarPercentual(PESO_ETAPA_PADRAO.fabricacao * 100, 0)} / Montagem{' '}
        {formatarPercentual(PESO_ETAPA_PADRAO.montagem * 100, 0)} (igual nas 2 fases) · Equipamentos — 100% Montagem, com a regra dos 80%
        (considerado = min(100%, reportado ÷ 80%)).
      </p>
      <div className="overflow-x-auto rounded-2xl bg-white shadow-md shadow-gray-200/70 dark:bg-slate-800 dark:shadow-black/30">
        <table className="w-full min-w-[920px] text-sm">
          <thead>
            <tr className="bg-navy text-white dark:bg-slate-900">
              <th rowSpan={2} className="px-3 py-2 text-left text-xs font-semibold">
                Cód.
              </th>
              <th rowSpan={2} className="px-3 py-2 text-left text-xs font-semibold">
                Etapa / Item
              </th>
              <th colSpan={3} className="px-3 py-2 text-center text-xs font-semibold" title="Massa total da etapa (não o previsto até a data)">
                Fase I
              </th>
              <th colSpan={3} className="px-3 py-2 text-center text-xs font-semibold">
                Fase II
              </th>
              <th rowSpan={2} className="px-3 py-2 text-center text-xs font-semibold">
                Geral
              </th>
            </tr>
            <tr className="bg-navy/90 text-[11px] text-white dark:bg-slate-800">
              <th className="px-3 py-1 text-right font-medium" title="Massa total da etapa">
                Massa (kg)
              </th>
              <th className="px-3 py-1 text-right font-medium">Realizado (kg)</th>
              <th className="px-3 py-1 text-right font-medium">Avanço</th>
              <th className="px-3 py-1 text-right font-medium">Massa (kg)</th>
              <th className="px-3 py-1 text-right font-medium">Realizado (kg)</th>
              <th className="px-3 py-1 text-right font-medium">Avanço</th>
            </tr>
          </thead>
          <tbody>
            {LINHAS_TABELA_PRINCIPAL.map((def, i) => {
              const a = linhasI[i]
              const b = linhasII[i]
              const pGeral = a.previsto + b.previsto
              const rGeral = a.realizado + b.realizado
              const avancoGeral = pGeral > 0 ? (rGeral / pGeral) * 100 : 0
              return (
                <Fragment key={def.codigo}>
                  <tr className="bg-gray-50 font-semibold dark:bg-slate-700/40">
                    <td className="px-3 py-1.5">{def.codigo}</td>
                    <td className="px-3 py-1.5">{def.titulo}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums">{formatarKg(a.previsto)}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums">{formatarKg(a.realizado)}</td>
                    <CelulaAvanco {...a} cor={CORES_FASE.destilaria_fase_1} />
                    <td className="px-3 py-1.5 text-right tabular-nums">{formatarKg(b.previsto)}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums">{formatarKg(b.realizado)}</td>
                    <CelulaAvanco {...b} cor={CORES_FASE.destilaria_fase_2} />
                    <CelulaAvanco previsto={pGeral} realizado={rGeral} avanco={avancoGeral} cor="#178a54" />
                  </tr>
                  {def.sub.map((sdef, j) => {
                    const sa = a.sub[j]
                    const sb = b.sub[j]
                    const spGeral = sa.previsto + sb.previsto
                    const srGeral = sa.realizado + sb.realizado
                    const savancoGeral = spGeral > 0 ? (srGeral / spGeral) * 100 : 0
                    return (
                      <tr
                        key={sdef.codigo}
                        className={`border-t border-gray-50 dark:border-slate-700/50 ${sdef.indentado ? 'italic text-gray-400 dark:text-slate-500' : ''}`}
                      >
                        <td className="px-3 py-1.5 text-gray-400">{sdef.codigo}</td>
                        <td className={`px-3 py-1.5 text-gray-600 dark:text-slate-300 ${sdef.indentado ? 'pl-10' : 'pl-6'}`}>{sdef.titulo}</td>
                        <td className="px-3 py-1.5 text-right tabular-nums text-gray-600 dark:text-slate-300">{formatarKg(sa.previsto)}</td>
                        <td className="px-3 py-1.5 text-right tabular-nums text-gray-600 dark:text-slate-300">{formatarKg(sa.realizado)}</td>
                        <CelulaAvanco {...sa} cor={CORES_FASE.destilaria_fase_1} />
                        <td className="px-3 py-1.5 text-right tabular-nums text-gray-600 dark:text-slate-300">{formatarKg(sb.previsto)}</td>
                        <td className="px-3 py-1.5 text-right tabular-nums text-gray-600 dark:text-slate-300">{formatarKg(sb.realizado)}</td>
                        <CelulaAvanco {...sb} cor={CORES_FASE.destilaria_fase_2} />
                        <CelulaAvanco previsto={spGeral} realizado={srGeral} avanco={savancoGeral} cor="#178a54" />
                      </tr>
                    )
                  })}
                </Fragment>
              )
            })}
            <tr className="border-t-2 border-navy bg-gray-100 font-bold dark:border-slate-500 dark:bg-slate-700/60">
              <td className="px-3 py-2" colSpan={2}>
                TOTAL
              </td>
              <td className="px-3 py-2 text-right tabular-nums">{formatarKg(totalI.previsto)}</td>
              <td className="px-3 py-2 text-right tabular-nums">{formatarKg(totalI.realizado)}</td>
              <CelulaAvanco previsto={totalI.previsto} realizado={totalI.realizado} avanco={totalI.avanco} cor={CORES_FASE.destilaria_fase_1} />
              <td className="px-3 py-2 text-right tabular-nums">{formatarKg(totalII.previsto)}</td>
              <td className="px-3 py-2 text-right tabular-nums">{formatarKg(totalII.realizado)}</td>
              <CelulaAvanco previsto={totalII.previsto} realizado={totalII.realizado} avanco={totalII.avanco} cor={CORES_FASE.destilaria_fase_2} />
              <CelulaAvanco previsto={previstoGeral} realizado={realizadoGeral} avanco={percentualGeral} cor="#178a54" />
            </tr>
          </tbody>
        </table>
      </div>

      {/* Avanço por etapa */}
      <div className="rounded-2xl bg-white p-5 shadow-md shadow-gray-200/70 dark:bg-slate-800 dark:shadow-black/30">
        <h2 className="mb-4 text-sm font-semibold uppercase tracking-wide text-navy dark:text-slate-100">Avanço por Etapa</h2>
        <BarrasAgrupadas
          categorias={LINHAS_TABELA_PRINCIPAL.map((l) => l.titulo)}
          serieA={linhasI.map((l) => l.avanco)}
          serieB={linhasII.map((l) => l.avanco)}
          rotuloA="Fase I"
          rotuloB="Fase II"
          corA={CORES_FASE.destilaria_fase_1}
          corB={CORES_FASE.destilaria_fase_2}
        />
      </div>

      {/* Indicadores adicionais */}
      <div className="rounded-2xl bg-white p-5 shadow-md shadow-gray-200/70 dark:bg-slate-800 dark:shadow-black/30">
        <div className="mb-4 flex flex-wrap gap-1 border-b border-gray-100 dark:border-slate-700">
          {[
            { chave: 'curva-s', rotulo: 'Curva S' },
            { chave: 'spi', rotulo: 'SPI físico' },
            { chave: 'ritmo', rotulo: 'Ritmo semanal' },
            { chave: 'empresas', rotulo: 'Por empresa' },
            { chave: 'sem-equip', rotulo: 'Sem equipamentos' },
          ].map((item) => (
            <button
              key={item.chave}
              type="button"
              onClick={() => setMostrarIndicador(item.chave)}
              className={`-mb-px border-b-2 px-3 py-2 text-xs font-medium ${
                mostrarIndicador === item.chave
                  ? 'border-accent text-accent'
                  : 'border-transparent text-gray-500 hover:text-navy dark:text-slate-400 dark:hover:text-slate-100'
              }`}
            >
              {item.rotulo}
            </button>
          ))}
        </div>

        {mostrarIndicador === 'curva-s' && (
          <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
            {[
              { fase: 'destilaria_fase_1', snapshots: faseI.snapshots },
              { fase: 'destilaria_fase_2', snapshots: faseII.snapshots },
            ].map(({ fase, snapshots }) => (
              <div key={fase}>
                <p className="mb-2 text-xs font-medium text-gray-600 dark:text-slate-300">{tituloFase(fase)}</p>
                <CurvaS
                  pontos={datasSparkline.map((d) => {
                    const s = snapshots?.get(d)
                    return { previsto: s ? percentualPrevistoAcumulado(s) : 0, realizado: s?.percentualGeral ?? 0 }
                  })}
                />
              </div>
            ))}
          </div>
        )}

        {mostrarIndicador === 'spi' && (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {[
              { fase: 'destilaria_fase_1', snap: snapI },
              { fase: 'destilaria_fase_2', snap: snapII },
            ].map(({ fase, snap }) => {
              const spi = snap ? calcularSpi(snap) : null
              const farol = farolSpi(spi)
              return (
                <div key={fase} className="rounded-xl bg-gray-50 p-4 dark:bg-slate-900">
                  <p className="text-xs font-medium text-gray-600 dark:text-slate-300">{tituloFase(fase)}</p>
                  <p className="mt-1 text-2xl font-bold" style={{ color: farol.cor }}>
                    {spi === null ? '—' : spi.toFixed(2)}
                  </p>
                  <span className="rounded-full px-2 py-0.5 text-[11px] font-medium text-white" style={{ backgroundColor: farol.cor }}>
                    {farol.rotulo}
                  </span>
                </div>
              )
            })}
            <p className="text-xs text-gray-400 sm:col-span-2">SPI = massa realizada ÷ massa prevista até a data (≥0,95 no prazo · 0,85–0,95 atenção · &lt;0,85 crítico).</p>
          </div>
        )}

        {mostrarIndicador === 'ritmo' && (
          <RitmoSemanal
            faseI={faseI}
            faseII={faseII}
            dataReferencia={dataReferencia}
          />
        )}

        {mostrarIndicador === 'empresas' && (
          <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
            {[
              { fase: 'destilaria_fase_1', snap: snapI },
              { fase: 'destilaria_fase_2', snap: snapII },
            ].map(({ fase, snap }) => (
              <div key={fase}>
                <p className="mb-2 text-xs font-medium text-gray-600 dark:text-slate-300">{tituloFase(fase)}</p>
                {!snap ? (
                  <p className="text-xs text-gray-400">Sem dados.</p>
                ) : (
                  <ul className="flex flex-col gap-2">
                    {faseTemBaseline(fase) && snap.massaHerdadaQualisolda > 0 && (
                      <li className="flex items-center justify-between text-sm">
                        <span className="text-gray-500 dark:text-slate-400">Herdado da QUALISOLDA (baseline)</span>
                        <span className="font-medium text-navy dark:text-slate-100">{formatarKg(snap.massaHerdadaQualisolda)} kg</span>
                      </li>
                    )}
                    {[...snap.porEmpresa.entries()].map(([empresa, massa]) => (
                      <li key={empresa} className="flex items-center justify-between text-sm">
                        <span className="text-gray-500 dark:text-slate-400">{empresa}</span>
                        <span className="font-medium text-navy dark:text-slate-100">
                          {formatarKg(massa)} kg ({formatarPercentual(snap.previstoTotal > 0 ? (massa / snap.previstoTotal) * 100 : 0, 1)})
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ))}
          </div>
        )}

        {mostrarIndicador === 'sem-equip' && (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {[
              { fase: 'destilaria_fase_1', snap: snapI, cor: CORES_FASE.destilaria_fase_1 },
              { fase: 'destilaria_fase_2', snap: snapII, cor: CORES_FASE.destilaria_fase_2 },
            ].map(({ fase, snap, cor }) => (
              <div key={fase} className="rounded-xl bg-gray-50 p-4 dark:bg-slate-900">
                <p className="text-xs font-medium text-gray-600 dark:text-slate-300">{tituloFase(fase)} — só tubulação + suportes</p>
                <p className="mt-1 text-2xl font-bold" style={{ color: cor }}>
                  {formatarPercentual(snap?.percentualSemEquip, 1)}
                </p>
                <p className="text-xs text-gray-500 dark:text-slate-400">
                  {formatarKg(snap?.realizadoSemEquip)} kg de {formatarKg(snap?.previstoSemEquip)} kg
                </p>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <AvintAlertasPainel fase="destilaria_fase_1" resumido />
        <AvintAlertasPainel fase="destilaria_fase_2" resumido />
      </div>
    </div>
  )
}

function RitmoSemanal({ faseI, faseII, dataReferencia }) {
  const datas8 = useMemo(() => ultimasNQuartas(dataReferencia, N_SEMANAS_SPARKLINE), [dataReferencia])
  const linhas = [
    { fase: 'destilaria_fase_1', snapshots: faseI.snapshots, cor: CORES_FASE.destilaria_fase_1 },
    { fase: 'destilaria_fase_2', snapshots: faseII.snapshots, cor: CORES_FASE.destilaria_fase_2 },
  ]
  return (
    <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
      {linhas.map(({ fase, snapshots, cor }) => {
        const valores = datas8.map((d) => snapshots?.get(d)?.realizadoTotal ?? 0)
        const deltas = valores.slice(1).map((v, i) => v - valores[i])
        const mediaMovel4 = deltas.slice(-4).reduce((s, v) => s + v, 0) / Math.max(1, deltas.slice(-4).length)
        const atual = snapshots?.get(dataReferencia)
        const saldo = atual ? atual.previstoTotal - atual.realizadoTotal : 0
        const semanasRestantes = mediaMovel4 > 0 ? Math.ceil(saldo / mediaMovel4) : null
        return (
          <div key={fase} className="rounded-xl bg-gray-50 p-4 dark:bg-slate-900">
            <p className="text-xs font-medium text-gray-600 dark:text-slate-300">{tituloFase(fase)}</p>
            <p className="mt-1 text-2xl font-bold" style={{ color: cor }}>
              {formatarKg(mediaMovel4)} kg/semana
            </p>
            <p className="text-xs text-gray-500 dark:text-slate-400">Média móvel de 4 semanas</p>
            <p className="mt-2 text-sm text-navy dark:text-slate-100">
              {semanasRestantes === null ? 'Sem ritmo suficiente para projetar término.' : `Projeção: ~${semanasRestantes} semana(s) p/ concluir o saldo (${formatarKg(saldo)} kg).`}
            </p>
          </div>
        )
      })}
    </div>
  )
}
