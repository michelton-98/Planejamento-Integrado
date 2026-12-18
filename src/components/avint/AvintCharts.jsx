// Pequenos componentes de gráfico em SVG puro (sem lib externa) pro Avanço
// Integrado — mesma paleta de marca já validada no resto da plataforma
// (ver CORES em pdfShared.js: navy/accent/gold/success/alert), traços finos
// com ponta arredondada, sem eixo/grade poluindo (ver skill de dataviz:
// marcas finas, cor por série nunca só decorativa, rótulo direto em vez de
// legenda quando cabe).

const COR_FASE_1 = '#2f6fed' // accent
const COR_FASE_2 = '#a9791f' // gold
export const CORES_FASE = { destilaria_fase_1: COR_FASE_1, destilaria_fase_2: COR_FASE_2 }

/** Sparkline de uma série (ex.: % geral nas últimas 8 quartas) — SVG inline, sem eixo. */
export function Sparkline({ valores, cor = COR_FASE_1, largura = 120, altura = 32 }) {
  if (!valores || valores.length < 2) return <div style={{ width: largura, height: altura }} />
  const min = Math.min(...valores)
  const max = Math.max(...valores)
  const span = max - min || 1
  const passo = largura / (valores.length - 1)
  const pontos = valores.map((v, i) => [i * passo, altura - 4 - ((v - min) / span) * (altura - 8)])
  const d = pontos.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`).join(' ')
  const [ultimoX, ultimoY] = pontos[pontos.length - 1]

  return (
    <svg viewBox={`0 0 ${largura} ${altura}`} width={largura} height={altura} role="img" aria-label="Tendência das últimas semanas">
      <path d={d} fill="none" stroke={cor} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
      <circle cx={ultimoX} cy={ultimoY} r={3} fill={cor} />
    </svg>
  )
}

/** Barra horizontal única (0–100%) com trilho cinza e preenchimento arredondado — usada dentro de células de tabela. */
export function BarraCelula({ percentual, cor = COR_FASE_1, largura = 72 }) {
  const pct = Math.max(0, Math.min(100, percentual || 0))
  return (
    <div className="inline-flex items-center gap-2 align-middle">
      <div className="h-2 overflow-hidden rounded-full bg-gray-200 dark:bg-slate-700" style={{ width: largura }}>
        <div className="h-full rounded-full" style={{ width: `${pct}%`, backgroundColor: cor }} />
      </div>
    </div>
  )
}

/** Gráfico de barras horizontais agrupadas (2 séries) — "Avanço por Etapa" (Fase I × Fase II). Rótulos diretos no fim de cada barra (dataviz: nunca um número em cada ponto, mas aqui são só 10 barras). */
export function BarrasAgrupadas({ categorias, serieA, serieB, rotuloA, rotuloB, corA = COR_FASE_1, corB = COR_FASE_2, formatarValor }) {
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-4 text-xs text-gray-500 dark:text-slate-400">
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ backgroundColor: corA }} /> {rotuloA}
        </span>
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ backgroundColor: corB }} /> {rotuloB}
        </span>
      </div>
      <div className="flex flex-col gap-3">
        {categorias.map((cat, i) => (
          <div key={cat}>
            <p className="mb-1 text-xs font-medium text-gray-600 dark:text-slate-300">{cat}</p>
            {[
              { valor: serieA[i], cor: corA },
              { valor: serieB[i], cor: corB },
            ].map((serie, j) => (
              <div key={j} className="mb-1 flex items-center gap-2">
                <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-gray-100 dark:bg-slate-700">
                  <div
                    className="h-full rounded-full transition-all"
                    style={{ width: `${Math.max(0, Math.min(100, serie.valor))}%`, backgroundColor: serie.cor }}
                  />
                </div>
                <span className="w-14 shrink-0 text-right text-xs tabular-nums text-gray-500 dark:text-slate-400">
                  {formatarValor ? formatarValor(serie.valor) : `${serie.valor.toFixed(1)}%`}
                </span>
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  )
}

/** Curva S: 2 linhas (previsto acumulado × realizado acumulado) ao longo de N pontos — eixo Y implícito (0–100%), sem grade. */
export function CurvaS({ pontos, largura = 420, altura = 160 }) {
  if (!pontos || pontos.length < 2) return <p className="text-xs text-gray-400">Sem dados suficientes ainda.</p>
  const margem = 8
  const passo = (largura - margem * 2) / (pontos.length - 1)
  const escalaY = (v) => altura - margem - (Math.max(0, Math.min(100, v)) / 100) * (altura - margem * 2)

  const dPrevisto = pontos.map((p, i) => `${i === 0 ? 'M' : 'L'}${(margem + i * passo).toFixed(1)},${escalaY(p.previsto).toFixed(1)}`).join(' ')
  const dRealizado = pontos.map((p, i) => `${i === 0 ? 'M' : 'L'}${(margem + i * passo).toFixed(1)},${escalaY(p.realizado).toFixed(1)}`).join(' ')

  return (
    <div className="flex flex-col gap-2">
      <svg viewBox={`0 0 ${largura} ${altura}`} width="100%" height={altura} role="img" aria-label="Curva S: previsto acumulado × realizado acumulado">
        <line x1={margem} y1={altura - margem} x2={largura - margem} y2={altura - margem} stroke="currentColor" className="text-gray-200 dark:text-slate-700" strokeWidth={1} />
        <path d={dPrevisto} fill="none" stroke="#8a949e" strokeWidth={2} strokeLinecap="round" strokeDasharray="4 3" />
        <path d={dRealizado} fill="none" stroke={COR_FASE_1} strokeWidth={2.5} strokeLinecap="round" />
      </svg>
      <div className="flex items-center gap-4 text-xs text-gray-500 dark:text-slate-400">
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-0.5 w-4 border-t-2 border-dashed border-[#8a949e]" /> Previsto acumulado
        </span>
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-0.5 w-4" style={{ backgroundColor: COR_FASE_1 }} /> Realizado acumulado
        </span>
      </div>
    </div>
  )
}

/** Seta colorida de delta (p.p.) — verde subindo, cinza estável, vermelho caindo. */
export function SetaDelta({ valor, casasDecimais = 1 }) {
  const v = Number(valor) || 0
  const cor = v > 0.05 ? '#178a54' : v < -0.05 ? '#d1495b' : '#8a949e'
  const seta = v > 0.05 ? '▲' : v < -0.05 ? '▼' : '—'
  return (
    <span className="font-medium" style={{ color: cor }}>
      {seta} {v >= 0 ? '+' : ''}
      {v.toFixed(casasDecimais)} p.p.
    </span>
  )
}
