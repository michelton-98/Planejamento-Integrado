import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import Spinner from '../components/Spinner'
import Card from '../components/Card'
import { SETORES_COMISSIONAMENTO } from '../lib/comissionamentoConfig'
import { contarMarcosPorSetor } from '../lib/comissionamentoData'

// Tela inicial do módulo "Comissionamento" (/comissionamento): lista os
// setores disponíveis — por ora só os com dados carregados (ver
// SETORES_COMISSIONAMENTO); outros setores aparecem aqui sem precisar
// mudar esta tela, só a configuração. Somente leitura (ver PROGRESSO.md).
export default function Comissionamento() {
  const [contagens, setContagens] = useState({})
  const [carregando, setCarregando] = useState(true)

  useEffect(() => {
    let ativo = true
    setCarregando(true)

    Promise.all(
      SETORES_COMISSIONAMENTO.map(async (setor) => [setor.chave, await contarMarcosPorSetor(setor.chave)]),
    )
      .then((pares) => {
        if (!ativo) return
        setContagens(Object.fromEntries(pares))
      })
      .finally(() => {
        if (ativo) setCarregando(false)
      })

    return () => {
      ativo = false
    }
  }, [])

  return (
    <main className="flex-1 p-4 sm:p-6">
      <div className="mx-auto max-w-5xl">
        <h1 className="mb-1 text-lg font-semibold text-navy dark:text-slate-100">Comissionamento</h1>
        <p className="mb-6 text-sm text-gray-500 dark:text-slate-400">
          Marcos e fluxogramas de comissionamento por setor — visualização do status atual de cada nó.
        </p>

        {carregando ? (
          <div className="flex items-center gap-2 text-sm text-gray-500 dark:text-slate-400">
            <Spinner className="h-4 w-4" />
            Carregando...
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {SETORES_COMISSIONAMENTO.map((setor) => (
              <Link key={setor.chave} to={`/comissionamento/${encodeURIComponent(setor.chave)}`}>
                <Card
                  faixaCor="#0f766e"
                  className="transition-shadow hover:shadow-lg"
                  titulo={setor.titulo}
                >
                  <p className="text-sm text-gray-500 dark:text-slate-400">
                    {contagens[setor.chave] ?? 0} marco{(contagens[setor.chave] ?? 0) === 1 ? '' : 's'} cadastrado
                    {(contagens[setor.chave] ?? 0) === 1 ? '' : 's'}
                  </p>
                </Card>
              </Link>
            ))}
          </div>
        )}
      </div>
    </main>
  )
}
