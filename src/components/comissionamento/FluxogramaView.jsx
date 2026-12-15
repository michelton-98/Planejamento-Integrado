import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { TIPO_NO_LABEL } from '../../lib/comissionamentoConfig'

function statusDoNo(statusTipos, no) {
  if (!no.status_tipo || no.status_atual == null) return null
  const lista = statusTipos.get(no.status_tipo)
  return lista?.[no.status_atual] ?? null
}

// Chip pequeno (instrumento/válvula/base civil) — sem posição própria,
// renderizado dentro do card do nó-pai, igual à ferramenta original.
function ChipFilho({ no, statusTipos }) {
  const status = statusDoNo(statusTipos, no)
  const cor = status?.cor ?? '#8a949e'
  return (
    <span
      title={`${no.rotulo}${no.sub_rotulo ? ' · ' + no.sub_rotulo : ''}${status ? ' · ' + status.nome : ''}`}
      className="inline-flex items-center rounded px-1.5 py-0.5 text-[10.5px] font-medium text-white"
      style={{ backgroundColor: cor }}
    >
      {no.rotulo}
    </span>
  )
}

// Caixa de um nó de topo (isométrico/bomba/equipamento/tanque/torre),
// colorida pelo próprio status + lista de filhos (instrumentos/válvulas/
// base civil) como chips por baixo.
function NoComStatus({ no, statusTipos }) {
  const status = statusDoNo(statusTipos, no)
  const cor = status?.cor ?? '#8a949e'
  return (
    <div
      className="absolute flex flex-col gap-1 overflow-visible rounded-md border-2 p-2 text-center"
      style={{
        left: no.x ?? 0,
        top: no.y ?? 0,
        width: no.largura ?? 160,
        minHeight: no.altura ?? 60,
        backgroundColor: `${cor}1f`,
        borderColor: cor,
      }}
    >
      <p className="text-[11px] font-semibold text-navy dark:text-slate-100">{no.rotulo}</p>
      {no.sub_rotulo && <p className="text-[10px] text-gray-500 dark:text-slate-400">{no.sub_rotulo}</p>}
      {status && (
        <span
          className="mx-auto inline-flex items-center rounded px-1.5 py-0.5 text-[10.5px] font-semibold text-white"
          style={{ backgroundColor: cor }}
        >
          {status.nome}
        </span>
      )}
      {no.filhos.length > 0 && (
        <div className="mt-1 flex flex-wrap justify-center gap-1">
          {no.filhos.map((filho) => (
            <ChipFilho key={filho.id} no={filho} statusTipos={statusTipos} />
          ))}
        </div>
      )}
    </div>
  )
}

// Terminal: só navegação pra outro fluxo (sem status próprio). Quando o
// fluxo de destino ainda não foi carregado nesta plataforma
// (fluxo_vinculado_id nulo, só a chave original preservada), o link fica
// desabilitado.
function NoTerminal({ no }) {
  const temLink = Boolean(no.fluxo_vinculado_id)
  return (
    <div
      className="absolute flex flex-col items-center justify-center gap-1 rounded-md border-2 p-2 text-center"
      style={{
        left: no.x ?? 0,
        top: no.y ?? 0,
        width: no.largura ?? 160,
        minHeight: no.altura ?? 60,
        backgroundColor: temLink ? '#e8f0fb' : '#e9eef5',
        borderColor: temLink ? '#1f6fd1' : '#9aa7b6',
      }}
    >
      <p className="text-[11px] font-semibold text-navy">{no.rotulo}</p>
      {no.sub_rotulo && <p className="text-[10px] text-gray-500">{no.sub_rotulo}</p>}
      {temLink ? (
        <Link
          to={`/comissionamento/fluxo/${no.fluxo_vinculado_id}`}
          className="mt-1 rounded bg-accent px-2 py-0.5 text-[10.5px] font-semibold text-white hover:bg-accent/90"
        >
          Abrir fluxo ↗
        </Link>
      ) : (
        <span
          title="Fluxo ainda não carregado nesta plataforma"
          className="mt-1 rounded bg-gray-300 px-2 py-0.5 text-[10.5px] font-semibold text-gray-600"
        >
          Fluxo ainda não carregado
        </span>
      )}
    </div>
  )
}

