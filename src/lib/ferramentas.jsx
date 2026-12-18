import {
  computeStats,
  fetchRdoRelatorios,
  filtrarRdosEmAndamento,
  inicioDoDiaLocal,
} from './dashboardData'
import { fetchObrasEscopos } from './obrasEscoposData'
import { supabase } from './supabaseClient'
import { FASES_AVINT, quartaMaisRecente } from './avintConfig'
import { fetchAlertas, fetchDadosIndicadoresFase } from './avintData'
import { calcularSnapshot, construirLinhasDoTempo, construirLinhasDoTempoBaseline } from './avintIndicadores'
import {
  agruparSemanaisPorEscopo,
  contarFinalizadasSemanaMaisRecente,
  fetchTodasValidacoesSemanais,
  fetchValidacoesEscopos,
} from './validacoesData'
import { dataMaisRecente, fetchTodoHistograma, kpisGerais } from './histogramaData'
import { SETORES_COMISSIONAMENTO } from './comissionamentoConfig'
import { fetchMarcosPorSetor } from './comissionamentoData'

// Resumo do card "Controle de RDO": total a aprovar + atrasadas, com uma
// barra de "taxa de atraso" — mesmos números do topo do dashboard em
// /rdo (computeStats), só que recalculados aqui pro card do Painel.
async function estatisticasRdo() {
  const [rows, obras] = await Promise.all([fetchRdoRelatorios(), fetchObrasEscopos()])
  const ativas = filtrarRdosEmAndamento(rows, obras)
  const stats = computeStats(ativas, inicioDoDiaLocal(new Date()))
  const pctAtraso = stats.total ? Math.round((stats.atrasadas / stats.total) * 100) : 0

  return {
    colunas: [
      { valor: stats.total, rotulo: 'A aprovar' },
      { valor: stats.atrasadas, rotulo: 'Atrasadas' },
    ],
    barras: stats.total ? [{ rotulo: 'Taxa de atraso', percentual: pctAtraso, cor: '#d1495b' }] : [],
  }
}

// Resumo do card "Gestão de Usuários": quantos já estão aprovados vs.
// quantos aguardam aprovação — os dois números que mais importam pra
// quem abre essa ferramenta.
async function estatisticasUsuarios() {
  const [aprovadosRes, pendentesRes] = await Promise.all([
    supabase.from('perfis').select('id', { count: 'exact', head: true }).eq('status_aprovacao', 'aprovado'),
    supabase.from('perfis').select('id', { count: 'exact', head: true }).eq('status_aprovacao', 'pendente'),
  ])

  if (aprovadosRes.error) throw aprovadosRes.error
  if (pendentesRes.error) throw pendentesRes.error

  return {
    colunas: [
      { valor: aprovadosRes.count ?? 0, rotulo: 'Aprovados' },
      { valor: pendentesRes.count ?? 0, rotulo: 'Pendentes' },
    ],
  }
}

// Resumo do card "Controle de Validações": total de escopos cadastrados +
// quantos tiveram validação finalizada na semana mais recente (ver
// contarFinalizadasSemanaMaisRecente).
async function estatisticasValidacoes() {
  const [escopos, semanais] = await Promise.all([fetchValidacoesEscopos(), fetchTodasValidacoesSemanais()])
  const semanaisPorEscopo = agruparSemanaisPorEscopo(semanais)

  return {
    colunas: [
      { valor: escopos.length, rotulo: 'Escopos cadastrados' },
      { valor: contarFinalizadasSemanaMaisRecente(escopos, semanaisPorEscopo), rotulo: 'Finalizadas na semana' },
    ],
  }
}

