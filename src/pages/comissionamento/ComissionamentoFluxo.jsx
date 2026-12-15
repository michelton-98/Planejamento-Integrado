import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import Spinner from '../../components/Spinner'
import FluxogramaView from '../../components/comissionamento/FluxogramaView'
import {
  fetchConexoesPorFluxo,
  fetchFluxograma,
  fetchNosPorFluxo,
  fetchRotulosPorFluxo,
  fetchStatusTipos,
  fetchZonasPorFluxo,
} from '../../lib/comissionamentoData'
import { tituloSetor } from '../../lib/comissionamentoConfig'

// Visualização de um fluxograma (/comissionamento/fluxo/:fluxoId) —
// aberta tanto a partir de um marco (lista do setor) quanto pela
// navegação de um nó "terminal" de outro fluxo. Somente leitura.
export default function ComissionamentoFluxo() {
  const { fluxoId } = useParams()

  const [fluxo, setFluxo] = useState(null)
  const [nos, setNos] = useState([])
  const [statusTipos, setStatusTipos] = useState(new Map())
  const [rotulos, setRotulos] = useState([])
  const [zonas, setZonas] = useState([])
  const [conexoes, setConexoes] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)

  useEffect(() => {
    let ativo = true
    setLoading(true)
    setError(null)

    Promise.all([
      fetchFluxograma(fluxoId),
      fetchNosPorFluxo(fluxoId),
      fetchStatusTipos(),
      fetchRotulosPorFluxo(fluxoId),
      fetchZonasPorFluxo(fluxoId),
      fetchConexoesPorFluxo(fluxoId),
    ])
      .then(([dadosFluxo, dadosNos, dadosStatusTipos, dadosRotulos, dadosZonas, dadosConexoes]) => {
        if (!ativo) return
        setFluxo(dadosFluxo)
        setNos(dadosNos)
        setStatusTipos(dadosStatusTipos)
        setRotulos(dadosRotulos)
        setZonas(dadosZonas)
        setConexoes(dadosConexoes)
      })
      .catch((err) => {
        if (ativo) setError(err.message)
      })
      .finally(() => {
        if (ativo) setLoading(false)
      })

    return () => {
      ativo = false
    }
  }, [fluxoId])

  return (
    <main className="flex-1 p-4 sm:p-6">
      <div className="mx-auto max-w-6xl">
        {loading ? (
          <div className="flex items-center gap-2 text-sm text-gray-500 dark:text-slate-400">
            <Spinner className="h-4 w-4" />
            Carregando...
          </div>
        ) : error ? (
          <p className="text-sm text-alert">{error}</p>
        ) : (
          <>
            <Link
              to={`/comissionamento/${encodeURIComponent(fluxo.setor)}`}
              className="text-sm font-medium text-accent hover:underline"
            >
              ← {tituloSetor(fluxo.setor)}
            </Link>
            <h1 className="mt-2 mb-1 text-lg font-semibold text-navy dark:text-slate-100">{fluxo.nome}</h1>
            <p className="mb-6 text-sm text-gray-500 dark:text-slate-400">
              {fluxo.referencia_desenho && <>Desenho de origem: {fluxo.referencia_desenho}</>}
            </p>

            <div className="overflow-x-auto">
              <FluxogramaView
                fluxo={fluxo}
                nos={nos}
                statusTipos={statusTipos}
                rotulos={rotulos}
                zonas={zonas}
                conexoes={conexoes}
              />
            </div>

            {fluxo.observacao && (
              <p className="mt-6 max-w-3xl text-xs text-gray-500 dark:text-slate-400">{fluxo.observacao}</p>
            )}
          </>
        )}
      </div>
    </main>
  )
}