// Informativo: rótulo livre sem status próprio — os filhos (itens
// pendentes listados, ex. "PEND" em Fábrica de Óleo Geral) têm status
// individual.
function NoInformativo({ no, statusTipos }) {
  return (
    <div
      className="absolute flex flex-col gap-1 rounded-md border-2 border-dashed border-gray-400 bg-gray-50 p-2 text-center dark:bg-slate-700/40"
      style={{ left: no.x ?? 0, top: no.y ?? 0, width: no.largura ?? 160, minHeight: no.altura ?? 60 }}
    >
      <p className="text-[11px] font-semibold text-navy dark:text-slate-100">{no.rotulo}</p>
      {no.sub_rotulo && <p className="text-[10px] text-gray-500 dark:text-slate-400">{no.sub_rotulo}</p>}
      {no.filhos.length > 0 && (
        <div className="mt-1 flex flex-wrap justify-center gap-1">
          {no.filhos.map((filho) => (
            <ChipFilho key={filho.id} no={filho} statusTipos={statusTipos} />
          ))}
        </div>
      )}
    </div>
  )
}

// Faixas de fundo alternadas (ver migration 0028, campo `zones` da fonte
// original) — só decorativas, atrás de tudo o mais.
function ZonasFundo({ zonas, largura }) {
  return (
    <>
      {zonas
        .filter((zona) => zona.alternada)
        .map((zona) => (
          <div
            key={zona.id}
            className="absolute bg-gray-100 dark:bg-slate-700/30"
            style={{ left: 0, top: zona.y0, width: largura, height: zona.y1 - zona.y0 }}
          />
        ))}
    </>
  )
}

// Estilo de desenho de uma conexão — replica os 3 estilos fixos da fonte
// original (ver função flowPane/F.paths no arquivo de referência): sem
// `estilo` = linha escura padrão; 'ele' = tracejado laranja (ligação
// elétrica); 'sig' = tracejado roxo fino (sinal/instrumentação); uma cor
// hexadecimal própria = linha sólida colorida (usada nos fluxos da
// Fábrica de Óleo, por caminho de produto).
function estiloDaConexao(estilo) {
  if (estilo === 'ele') return { cor: '#e07b00', tracejado: '8 4', espessura: 2.2 }
  if (estilo === 'sig') return { cor: '#7a5cc7', tracejado: '6 4', espessura: 1.6 }
  if (estilo && estilo.startsWith('#')) return { cor: estilo, tracejado: null, espessura: 2.8 }
  return { cor: '#22303f', tracejado: null, espessura: 2 }
}

// Camada única (setas de conexão + rótulos de texto) sobre todo o canvas,
// atrás das caixas dos nós — mesma ordem de desenho do original (lá,
// ambos são elementos dentro do mesmo <svg>, pintados antes dos nós).
function ConexoesERotulos({ conexoes, rotulos, largura, altura }) {
  const coresComSeta = [...new Set(conexoes.filter((c) => c.com_seta && c.estilo?.startsWith('#')).map((c) => c.estilo))]

  return (
    <svg
      className="pointer-events-none absolute left-0 top-0"
      width={largura}
      height={altura}
      viewBox={`0 0 ${largura} ${altura}`}
    >
      <defs>
        <marker id="seta-padrao" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto">
          <path d="M0,0L10,5L0,10z" fill="#22303f" />
        </marker>
        <marker id="seta-ele" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto">
          <path d="M0,0L10,5L0,10z" fill="#e07b00" />
        </marker>
        {coresComSeta.map((cor) => (
          <marker
            key={cor}
            id={`seta-${cor.slice(1)}`}
            viewBox="0 0 10 10"
            refX="9"
            refY="5"
            markerWidth="6"
            markerHeight="6"
            orient="auto"
          >
            <path d="M0,0L10,5L0,10z" fill={cor} />
          </marker>
        ))}
      </defs>

      {conexoes.map((conexao) => {
        const { cor, tracejado, espessura } = estiloDaConexao(conexao.estilo)
        const marcador = !conexao.com_seta
          ? undefined
          : conexao.estilo === 'ele'
            ? 'url(#seta-ele)'
            : conexao.estilo?.startsWith('#')
              ? `url(#seta-${conexao.estilo.slice(1)})`
              : conexao.estilo === 'sig'
                ? undefined
                : 'url(#seta-padrao)'
        return (
          <path
            key={conexao.id}
            d={conexao.caminho_svg}
            fill="none"
            stroke={cor}
            strokeWidth={espessura}
            strokeDasharray={tracejado ?? undefined}
            markerEnd={marcador}
          />
        )
      })}

      {rotulos.map((rotulo) => (
        <text key={rotulo.id} x={rotulo.x} y={rotulo.y} fontSize={rotulo.tamanho_fonte ?? 14} fontWeight={800} fill={rotulo.cor ?? '#10263f'}>
          {rotulo.texto}
        </text>
      ))}
    </svg>
  )
}