// Resumo do card "Avanço Integrado" (módulo NOVO — ver src/lib/avint*.js):
// % geral combinado (Fase I + Fase II) na quarta-feira mais recente + total
// de alertas em aberto nas 2 fases.
async function estatisticasAvancoIntegrado() {
  const dataRef = quartaMaisRecente()

  let previstoTotal = 0
  let realizadoTotal = 0
  let alertasAbertos = 0

  for (const fase of FASES_AVINT) {
    const [dados, alertas] = await Promise.all([fetchDadosIndicadoresFase(fase.chave), fetchAlertas(fase.chave, { status: 'aberto' })])
    alertasAbertos += alertas.length
    if (!dados.baseAtiva) continue
    const linhasDoTempo = construirLinhasDoTempo(dados)
    const baselineLinhasDoTempo = construirLinhasDoTempoBaseline(dados)
    const snapshot = calcularSnapshot({ itens: dados.baseAtiva.itens, linhasDoTempo, baselineLinhasDoTempo }, dataRef)
    previstoTotal += snapshot.previstoTotal
    realizadoTotal += snapshot.realizadoTotal
  }

  const percentualGeral = previstoTotal > 0 ? Math.round((realizadoTotal / previstoTotal) * 100) : 0

  return {
    colunas: [
      { valor: `${percentualGeral}%`, rotulo: 'Avanço geral' },
      { valor: alertasAbertos, rotulo: 'Alertas em aberto' },
    ],
    barras: previstoTotal > 0 ? [{ rotulo: 'Avanço geral (Destilarias)', percentual: percentualGeral, cor: '#7c3aed' }] : [],
  }
}

// Resumo do card "Histograma": Previsto/Realizado + barra de Índice de
// Aderência Geral da data de referência mais recente cadastrada (mesmos
// números do topo da aba Dashboard, ver kpisGerais em histogramaData.js).
async function estatisticasHistograma() {
  const linhas = await fetchTodoHistograma()
  const maisRecente = dataMaisRecente(linhas)
  const linhasDataMaisRecente = linhas.filter((linha) => linha.data_referencia === maisRecente)
  const kpis = kpisGerais(linhasDataMaisRecente)

  return {
    colunas: [
      { valor: kpis.previsto, rotulo: 'Previsto' },
      { valor: kpis.realizado, rotulo: 'Realizado' },
    ],
    barras: maisRecente ? [{ rotulo: 'Aderência geral', percentual: kpis.aderencia, cor: '#0891b2' }] : [],
  }
}

// Resumo do card "Comissionamento": total de marcos cadastrados (entre os
// setores já carregados, ver SETORES_COMISSIONAMENTO) + % concluídos.
async function estatisticasComissionamento() {
  const marcosPorSetor = await Promise.all(
    SETORES_COMISSIONAMENTO.map((setor) => fetchMarcosPorSetor(setor.chave)),
  )
  const marcos = marcosPorSetor.flat()
  const concluidos = marcos.filter((marco) => marco.status === 'CONCLUIDO').length
  const pctConcluido = marcos.length ? Math.round((concluidos / marcos.length) * 100) : 0

  return {
    colunas: [
      { valor: marcos.length, rotulo: 'Marcos' },
      { valor: concluidos, rotulo: 'Concluídos' },
    ],
    barras: marcos.length ? [{ rotulo: '% concluído', percentual: pctConcluido, cor: '#0f766e' }] : [],
  }
}

