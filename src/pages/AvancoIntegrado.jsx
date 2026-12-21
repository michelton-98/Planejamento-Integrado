import { useMemo, useState } from 'react'
import { useAuth } from '../lib/AuthContext'
import { podeGerenciarAvancoIntegrado } from '../lib/ferramentas'
import { quartaMaisRecente } from '../lib/avintConfig'
import AvintVisaoGeral from '../components/avint/AvintVisaoGeral'
import AvintFluxos from '../components/avint/AvintFluxos'
import AvintInput from '../components/avint/AvintInput'

// Módulo NOVO "Avanço Integrado" (Destilarias) — 3 abas internas na MESMA
// rota (/avanco-integrado), mesmo padrão de Validacoes.jsx: Visão Geral e
// Fluxos compartilham a data de referência selecionada (ver item 4 do
// prompt original: "Mesma seleção de data de referência da Visão Geral");
// Input tem seu próprio formulário (fase/empresa/data por envio) e só
// aparece pra quem tem podeGerenciarAvancoIntegrado (admin por padrão).
export default function AvancoIntegrado() {
  const { user, profile } = useAuth()
  const podeInput = podeGerenciarAvancoIntegrado(profile)
  const usuario = useMemo(() => ({ id: user?.id ?? null, nome: profile?.nome ?? null, email: user?.email ?? null }), [user, profile])

  const abas = useMemo(
    () => [
      { chave: 'visao-geral', rotulo: 'Visão Geral' },
      { chave: 'fluxos', rotulo: 'Fluxos' },
      ...(podeInput ? [{ chave: 'input', rotulo: 'Input' }] : []),
    ],
    [podeInput],
  )

  const [aba, setAba] = useState('visao-geral')
  const [dataReferencia, setDataReferencia] = useState(() => quartaMaisRecente())

  return (
    <main className="flex-1 p-4 sm:p-6">
      <div className="mx-auto max-w-7xl">
        <h1 className="mb-1 text-lg font-semibold text-navy dark:text-slate-100">Avanço Integrado</h1>
        <p className="mb-6 text-sm text-gray-500 dark:text-slate-400">
          Avanço físico por massa (kg) de tubulação, suportes e equipamentos — Destilaria Fase I e Fase II.
        </p>

        <div className="mb-6 flex gap-1 border-b border-gray-200 dark:border-slate-700">
          {abas.map((item) => (
            <button
              key={item.chave}
              type="button"
              onClick={() => setAba(item.chave)}
              className={`border-b-2 px-4 py-2 text-sm font-medium transition-colors ${
                aba === item.chave
                  ? 'border-accent text-accent'
                  : 'border-transparent text-gray-500 hover:text-navy dark:text-slate-400 dark:hover:text-slate-100'
              }`}
            >
              {item.rotulo}
            </button>
          ))}
        </div>

        {aba === 'visao-geral' && <AvintVisaoGeral dataReferencia={dataReferencia} onMudarData={setDataReferencia} />}
        {aba === 'fluxos' && <AvintFluxos dataReferencia={dataReferencia} onMudarData={setDataReferencia} usuario={usuario} podeTratar={podeInput} />}
        {aba === 'input' && podeInput && <AvintInput usuario={usuario} />}
      </div>
    </main>
  )
}
