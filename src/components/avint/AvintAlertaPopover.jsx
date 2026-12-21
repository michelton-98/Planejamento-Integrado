import { useEffect, useRef, useState } from 'react'
import Spinner from '../Spinner'
import { corAlerta, formatarDataBR, orientacaoAlerta, rotuloAlerta } from '../../lib/avintConfig'
import { tratarAlerta } from '../../lib/avintData'

/**
 * Cartão flutuante de alertas (item 3 do pedido "Correções no Avanço
 * Integrado + Bandejas") — aberto ao clicar no ⚠ de uma linha/grupo da aba
 * Fluxos. Ancorado perto do clique em telas largas (`anchorPos`); em
 * telas estreitas (`anchorPos` null — ver chamador, decide pelo
 * `window.innerWidth`), vira painel fixo na parte de baixo. Fecha com Esc,
 * clique fora ou o botão X; "Marcar como tratado" usa uma caixa de texto
 * dentro do próprio cartão (nunca window.prompt) e atualiza a lista na
 * hora, sem recarregar a página.
 */
export default function AvintAlertaPopover({ alertas, podeTratar, usuario, anchorPos, titulo, onClose, onTratado }) {
  const [tratandoId, setTratandoId] = useState(null)
  const [observacaoPorId, setObservacaoPorId] = useState({})
  const painelRef = useRef(null)

  useEffect(() => {
    function aoTeclar(e) {
      if (e.key === 'Escape') onClose()
    }
    function aoClicarFora(e) {
      if (painelRef.current && !painelRef.current.contains(e.target)) onClose()
    }
    document.addEventListener('keydown', aoTeclar)
    // mousedown (não click) pra fechar ANTES do clique seguinte abrir outro
    // popover — senão o clique que abriria o próximo item fecharia este e
    // não abriria nada (ordem de eventos: mousedown do React só dispara
    // depois do listener global, então o 2º clique chegaria "vazio").
    document.addEventListener('mousedown', aoClicarFora)
    return () => {
      document.removeEventListener('keydown', aoTeclar)
      document.removeEventListener('mousedown', aoClicarFora)
    }
  }, [onClose])

  async function handleTratar(alerta) {
    setTratandoId(alerta.id)
    try {
      await tratarAlerta(alerta.id, observacaoPorId[alerta.id] ?? '', usuario)
      onTratado(alerta.id)
    } catch (err) {
      window.alert(err.message)
    } finally {
      setTratandoId(null)
    }
  }

  return (
    <>
      <div className="fixed inset-0 z-40 bg-black/20" aria-hidden="true" />
      <div
        ref={painelRef}
        role="dialog"
        aria-modal="true"
        aria-label={`Alertas de ${titulo}`}
        className={
          anchorPos
            ? 'fixed z-50 max-h-[70vh] w-96 max-w-[calc(100vw-2rem)] overflow-y-auto rounded-xl bg-white p-4 shadow-2xl dark:bg-slate-800'
            : 'fixed inset-x-0 bottom-0 z-50 max-h-[75vh] overflow-y-auto rounded-t-2xl bg-white p-4 shadow-2xl dark:bg-slate-800'
        }
        style={anchorPos ?? undefined}
      >
        <div className="mb-3 flex items-center justify-between gap-3">
          <h3 className="truncate text-sm font-semibold text-navy dark:text-slate-100">
            {alertas.length} alerta{alertas.length === 1 ? '' : 's'} — {titulo}
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar alertas"
            className="shrink-0 rounded p-1 text-gray-400 hover:bg-gray-100 dark:hover:bg-slate-700"
          >
            ✕
          </button>
        </div>
        <ul className="flex flex-col gap-3">
          {alertas.map((alerta) => {
            const orientacao = orientacaoAlerta(alerta)
            return (
              <li key={alerta.id} className="rounded-xl border border-gray-100 p-3 dark:border-slate-700">
                <span
                  className="mr-2 inline-block rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase text-white"
                  style={{ backgroundColor: corAlerta(alerta) }}
                >
                  {rotuloAlerta(alerta)}
                </span>
                <p className="mt-1 text-sm font-medium text-navy dark:text-slate-100">{alerta.titulo}</p>
                {alerta.descricao && <p className="mt-1 text-xs text-gray-500 dark:text-slate-400">{alerta.descricao}</p>}
                {alerta.data_referencia && (
                  <p className="mt-1 text-[11px] text-gray-400 dark:text-slate-500">Ref.: {formatarDataBR(alerta.data_referencia)}</p>
                )}
                {orientacao && <p className="mt-1 text-[11px] italic text-gray-500 dark:text-slate-400">O que fazer: {orientacao}</p>}
                {alerta.status === 'tratado' ? (
                  <p className="mt-1 text-[11px] text-success">
                    Tratado por {alerta.tratado_por_nome || '—'}
                    {alerta.observacao_tratativa ? `: ${alerta.observacao_tratativa}` : ''}
                  </p>
                ) : (
                  podeTratar && (
                    <div className="mt-2 flex flex-col gap-1">
                      <textarea
                        placeholder="Observação (opcional)"
                        value={observacaoPorId[alerta.id] ?? ''}
                        onChange={(e) => setObservacaoPorId((v) => ({ ...v, [alerta.id]: e.target.value }))}
                        rows={2}
                        className="w-full rounded border border-gray-300 px-2 py-1 text-xs dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100"
                      />
                      <button
                        type="button"
                        disabled={tratandoId === alerta.id}
                        onClick={() => handleTratar(alerta)}
                        className="self-start rounded-lg border border-gray-300 px-3 py-1 text-xs text-gray-600 hover:bg-gray-50 dark:border-slate-600 dark:text-slate-300 dark:hover:bg-slate-700"
                      >
                        {tratandoId === alerta.id ? <Spinner className="h-3 w-3" /> : 'Marcar como tratado'}
                      </button>
                    </div>
                  )
                )}
              </li>
            )
          })}
        </ul>
      </div>
    </>
  )
}