// Catálogo de ferramentas do Painel (tela inicial "/"). Cada entrada vira
// um card — pra adicionar uma nova ferramenta no futuro basta acrescentar
// um item aqui, sem tocar na tela do painel em si. `somenteAdmin` filtra
// o card pra quem tem perfil.is_admin; `carregarEstatisticas` é opcional
// e busca, de forma independente por ferramenta, o resumo exibido no
// card (colunas de números + barras de progresso) — ver ToolCard.jsx.
export const FERRAMENTAS = [
  {
    chave: 'rdo',
    titulo: 'Controle de RDO',
    categoria: 'Obras · Acompanhamento',
    descricao: 'Indicadores, pendências por disciplina e relatório diário de aprovação de RDOs.',
    href: '/rdo',
    corFaixa: '#2f6fed',
    somenteAdmin: false,
    carregarEstatisticas: estatisticasRdo,
    icone: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" className="h-6 w-6">
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M9 3.75h6a1.5 1.5 0 0 1 1.5 1.5v.75h1.5a1.5 1.5 0 0 1 1.5 1.5v12a1.5 1.5 0 0 1-1.5 1.5h-12A1.5 1.5 0 0 1 4.5 19.5v-12a1.5 1.5 0 0 1 1.5-1.5H7.5V5.25A1.5 1.5 0 0 1 9 3.75Z"
        />
        <path strokeLinecap="round" strokeLinejoin="round" d="M8.25 10.5h7.5M8.25 13.5h7.5M8.25 16.5h4.5" />
      </svg>
    ),
  },
  {
    chave: 'validacoes',
    titulo: 'Controle de Validações',
    categoria: 'Obras · Validação',
    descricao: 'Cadastro de escopos e histórico semanal de validação (Planejamento, Especialista, Sharepoint).',
    href: '/validacoes',
    corFaixa: '#178a54',
    somenteAdmin: false,
    carregarEstatisticas: estatisticasValidacoes,
    icone: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" className="h-6 w-6">
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M9 12.75 11.25 15 15 9.75M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z"
        />
      </svg>
    ),
  },
  {
    // Módulo NOVO (ver src/lib/avint*.js) — Fase I (RGE/GSE/SB END, com
    // baseline herdado da QUALISOLDA) e Fase II (GLM/SB END). O módulo
    // ANTIGO (FORTYS/QUALISOLDA/Gestão Visual) usava esta mesma chave;
    // suas tabelas/componentes continuam intactos (ver
    // src/pages/AvancoIntegradoAntigo.jsx), só fora da navegação.
    chave: 'avanco_integrado',
    titulo: 'Avanço Integrado',
    categoria: 'Obras · Avanço físico',
    descricao: 'Avanço físico por massa (kg) de tubulação, suportes e equipamentos — Destilaria Fase I e Fase II.',
    href: '/avanco-integrado',
    corFaixa: '#7c3aed',
    somenteAdmin: false,
    carregarEstatisticas: estatisticasAvancoIntegrado,
    icone: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" className="h-6 w-6">
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M3.75 19.5h16.5M6.75 19.5v-6M11.25 19.5v-9.75M15.75 19.5V6M20.25 19.5V9.75"
        />
      </svg>
    ),
  },
  {
    chave: 'histograma',
    titulo: 'Histograma',
    categoria: 'Obras · Mão de obra',
    descricao: 'Efetivo de mão de obra por empresa/disciplina: Previsto x Realizado x Projeção, ao longo do tempo.',
    href: '/histograma',
    corFaixa: '#0891b2',
    somenteAdmin: false,
    carregarEstatisticas: estatisticasHistograma,
    icone: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" className="h-6 w-6">
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M4.5 19.5h15M7.5 19.5V10.5M12 19.5V6M16.5 19.5v-7.5"
        />
      </svg>
    ),
  },
  {
    chave: 'comissionamento',
    titulo: 'Comissionamento',
    categoria: 'Obras · Comissionamento',
    descricao: 'Marcos e fluxogramas de comissionamento por setor, com status atual de cada nó (isométricos, bombas, equipamentos...).',
    href: '/comissionamento',
    corFaixa: '#0f766e',
    somenteAdmin: false,
    carregarEstatisticas: estatisticasComissionamento,
    icone: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" className="h-6 w-6">
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M4.5 6.75h4.5v4.5h-4.5v-4.5ZM4.5 15h4.5v4.5h-4.5V15ZM15 6.75h4.5v4.5H15v-4.5ZM9 9h6M15 9v3.75a2.25 2.25 0 0 1-2.25 2.25H9M17.25 15v4.5"
        />
      </svg>
    ),
  },
  {
    chave: 'usuarios',
    // 'usuarios' fica de fora do checklist de "Personalizar Acesso" (ver
    // AdminUsuarios.jsx) por causa de somenteAdmin: true — admins sempre
    // têm acesso automático, não passa pelo mecanismo de personalização.
    titulo: 'Gestão de Usuários',
    categoria: 'Administração · Acesso',
    descricao: 'Aprove cadastros, promova administradores e remova acessos do sistema.',
    href: '/admin/usuarios',
    corFaixa: '#a9791f',
    somenteAdmin: true,
    carregarEstatisticas: estatisticasUsuarios,
    icone: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" className="h-6 w-6">
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M15 19.5a4.5 4.5 0 0 0-9 0M18.75 19.5a4.125 4.125 0 0 0-3.132-4M10.5 11.25a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM17.25 11.25a3 3 0 0 0 2.906-3.75"
        />
      </svg>
    ),
  },
]

