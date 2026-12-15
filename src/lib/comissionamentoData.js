import { supabase } from './supabaseClient'

/** Busca todos os marcos de um setor, ordenados como a tela original (sequência). */
export async function fetchMarcosPorSetor(setor) {
  const { data, error } = await supabase
    .from('comiss_marcos')
    .select('*, fluxo:comiss_fluxogramas(id, chave, nome)')
    .eq('setor', setor)
    .order('sequencia', { ascending: true, nullsFirst: false })

  if (error) throw error
  return data ?? []
}

/** Busca um fluxograma (cabeçalho) pelo id. */
export async function fetchFluxograma(id) {
  const { data, error } = await supabase.from('comiss_fluxogramas').select('*').eq('id', id).single()
  if (error) throw error
  return data
}

/**
 * Busca os nós de um fluxograma já organizados em árvore: cada nó de topo
 * (no_pai_id nulo) ganha um array `filhos` com seus sub-itens (base civil,
 * instrumentos, válvulas), na mesma ordem de exibição da ferramenta
 * original.
 */
export async function fetchNosPorFluxo(fluxoId) {
  const { data, error } = await supabase
    .from('comiss_nos')
    .select('*')
    .eq('fluxo_id', fluxoId)
    .order('ordem', { ascending: true })

  if (error) throw error
  const linhas = data ?? []

  const porId = new Map(linhas.map((no) => [no.id, { ...no, filhos: [] }]))
  const raiz = []
  porId.forEach((no) => {
    if (no.no_pai_id && porId.has(no.no_pai_id)) {
      porId.get(no.no_pai_id).filhos.push(no)
    } else {
      raiz.push(no)
    }
  })
  return raiz
}

/** Lista completa de status possíveis (nome + cor), por tipo de nó. */
export async function fetchStatusTipos() {
  const { data, error } = await supabase
    .from('comiss_status_tipos')
    .select('*')
    .order('tipo', { ascending: true })
    .order('ordem', { ascending: true })

  if (error) throw error
  const porTipo = new Map()
  ;(data ?? []).forEach((linha) => {
    if (!porTipo.has(linha.tipo)) porTipo.set(linha.tipo, [])
    porTipo.get(linha.tipo).push(linha)
  })
  return porTipo
}

/** Conta marcos por setor (usado no resumo do card do Painel). */
export async function contarMarcosPorSetor(setor) {
  const { count, error } = await supabase
    .from('comiss_marcos')
    .select('id', { count: 'exact', head: true })
    .eq('setor', setor)
  if (error) throw error
  return count ?? 0
}