function Legenda({ tiposUsados, statusTipos }) {
  if (tiposUsados.length === 0) return null
  return (
    <div className="mb-4 flex flex-wrap gap-x-6 gap-y-2 rounded-lg border border-gray-200 bg-white p-3 text-xs dark:border-slate-700 dark:bg-slate-800">
      {tiposUsados.map((tipo) => (
        <div key={tipo} className="flex items-center gap-2">
          <span className="font-semibold text-navy dark:text-slate-100">{TIPO_NO_LABEL[tipo] ?? tipo}:</span>
          {(statusTipos.get(tipo) ?? []).map((status) => (
            <span key={status.ordem} className="inline-flex items-center gap-1">
              <i className="inline-block h-2.5 w-2.5 rounded-full" style={{ backgroundColor: status.cor }} />
              {status.nome}
            </span>
          ))}
        </div>
      ))}
    </div>
  )
}

// Fluxograma (tipo P&ID) de um circuito: nós posicionados conforme x/y/
// largura/altura do banco, coloridos pelo status atual + tabela de cores
// do tipo de cada nó. Zoom horizontal automático pra caber na largura
// disponível (o canvas original é bem mais largo que a tela), mantendo a
// posição relativa fiel; rolagem vertical normal da página.
export default function FluxogramaView({ fluxo, nos, statusTipos, rotulos = [], zonas = [], conexoes = [] }) {
  const containerRef = useRef(null)
  const [escala, setEscala] = useState(1)

  useEffect(() => {
    const elemento = containerRef.current
    if (!elemento) return undefined

    const observer = new ResizeObserver((entradas) => {
      const largura = entradas[0]?.contentRect.width
      if (largura) setEscala(Math.min(1, largura / fluxo.largura))
    })
    observer.observe(elemento)
    return () => observer.disconnect()
  }, [fluxo.largura])

  const tiposUsados = [...new Set(nos.flatMap((no) => [no.status_tipo, ...no.filhos.map((f) => f.status_tipo)]).filter(Boolean))]

  return (
    <div>
      <Legenda tiposUsados={tiposUsados} statusTipos={statusTipos} />

      <div ref={containerRef} style={{ height: fluxo.altura * escala }}>
        <div
          className="relative"
          style={{
            width: fluxo.largura,
            height: fluxo.altura,
            transform: `scale(${escala})`,
            transformOrigin: 'top left',
          }}
        >
          <ZonasFundo zonas={zonas} largura={fluxo.largura} />
          <ConexoesERotulos conexoes={conexoes} rotulos={rotulos} largura={fluxo.largura} altura={fluxo.altura} />

          {nos.map((no) => {
            if (no.tipo === 'terminal') return <NoTerminal key={no.id} no={no} />
            if (no.tipo === 'informativo') return <NoInformativo key={no.id} no={no} statusTipos={statusTipos} />
            return <NoComStatus key={no.id} no={no} statusTipos={statusTipos} />
          })}
        </div>
      </div>
    </div>
  )
}
