import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import Spinner from '../../components/Spinner'
import Card from '../../components/Card'
import { fetchMarcosPorSetor } from '../../lib/comissionamentoData'
import { formatarDataBR, statusMarco, tituloSetor } from '../../lib/comissionamentoConfig'

function BadgeStatus({ status }) {
  const { rotulo, cor } = statusMarco(status)
  return (
    <span
      className="inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-white"
      style={{ backgroundColor: cor }}
    >
      {rotulo}
    </span>
  )
}

function LinhaData({ rotulo, valor }) {
  if (!valor) return null
  return (
    <div>
      <dt className="text-[11px] uppercase tracking-wide text-gray-400 dark:text-slate-500">{rotulo}</dt>
      <dd className="text-sm text-navy dark:text-slate-100">{valor}</dd>
    </div>
  )
}

// Lista de marcos de um setor (/comissionamento/:setor) — nome, executora,
// datas e status geral, igual ao padrão visual já usado nas outras telas
// (cards do Card.jsx). Marcos com fluxograma associado ganham um link
// "Ver fluxograma"; somente leitura (sem edição/PIN, ver PROGRESSO.md).
export default function ComissionamentoSetor() {
  const { setor: setorCodificado } = useParams()
  const setor = decodeURIComponent(setorCodificado)

  const [marcos, setMarcos] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)

  useEffect(() => {
    let ativo = true
    setLoading(true)
    setError(null)

    fetchMarcosPorSetor(setor)
      .then((dados) => {
        if (ativo) setMarcos(dados)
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
  }, [setor])

  return (
    <main className="flex-1 p-4 sm:p-6">
      <div className="mx-auto max-w-5xl">
        <Link to="/comissionamento" className="text-sm font-medium text-accent hover:underline">
          ← Setores
        </Link>
        <h1 className="mt-2 mb-1 text-lg font-semibold text-navy dark:text-slate-100">{tituloSetor(setor)}</h1>
        <p className="mb-6 text-sm text-gray-500 dark:text-slate-400">Marcos de comissionamento deste setor.</p>

        {loading ? (
          <div className="flex items-center gap-2 text-sm text-gray-500 dark:text-slate-400">
            <Spinner className="h-4 w-4" />
            Carregando...
          </div>
        ) : error ? (
          <p className="text-sm text-alert">{error}</p>
        ) : marcos.length === 0 ? (
          <p className="text-sm text-gray-500 dark:text-slate-400">Nenhum marco cadastrado para este setor.</p>
        ) : (
          <div className="flex flex-col gap-3">
            {marcos.map((marco) => (
              <Card
                key={marco.id}
                faixaCor={statusMarco(marco.status).cor}
                titulo={marco.nome}
                acoes={<BadgeStatus status={marco.status} />}
              >
                <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <LinhaData rotulo="Executora" valor={marco.executora} />
                  <LinhaData rotulo="Previsto início" valor={formatarDataBR(marco.data_prevista_inicio)} />
                  <LinhaData rotulo="Previsto fim" valor={formatarDataBR(marco.data_prevista_fim)} />
                  <LinhaData rotulo="Data de comissionamento" valor={formatarDataBR(marco.data_comissionamento)} />
                  <LinhaData rotulo="Data reprogramada" valor={formatarDataBR(marco.data_reprogramada)} />
                </dl>

                {marco.observacao && (
                  <p className="mt-3 text-sm text-gray-600 dark:text-slate-300">{marco.observacao}</p>
                )}

                {marco.fluxo?.id && (
                  <Link
                    to={`/comissionamento/fluxo/${marco.fluxo.id}`}
                    className="mt-4 inline-flex items-center gap-1 text-sm font-semibold text-accent hover:underline"
                  >
                    Ver fluxograma ({marco.fluxo.nome}) →
                  </Link>
                )}
              </Card>
            ))}
          </div>
        )}
      </div>
    </main>
  )
}
