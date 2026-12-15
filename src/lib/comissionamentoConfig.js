// Catálogo de setores do módulo "Comissionamento" — por enquanto só os 2
// com dados carregados (ver migration 0027); outros setores entram aqui
// conforme forem migrados, sem precisar mudar a estrutura das tabelas.
// `chave` é o valor gravado em comiss_marcos.setor/comiss_fluxogramas.setor
// (vem fiel da fonte original); `titulo` é só o rótulo de exibição.
export const SETORES_COMISSIONAMENTO = [
  { chave: 'DESTILARIA', titulo: 'Destilaria' },
  { chave: 'FÁBRICA DE ÓLEO', titulo: 'Extração de Óleo' },
]

export function tituloSetor(chave) {
  return SETORES_COMISSIONAMENTO.find((setor) => setor.chave === chave)?.titulo || chave
}

// Status geral de um marco — mesmos 5 valores da fonte original
// (STN/SC no arquivo de referência), com cor adaptada à paleta do app.
export const STATUS_MARCO = {
  PROGRAMADO: { rotulo: 'Programado', cor: '#8a949e' },
  DETALHAMENTO: { rotulo: 'Detalhamento em andamento', cor: '#a9791f' },
  ANDAMENTO: { rotulo: 'Em andamento', cor: '#2f6fed' },
  CONCLUIDO: { rotulo: 'Concluído', cor: '#178a54' },
  ATRASADO: { rotulo: 'Atrasado', cor: '#d1495b' },
}

export function statusMarco(status) {
  return STATUS_MARCO[status] || { rotulo: status || 'Não informado', cor: '#8a949e' }
}

// As datas de comiss_marcos são colunas `date` puras ('YYYY-MM-DD', sem
// hora/fuso) — formata direto dos componentes do texto, sem passar por
// `new Date()` (que interpretaria como UTC e poderia voltar um dia),
// mesmo padrão de formatarDataBR em ValidacoesDataBase.jsx.
export function formatarDataBR(dataISO) {
  if (!dataISO) return null
  const [ano, mes, dia] = dataISO.split('-')
  return `${dia}/${mes}/${ano}`
}

// Rótulo de exibição por tipo de nó do fluxograma (ver comiss_nos.tipo).
export const TIPO_NO_LABEL = {
  isometrico: 'Isométrico',
  bomba: 'Bomba',
  equipamento: 'Equipamento',
  tanque: 'Tanque',
  torre_resfriamento: 'Torre de resfriamento',
  base_civil: 'Base civil',
  estrutura: 'Estrutura',
  instrumento: 'Instrumento',
  valvula: 'Válvula',
  terminal: 'Terminal (liga a outro fluxo)',
  informativo: 'Informativo',
}