/**
 * Cards "Em breve" do Painel (ver ToolCard habilitada=false): ferramentas
 * já anunciadas na interface mas ainda sem nenhuma funcionalidade por
 * trás. De propósito FORA de FERRAMENTAS/temAcessoFerramenta — não têm
 * rota nem dado nenhum pra proteger ainda, então não entram em
 * "Personalizar Acesso" (AdminUsuarios.jsx); aparecem pra todo usuário
 * aprovado, mesmo espírito das fases "Em breve" do Avanço Integrado (ver
 * QuadroFase em AvancoIntegrado.jsx). Quando uma delas ganhar
 * funcionalidade de verdade, ela migra pra FERRAMENTAS (com href/rota
 * própria) e sai daqui.
 */
export const FERRAMENTAS_EM_BREVE = [
  {
    chave: 'grd',
    titulo: 'GRD - Controle de Liberação de Projetos',
    categoria: 'Obras · Documentação',
    descricao: 'Controle de liberação de projetos por Guia de Remessa de Documentos (GRD).',
    corFaixa: '#2f6fed',
    icone: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" className="h-6 w-6">
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M8.25 3.75h5.379a1.5 1.5 0 0 1 1.06.44l3.622 3.621a1.5 1.5 0 0 1 .439 1.061V19.5a1.5 1.5 0 0 1-1.5 1.5h-9a1.5 1.5 0 0 1-1.5-1.5V5.25a1.5 1.5 0 0 1 1.5-1.5Z"
        />
        <path strokeLinecap="round" strokeLinejoin="round" d="M13.5 3.75V9h5.25M9 13.5h6M9 16.5h6" />
      </svg>
    ),
  },
]

/**
 * `true` se `profile` pode ver/acessar a ferramenta `chave` no Painel —
 * usado tanto pra filtrar os cards em Home.jsx quanto pra bloquear a rota
 * direta em ProtectedRoute.jsx. Admins sempre têm acesso total (não passam
 * pelo campo `ferramentas_permitidas`); pra usuários comuns, null/array
 * vazio (nunca personalizado, ver migration 0014) também é acesso total —
 * só uma lista explícita restringe. Ver AdminUsuarios.jsx ("Personalizar
 * Acesso", exclusivo da conta master) para quem grava esse campo.
 */
export function temAcessoFerramenta(profile, chave) {
  if (!profile) return false
  if (profile.is_admin) return true
  const permitidas = profile.ferramentas_permitidas
  if (!permitidas || permitidas.length === 0) return true
  return permitidas.includes(chave)
}

/**
 * `true` se `profile` pode ver/usar a aba "Importar RDOs" (rota /input,
 * dentro do Controle de RDO) — importação do relatório diário e cadastro
 * de "Escopos - Rondonópolis". Mecanismo independente de
 * ferramentas_permitidas/temAcessoFerramenta (ver migration 0015): ao
 * contrário dele, o padrão AQUI é restrito — só admins têm acesso
 * automático; usuários comuns só entram com `pode_importar_rdos = true`,
 * ligado explicitamente pela conta master em "Personalizar Acesso"
 * (AdminUsuarios.jsx). É só bloqueio de interface/rota — a permissão de
 * escrita real (rdo_relatorios/obras_escopos) é reforçada em paralelo por
 * RLS (public.pode_gerenciar_rdo_input()).
 */
export function podeImportarRdos(profile) {
  return Boolean(profile?.is_admin || profile?.pode_importar_rdos)
}

/**
 * `true` se `profile` pode usar a aba "Input" do módulo "Avanço Integrado"
 * (base de massas, baseline QUALISOLDA, avanços semanais, tratativa de
 * alertas) — mesmo mecanismo/padrão restrito de podeImportarRdos (migration
 * 0030): só admins têm acesso automático; usuário comum só entra com
 * `pode_gerenciar_avanco_integrado = true`, ligado pela conta master em
 * "Personalizar Acesso". Visão Geral/Fluxos do mesmo módulo não passam por
 * aqui — só exigem temAcessoFerramenta('avanco_integrado').
 */
export function podeGerenciarAvancoIntegrado(profile) {
  return Boolean(profile?.is_admin || profile?.pode_gerenciar_avanco_integrado)
}
