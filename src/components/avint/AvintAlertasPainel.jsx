import { useEffect, useState } from 'react'
import Spinner from '../Spinner'
import { fetchAlertas, tratarAlerta } from '../../lib/avintData'
import { TIPO_ALERTA_COR, TIPO_ALERTA_LABEL, corAlerta, formatarDataBR, orientacaoAlerta, rotuloAlerta } from '../../lib/avintConfig'

/**
 * Painel de alertas (item 1.7 do prompt original) — contagem por tipo +
 * lista com tratativa (admin). Reaproveitado tanto na aba Input (lista
 * completa, com botão "Tratar") quanto, de forma mais resumida, na Visão
 * Geral (ver AvintVisaoGeral.jsx). Rótulo/cor/"o que fazer" vêm de
 * avintConfig.js — mesma fonte usada pelo cartão interativo da aba Fluxos
 * (ver item 3 do pedido "Correções no Avanço Integrado + Bandejas":
 * "reaproveite os mesmos textos").
 */
export default function AvintAlertasPainel({ fase, usuario, podeTratar = false, resumido = false }) {
  const [alertas, setAlertas] = useState([])
  const [carregando, setCarregando] = useState(true)
  const [filtroStatus, setFiltroStatus] = useState('aberto')
  const [tratandoId, setTratandoId] = useState(null)
  const [observacaoPorId, setObservacaoPorId] = useState({})

  async function carregar() {
    setCarregando(true)
    try {
      const dados = await fetchAlertas(fase, { status: filtroStatus === 'todos' ? undefined : filtroStatus })
      setAlertas(dados)
    } finally {
      setCarregando(false)
    }
  }

  useEffect(() => {
    carregar()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fase, filtroStatus])

  async function handleTratar(alerta) {
    setTratandoId(alerta.id)
    try {
      await tratarAlerta(alerta.id, observacaoPorId[alerta.id] ?? '', usuario)
      await carregar()
    } catch (err) {
      window.alert(err.message)
    } finally {
      setTratandoId(null)
    }
  }

  const contagemPorTipo = Object.keys(TIPO_ALERTA_LABEL).map((tipo) => ({
    tipo,
    total: alertas.filter((a) => a.tipo === tipo && a.status === 'aberto').length,
  }))

  if (resumido) {
    const abertos = alertas.filter((a) => a.status === 'aberto')
    return (
      <div className="rounded-2xl bg-white p-5 shadow-md shadow-gray-200/70 dark:bg-slate-800 dark:shadow-black/30">
        <h3 className="mb-3 text-sm font-semibold uppercase tracking-wide text-navy dark:text-slate-100">Alertas</h3>
        {carregando ? (
          <Spinner className="h-4 w-4" />
        ) : abertos.length === 0 ? (
          <p className="text-sm text-gray-500 dark:text-slate-400">Nenhum alerta em aberto.</p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {contagemPorTipo
              .filter((c) => c.total > 0)
              .map((c) => (
                <span
                  key={c.tipo}
                  className="rounded-full px-3 py-1 text-xs font-medium text-white"
                  style={{ backgroundColor: TIPO_ALERTA_COR[c.tipo] ?? "#8a949e" }}
                >
                  {TIPO_ALERTA_LABEL[c.tipo]}: {c.total}
                </span>
              ))}
          </div>
        )}
      </div>
    )
  }

  return (
    <div className="rounded-2xl bg-white p-5 shadow-md shadow-gray-200/70 dark:bg-slate-800 dark:shadow-black/30">
      <div className="mb-4 flex items-center justify-between">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-navy dark:text-slate-100">Alertas</h2>
        <select
          className="rounded-lg border border-gray-300 bg-white px-2 py-1 text-xs dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100"
          value={filtroStatus}
          onChange={(e) => setFiltroStatus(e.target.value)}
        >
          <option value="aberto">Em aberto</option>
          <option value="tratado">Tratados</option>
          <option value="todos">Todos</option>
        </select>
      </div>

      <div className="mb-4 flex flex-wrap gap-2">
        {contagemPorTipo.map((c) => (
          <span
            key={c.tipo}
            className="rounded-full px-3 py-1 text-xs font-medium text-white"
            style={{ backgroundColor: TIPO_ALERTA_COR[c.tipo] ?? "#8a949e", opacity: c.total > 0 ? 1 : 0.35 }}
          >
            {TIPO_ALERTA_LABEL[c.tipo]}: {c.total}
          </span>
        ))}
      </div>

      {carregando ? (
        <Spinner className="h-5 w-5" />
      ) : alertas.length === 0 ? (
        <p className="text-sm text-gray-500 dark:text-slate-400">Nenhum alerta por aqui.</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {alertas.map((alerta) => {
            const orientacao = orientacaoAlerta(alerta)
            return (
              <li key={alerta.id} className="rounded-xl border border-gray-100 p-3 dark:border-slate-700">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <span
                      className="mr-2 inline-block rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase text-white"
                      style={{ backgroundColor: corAlerta(alerta) }}
                    >
                      {rotuloAlerta(alerta)}
                    </span>
                    <span className="text-sm font-medium text-navy dark:text-slate-100">{alerta.titulo}</span>
                    {alerta.descricao && <p className="mt-1 text-xs text-gray-500 dark:text-slate-400">{alerta.descricao}</p>}
                    {alerta.data_referencia && (
                      <p className="mt-1 text-[11px] text-gray-400 dark:text-slate-500">Ref.: {formatarDataBR(alerta.data_referencia)}</p>
                    )}
                    {orientacao && <p className="mt-1 text-[11px] italic text-gray-500 dark:text-slate-400">O que fazer: {orientacao}</p>}
                    {alerta.status === 'tratado' && (
                      <p className="mt-1 text-[11px] text-success">
                        Tratado por {alerta.tratado_por_nome || '—'}
                        {alerta.observacao_tratativa ? `: ${alerta.observacao_tratativa}` : ''}
                      </p>
                    )}
                  </div>
                  {podeTratar && alerta.status === 'aberto' && (
                    <div className="flex shrink-0 flex-col items-end gap-1">
                      <input
                        type="text"
                        placeholder="Observação (opcional)"
                        value={observacaoPorId[alerta.id] ?? ''}
                        onChange={(e) => setObservacaoPorId((v) => ({ ...v, [alerta.id]: e.target.value }))}
                        className="w-40 rounded border border-gray-300 px-2 py-1 text-xs dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100"
                      />
                      <button
                        type="button"
                        disabled={tratandoId === alerta.id}
                        onClick={() => handleTratar(alerta)}
                        className="rounded-lg border border-gray-300 px-3 py-1 text-xs text-gray-600 hover:bg-gray-50 dark:border-slate-600 dark:text-slate-300 dark:hover:bg-slate-700"
                      >
                        {tratandoId === alerta.id ? <Spinner className="h-3 w-3" /> : 'Marcar como tratado'}
                      </button>
                    </div>
                  )}
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
