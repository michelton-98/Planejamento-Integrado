import { useEffect, useMemo, useState } from 'react'
import Spinner from '../Spinner'
import UploadArquivo from '../UploadArquivo'
import {
  ESCOPOS_QUALISOLDA,
  ETAPAS,
  FASES_AVINT,
  NIVEIS_A_CONFIRMAR_BANDEJA,
  NIVEIS_TOTAIS_BANDEJA,
  PESO_ETAPA_PADRAO,
  SUFIXO_ITEM_BANDEJAS,
  SUFIXO_ITEM_TORRE,
  configAreaGemea,
  empresasDaFase,
  escopoEmpresa,
  formatarDataBR,
  formatarKg,
  formatarPercentual,
  listarQuartasFeiras,
  quartaAnterior,
  quartaMaisRecente,
  tituloFase,
} from '../../lib/avintConfig'
import { processarXmlAvint } from '../../lib/avintXmlWorkerClient'
import { processarBaseMassasXlsx, processarBaselineQualisoldaXlsx } from '../../lib/avintXlsxWorkerClient'
import { casarItem, construirIndiceBase, deveBloquearPorNaoCasados, processarLinhasEnvio, resumoBaselinePorCategoria } from '../../lib/avintRegras'
import {
  confirmarBaselineQualisolda,
  confirmarEnvioSemanal,
  editarDataEnvio,
  espelharBaseDeAreaGemea,
  excluirEnvio,
  fetchBandejasLancamentos,
  fetchBaseAtiva,
  fetchDatasQualisoldaAntigas,
  fetchEnvios,
  importarBaseMassas,
  itensSemBaselineQualisolda,
  lancarAvancoManual,
  lancarNiveisBandeja,
  montarBaselineQualisolda,
} from '../../lib/avintData'
import AvintAlertasPainel from './AvintAlertasPainel'

const TIPOS_ENVIO = [
  { chave: 'semanal', titulo: 'Avanço semanal (XML do MS Project)' },
  { chave: 'manual', titulo: 'Lançamento manual por item (admin)' },
  { chave: 'bandejas', titulo: 'Bandejas (controle manual)' },
  { chave: 'baseline_qualisolda', titulo: 'Baseline QUALISOLDA', soFase: 'destilaria_fase_1' },
  { chave: 'base_massas', titulo: 'Base de massas (MC)' },
]

function Secao({ titulo, children }) {
  return (
    <div className="rounded-2xl bg-white p-5 shadow-md shadow-gray-200/70 dark:bg-slate-800 dark:shadow-black/30">
      <h2 className="mb-4 text-sm font-semibold uppercase tracking-wide text-navy dark:text-slate-100">{titulo}</h2>
      {children}
    </div>
  )
}

function Rotulo({ children }) {
  return <label className="mb-1 block text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-slate-400">{children}</label>
}

const classeInput =
  'w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-navy focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100'

export default function AvintInput({ usuario }) {
  const [fase, setFase] = useState(FASES_AVINT[0].chave)
  const [tipoEnvio, setTipoEnvio] = useState('semanal')
  const [empresa, setEmpresa] = useState('')
  const [dataReferencia, setDataReferencia] = useState(() => quartaMaisRecente())
  const quartas = useMemo(() => listarQuartasFeiras(), [])

  const [arquivoXml, setArquivoXml] = useState(null)
  const [arquivoCarbono, setArquivoCarbono] = useState(null)
  const [arquivoInox, setArquivoInox] = useState(null)
  const [origemBase, setOrigemBase] = useState('')

  // Lançamento manual por item (ver pedido "Empresa Citrotec", item 3)
  const [manualBusca, setManualBusca] = useState('')
  const [manualItem, setManualItem] = useState(null)
  const [manualEtapa, setManualEtapa] = useState('montagem')
  const [manualPercentual, setManualPercentual] = useState('100')
  const [manualObservacao, setManualObservacao] = useState('')

  // Bandejas — controle manual semanal (ver item 3 do pedido "Ajuste no
  // casamento dos CRs + Bandejas")
  const [bandejasValores, setBandejasValores] = useState({}) // { [tag]: niveisConcluidosString }
  const [bandejasLancamentosFase, setBandejasLancamentosFase] = useState([])
  const [carregandoBandejas, setCarregandoBandejas] = useState(false)
  const [salvandoBandejas, setSalvandoBandejas] = useState(false)

  // Baseline QUALISOLDA (item 1.6/2; por escopo — ver migration 0032)
  const [escopoBaseline, setEscopoBaseline] = useState(ESCOPOS_QUALISOLDA[0].chave)
  const [modoBaseline, setModoBaseline] = useState('xlsx') // 'xlsx' | 'antigo'
  const [arquivoBaseline, setArquivoBaseline] = useState(null)
  const [dataReferenciaBaseline, setDataReferenciaBaseline] = useState(() => quartaMaisRecente())
  const [dataQualisolda, setDataQualisolda] = useState('')
  const [datasQualisoldaDisponiveis, setDatasQualisoldaDisponiveis] = useState([])

  const [baseAtiva, setBaseAtiva] = useState(null)
  const [processando, setProcessando] = useState(false)
  const [erro, setErro] = useState(null)
  const [previa, setPrevia] = useState(null) // { tipo: 'semanal'|'baseline'|'base_massas', ... }
  const [confirmando, setConfirmando] = useState(false)
  const [mensagemSucesso, setMensagemSucesso] = useState(null)

  // Espelhamento de área gêmea (ver pedido "Fase I = Fase II")
  const areaGemea = configAreaGemea(fase)
  const [espelhando, setEspelhando] = useState(false)
  const [relatorioEspelho, setRelatorioEspelho] = useState(null)

  const [envios, setEnvios] = useState([])
  const [carregandoEnvios, setCarregandoEnvios] = useState(false)

  const empresas = useMemo(() => empresasDaFase(fase), [fase])

  useEffect(() => {
    setEmpresa((atual) => (empresasDaFase(fase).includes(atual) ? atual : empresasDaFase(fase)[0] ?? ''))
    if (tipoEnvio === 'baseline_qualisolda' && fase !== 'destilaria_fase_1') setTipoEnvio('semanal')
    setPrevia(null)
    setErro(null)
  }, [fase]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    let ativo = true
    fetchBaseAtiva(fase)
      .then((res) => ativo && setBaseAtiva(res))
      .catch((err) => ativo && setErro(err.message))
    return () => {
      ativo = false
    }
  }, [fase])

  useEffect(() => {
    if (tipoEnvio !== 'baseline_qualisolda' || modoBaseline !== 'antigo') return
    fetchDatasQualisoldaAntigas(escopoBaseline)
      .then(setDatasQualisoldaDisponiveis)
      .catch((err) => setErro(err.message))
  }, [tipoEnvio, modoBaseline, escopoBaseline])

  // --- Bandejas (ver item 3 do pedido "Ajuste no casamento dos CRs +
  // --- Bandejas") -----------------------------------------------------
  useEffect(() => {
    if (tipoEnvio !== 'bandejas') return
    setCarregandoBandejas(true)
    fetchBandejasLancamentos(fase)
      .then(setBandejasLancamentosFase)
      .catch((err) => setErro(err.message))
      .finally(() => setCarregandoBandejas(false))
  }, [tipoEnvio, fase])

  // Pré-preenche os campos com o lançamento já existente nesta data (se
  // houver) sempre que a data ou os lançamentos carregados mudam.
  useEffect(() => {
    if (tipoEnvio !== 'bandejas') return
    const porTag = {}
    for (const tag of Object.keys(NIVEIS_TOTAIS_BANDEJA)) {
      const existente = bandejasLancamentosFase.find((l) => l.tag === tag && l.data_referencia === dataReferencia)
      porTag[tag] = existente ? String(existente.niveis_concluidos) : ''
    }
    setBandejasValores(porTag)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tipoEnvio, dataReferencia, bandejasLancamentosFase])

  function massasBandejaDoItem(tag) {
    const torre = baseAtiva?.itens.find((i) => i.nome === `${tag}${SUFIXO_ITEM_TORRE}`)
    const bandejas = baseAtiva?.itens.find((i) => i.nome === `${tag}${SUFIXO_ITEM_BANDEJAS}`)
    const massaVazio = torre?.massa_kg ?? null
    const massaBandejas = bandejas?.massa_kg ?? null
    const massaTotal = massaVazio !== null && massaBandejas !== null ? massaVazio + massaBandejas : null
    return { massaTotal, massaVazio, massaBandejas }
  }

  function ultimoNivelAte(tag, dataISO) {
    const eventos = bandejasLancamentosFase.filter((l) => l.tag === tag && l.data_referencia <= dataISO).sort((a, b) => b.data_referencia.localeCompare(a.data_referencia))
    return eventos[0]?.niveis_concluidos ?? null
  }

  const linhasBandejas = useMemo(() => {
    return Object.entries(NIVEIS_TOTAIS_BANDEJA).map(([tag, niveisTotais]) => {
      const { massaTotal, massaVazio, massaBandejas } = massasBandejaDoItem(tag)
      const pesoPorNivel = massaBandejas !== null && niveisTotais > 0 ? massaBandejas / niveisTotais : null
      const niveisConcluidos = Number(bandejasValores[tag] || 0)
      const kgMontado = pesoPorNivel !== null ? pesoPorNivel * Math.min(niveisConcluidos, niveisTotais) : null
      const percentualAvanco = massaBandejas !== null && massaBandejas > 0 && kgMontado !== null ? (kgMontado / massaBandejas) * 100 : null
      const anterior = ultimoNivelAte(tag, quartaAnterior(dataReferencia))
      return {
        tag,
        niveisTotais,
        aConfirmar: NIVEIS_A_CONFIRMAR_BANDEJA.includes(tag),
        massaTotal,
        massaVazio,
        massaBandejas,
        pesoPorNivel,
        niveisConcluidos,
        kgMontado,
        percentualAvanco,
        excedeTotal: niveisConcluidos > niveisTotais,
        regrediu: anterior !== null && niveisConcluidos < anterior,
      }
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bandejasValores, baseAtiva, bandejasLancamentosFase, dataReferencia])

  const totalBandejas = linhasBandejas.reduce(
    (acc, l) => ({
      massaBandejas: acc.massaBandejas + (l.massaBandejas ?? 0),
      kgMontado: acc.kgMontado + (l.kgMontado ?? 0),
    }),
    { massaBandejas: 0, kgMontado: 0 },
  )

  async function handleSalvarBandejas() {
    setSalvandoBandejas(true)
    setErro(null)
    try {
      for (const linha of linhasBandejas) {
        if (bandejasValores[linha.tag] === '' || bandejasValores[linha.tag] === undefined) continue
        await lancarNiveisBandeja({
          fase,
          tag: linha.tag,
          dataReferencia,
          niveisConcluidos: linha.niveisConcluidos,
          observacao: null,
          usuario,
        })
      }
      setMensagemSucesso(`Níveis de bandejas registrados para ${formatarDataBR(dataReferencia)}.`)
      const atualizados = await fetchBandejasLancamentos(fase)
      setBandejasLancamentosFase(atualizados)
    } catch (err) {
      setErro(err.message)
    } finally {
      setSalvandoBandejas(false)
    }
  }

  async function recarregarEnvios() {
    setCarregandoEnvios(true)
    try {
      const dados = await fetchEnvios(fase, {})
      setEnvios(dados)
    } catch (err) {
      setErro(err.message)
    } finally {
      setCarregandoEnvios(false)
    }
  }

  useEffect(() => {
    recarregarEnvios()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fase])

  function limparPrevia() {
    setPrevia(null)
    setMensagemSucesso(null)
    setErro(null)
  }

  // --- Processar: Avanço semanal ----------------------------------------

  async function processarSemanal() {
    if (!arquivoXml) return setErro('Selecione o arquivo .xml antes de processar.')
    if (!baseAtiva) return setErro('Esta fase ainda não tem uma Base de massas importada — importe a base primeiro (Tipo de envio "Base de massas").')
    setProcessando(true)
    setErro(null)
    try {
      const escopo = escopoEmpresa(fase, empresa)
      const materialUnico = escopo?.materiais?.length === 1 ? escopo.materiais[0] : undefined
      const linhasBrutas = await processarXmlAvint(arquivoXml, { materialUnico })
      const indiceBase = construirIndiceBase(baseAtiva.itens)
      const { linhas, totais } = processarLinhasEnvio(linhasBrutas, {
        indiceBase,
        pesoFabricacao: baseAtiva.base.peso_fabricacao,
        pesoMontagem: baseAtiva.base.peso_montagem,
        fase,
        empresa,
      })
      if (deveBloquearPorNaoCasados(totais)) {
        setErro(
          `${totais.itensNaoCasados} de ${totais.itensLidos} itens (${(100 - totais.aderenciaPercentual).toFixed(0)}%) não casaram com a base de massas — provavelmente a fase ou o arquivo estão errados. Envio bloqueado.`,
        )
        setProcessando(false)
        return
      }
      setPrevia({ tipo: 'semanal', linhas, totais, nomeArquivo: arquivoXml.name, tamanhoBytes: arquivoXml.size })
    } catch (err) {
      setErro(err.message)
    } finally {
      setProcessando(false)
    }
  }

  async function confirmarSemanal() {
    setConfirmando(true)
    setErro(null)
    try {
      await confirmarEnvioSemanal({
        fase,
        empresa,
        dataReferencia,
        nomeArquivo: previa.nomeArquivo,
        tamanhoBytes: previa.tamanhoBytes,
        linhas: previa.linhas,
        totais: previa.totais,
        usuario,
      })
      setMensagemSucesso('Envio semanal registrado com sucesso.')
      setPrevia(null)
      setArquivoXml(null)
      recarregarEnvios()
    } catch (err) {
      setErro(err.message)
    } finally {
      setConfirmando(false)
    }
  }

  // --- Lançamento manual por item (ver pedido "Empresa Citrotec") --------

  const resultadosManual = useMemo(() => {
    const termo = manualBusca.trim().toUpperCase()
    if (!termo || !baseAtiva) return []
    return baseAtiva.itens.filter((i) => i.nome.toUpperCase().includes(termo)).slice(0, 20)
  }, [manualBusca, baseAtiva])

  async function handleLancarManual() {
    if (!manualItem) return setErro('Busque e selecione um item (TAG/linha) antes de lançar.')
    if (!window.confirm(`Lançar ${manualPercentual}% (${manualEtapa}) em "${manualItem.nome}" para ${empresa}, ref. ${formatarDataBR(dataReferencia)}?`)) return
    setConfirmando(true)
    setErro(null)
    try {
      await lancarAvancoManual({
        fase,
        empresa,
        dataReferencia,
        item: manualItem,
        etapa: manualEtapa,
        percentual: manualPercentual,
        observacao: manualObservacao,
        usuario,
      })
      setMensagemSucesso(`Lançamento manual registrado com sucesso (${empresa} — ${manualItem.nome}).`)
      setManualBusca('')
      setManualItem(null)
      setManualObservacao('')
      recarregarEnvios()
    } catch (err) {
      setErro(err.message)
    } finally {
      setConfirmando(false)
    }
  }

  // --- Processar: Baseline QUALISOLDA (por escopo — ver item 1 do pedido
  //     de ajuste/migration 0032) ------------------------------------------

  function montarPreviaBaseline({ linhas, dataReferencia, nomeArquivo }) {
    const casados = linhas.filter((l) => l.itemId).length
    const categorias = resumoBaselinePorCategoria(linhas, baseAtiva.itens)
    setPrevia({
      tipo: 'baseline',
      escopo: escopoBaseline,
      dataReferencia,
      nomeArquivo,
      linhas,
      categorias,
      totais: { itensLidos: linhas.length, itensCasados: casados, itensNaoCasados: linhas.length - casados },
    })
  }

  async function processarBaselineXlsx() {
    if (!arquivoBaseline) return setErro('Selecione o memorial (.xlsx) do escopo escolhido.')
    if (!baseAtiva) return setErro('Esta fase ainda não tem uma Base de massas importada.')
    setProcessando(true)
    setErro(null)
    try {
      const linhasBrutas = await processarBaselineQualisoldaXlsx(escopoBaseline, arquivoBaseline)
      const indiceBase = construirIndiceBase(baseAtiva.itens)
      const usoPorChave = new Map()
      const linhas = linhasBrutas.map((l) => ({ ...l, itemId: casarItem(indiceBase, l.nomeOriginal, l.tipo, usoPorChave)?.id ?? null }))
      montarPreviaBaseline({ linhas, dataReferencia: dataReferenciaBaseline, nomeArquivo: arquivoBaseline.name })
    } catch (err) {
      setErro(err.message)
    } finally {
      setProcessando(false)
    }
  }

  async function processarBaselineAntigo() {
    if (!dataQualisolda) return setErro('Escolha a data de referência (corte) da QUALISOLDA.')
    if (!baseAtiva) return setErro('Esta fase ainda não tem uma Base de massas importada.')
    setProcessando(true)
    setErro(null)
    try {
      const { linhas, dataReferenciaReal } = await montarBaselineQualisolda(escopoBaseline, dataQualisolda, baseAtiva.itens, fase)
      if (linhas.length === 0) {
        setErro(`Não foi encontrado nenhum envio antigo da QUALISOLDA pro escopo "${ESCOPOS_QUALISOLDA.find((e) => e.chave === escopoBaseline)?.titulo}" até esta data.`)
        return
      }
      montarPreviaBaseline({ linhas, dataReferencia: dataReferenciaReal, nomeArquivo: `Importado das tabelas antigas (corte ${formatarDataBR(dataQualisolda)})` })
    } catch (err) {
      setErro(err.message)
    } finally {
      setProcessando(false)
    }
  }

  async function confirmarBaseline() {
    setConfirmando(true)
    setErro(null)
    try {
      await confirmarBaselineQualisolda({
        fase,
        escopo: previa.escopo,
        dataReferencia: previa.dataReferencia,
        linhas: previa.linhas,
        usuario,
        nomeArquivo: previa.nomeArquivo,
      })
      setMensagemSucesso('Baseline QUALISOLDA registrado com sucesso.')
      setPrevia(null)
      setArquivoBaseline(null)
      recarregarEnvios()
    } catch (err) {
      setErro(err.message)
    } finally {
      setConfirmando(false)
    }
  }

  // --- Processar: Base de massas ------------------------------------------

  /**
   * Os 2 campos (Carbono/Inox) ficam em zonas de drop SEPARADAS, mas o
   * usuário pode soltar os 2 arquivos de uma vez em cima de qualquer uma
   * delas — UploadArquivo não tenta adivinhar sozinho (ver item 1 do
   * pedido), só repassa a lista pra cá. Distribui pelo nome do arquivo
   * ("carbono"/"inox" no nome, que é como os memoriais da SB END/QUALISOLDA
   * já vêm nomeados); sem essas palavras, cai no fallback por ORDEM (1º =
   * Carbono, 2º = Inox).
   */
  function distribuirParBaseMassas(arquivos) {
    const [a, b] = arquivos
    const nomeA = a.name.toLowerCase()
    const nomeB = b.name.toLowerCase()
    const achaCarbono = (n) => n.includes('carbono')
    const achaInox = (n) => n.includes('inox')
    if (achaCarbono(nomeA) || achaInox(nomeB)) {
      setArquivoCarbono(a)
      setArquivoInox(b)
    } else if (achaCarbono(nomeB) || achaInox(nomeA)) {
      setArquivoCarbono(b)
      setArquivoInox(a)
    } else {
      setArquivoCarbono(a)
      setArquivoInox(b)
    }
  }

  async function processarBaseMassas() {
    if (!arquivoCarbono || !arquivoInox) return setErro('Selecione os 2 arquivos (Carbono e Inox/Equipamentos).')
    setProcessando(true)
    setErro(null)
    try {
      const resultado = await processarBaseMassasXlsx(fase, arquivoCarbono, arquivoInox)
      const totaisPorTipo = { tubulacao: 0, suporte: 0, equipamento: 0 }
      for (const item of resultado.itens) totaisPorTipo[item.tipo] += item.massaKg
      setPrevia({
        tipo: 'base_massas',
        itens: resultado.itens,
        totaisPorTipo,
        total: resultado.itens.reduce((s, i) => s + i.massaKg, 0),
      })
    } catch (err) {
      setErro(err.message)
    } finally {
      setProcessando(false)
    }
  }

  async function confirmarBaseMassas() {
    setConfirmando(true)
    setErro(null)
    try {
      const origem = origemBase.trim() || `Memorial de cálculo (${arquivoCarbono?.name} + ${arquivoInox?.name})`
      await importarBaseMassas({ fase, origem, itens: previa.itens, usuario })
      setMensagemSucesso(`Base de massas importada com sucesso (${previa.itens.length} itens).`)
      setPrevia(null)
      setArquivoCarbono(null)
      setArquivoInox(null)
      setOrigemBase('')
      fetchBaseAtiva(fase).then(setBaseAtiva)
    } catch (err) {
      setErro(err.message)
    } finally {
      setConfirmando(false)
    }
  }

  // --- Espelhar base de área gêmea (ver pedido "Fase I = Fase II") -------

  async function handleVerificarCobertura() {
    setEspelhando(true)
    setErro(null)
    setRelatorioEspelho(null)
    try {
      const semBaseline = await itensSemBaselineQualisolda(fase)
      setRelatorioEspelho({ novaBase: baseAtiva?.base ?? null, semBaseline })
    } catch (err) {
      setErro(err.message)
    } finally {
      setEspelhando(false)
    }
  }

  async function handleEspelharAreaGemea() {
    if (!areaGemea) return
    if (
      !window.confirm(
        `Gera uma NOVA revisão da base de massas de ${tituloFase(fase)} copiando a base ativa de ${tituloFase(areaGemea.faseEspelhada)} (mesmos itens/massas, nomes traduzidos). Os baselines QUALISOLDA já existentes continuam apontando pra revisão ANTERIOR até você reenviar os memoriais de novo (mesmo escopo/data) — essa é a forma de recalculá-los sobre a base nova. Continuar?`,
      )
    )
      return
    setEspelhando(true)
    setErro(null)
    setRelatorioEspelho(null)
    try {
      const novaBase = await espelharBaseDeAreaGemea(fase, usuario)
      const semBaseline = await itensSemBaselineQualisolda(fase)
      setRelatorioEspelho({ novaBase, semBaseline })
      setMensagemSucesso(
        `Base de massas espelhada com sucesso (revisão ${novaBase.revisao}). Reenvie os 2 memoriais do baseline QUALISOLDA (mesmo escopo/data de antes) pra recalculá-los sobre esta revisão.`,
      )
      fetchBaseAtiva(fase).then(setBaseAtiva)
      recarregarEnvios()
    } catch (err) {
      setErro(err.message)
    } finally {
      setEspelhando(false)
    }
  }

  // --- Histórico: editar data / excluir ----------------------------------

  async function handleEditarData(envio) {
    const novaData = window.prompt('Nova data de referência (dd/mm/aaaa):', formatarDataBR(envio.data_referencia))
    if (!novaData) return
    const [dia, mes, ano] = novaData.split('/')
    if (!dia || !mes || !ano) return window.alert('Data inválida — use o formato dd/mm/aaaa.')
    const iso = `${ano}-${mes.padStart(2, '0')}-${dia.padStart(2, '0')}`
    try {
      await editarDataEnvio(envio.id, iso)
      recarregarEnvios()
    } catch (err) {
      window.alert(err.message)
    }
  }

  async function handleExcluir(envio) {
    if (!window.confirm(`Excluir o envio de ${envio.empresa} em ${formatarDataBR(envio.data_referencia)}? Esta ação não pode ser desfeita pela interface.`)) return
    try {
      await excluirEnvio(envio.id)
      recarregarEnvios()
    } catch (err) {
      window.alert(err.message)
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <Secao titulo="Novo envio">
        <div className="mb-4 grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div>
            <Rotulo>Fase</Rotulo>
            <select className={classeInput} value={fase} onChange={(e) => setFase(e.target.value)}>
              {FASES_AVINT.map((f) => (
                <option key={f.chave} value={f.chave}>
                  {f.titulo}
                </option>
              ))}
            </select>
          </div>
          <div>
            <Rotulo>Tipo de envio</Rotulo>
            <select className={classeInput} value={tipoEnvio} onChange={(e) => { setTipoEnvio(e.target.value); limparPrevia() }}>
              {TIPOS_ENVIO.filter((t) => !t.soFase || t.soFase === fase).map((t) => (
                <option key={t.chave} value={t.chave}>
                  {t.titulo}
                </option>
              ))}
            </select>
          </div>
          {!baseAtiva && (
            <div className="flex items-end text-xs text-alert">Esta fase ainda não tem Base de massas importada.</div>
          )}
        </div>

        {tipoEnvio === 'semanal' && (
          <div className="flex flex-col gap-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div>
                <Rotulo>Empresa executora</Rotulo>
                <select className={classeInput} value={empresa} onChange={(e) => setEmpresa(e.target.value)}>
                  {empresas.map((emp) => (
                    <option key={emp} value={emp}>
                      {emp}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <Rotulo>Data de referência (quarta-feira)</Rotulo>
                <select className={classeInput} value={dataReferencia} onChange={(e) => setDataReferencia(e.target.value)}>
                  {quartas.map((q) => (
                    <option key={q.iso} value={q.iso}>
                      {q.br}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <Rotulo>Arquivo (.xml do MS Project)</Rotulo>
                <UploadArquivo accept=".xml" arquivo={arquivoXml} onArquivoChange={setArquivoXml} />
              </div>
            </div>
            <button
              type="button"
              disabled={processando || !arquivoXml}
              onClick={processarSemanal}
              className="self-start rounded-lg bg-navy px-4 py-2 text-sm font-medium text-white hover:bg-navy/90 disabled:opacity-50 dark:bg-slate-700"
            >
              {processando ? <Spinner className="h-4 w-4" /> : 'Processar arquivo'}
            </button>
          </div>
        )}

        {tipoEnvio === 'manual' && (
          <div className="flex flex-col gap-4">
            {!baseAtiva && <p className="text-sm text-alert">Esta fase ainda não tem Base de massas importada.</p>}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div>
                <Rotulo>Empresa</Rotulo>
                <select className={classeInput} value={empresa} onChange={(e) => setEmpresa(e.target.value)}>
                  {empresas.map((emp) => (
                    <option key={emp} value={emp}>
                      {emp}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <Rotulo>Data de referência (quarta-feira)</Rotulo>
                <select className={classeInput} value={dataReferencia} onChange={(e) => setDataReferencia(e.target.value)}>
                  {quartas.map((q) => (
                    <option key={q.iso} value={q.iso}>
                      {q.br}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <Rotulo>% considerado</Rotulo>
                <input
                  type="number"
                  min="0"
                  max="100"
                  step="0.1"
                  className={classeInput}
                  value={manualPercentual}
                  onChange={(e) => setManualPercentual(e.target.value)}
                />
              </div>
            </div>

            <div className="relative">
              <Rotulo>Item (busca por TAG/linha)</Rotulo>
              <input
                className={classeInput}
                placeholder="ex.: E-720"
                value={manualItem ? manualItem.nome : manualBusca}
                onChange={(e) => {
                  setManualItem(null)
                  setManualBusca(e.target.value)
                }}
                disabled={!baseAtiva}
              />
              {!manualItem && resultadosManual.length > 0 && (
                <ul className="absolute z-10 mt-1 max-h-56 w-full overflow-auto rounded-lg border border-gray-300 bg-white shadow-lg dark:border-slate-600 dark:bg-slate-900">
                  {resultadosManual.map((i) => (
                    <li key={i.id}>
                      <button
                        type="button"
                        onClick={() => {
                          setManualItem(i)
                          setManualEtapa(i.tipo === 'equipamento' ? 'montagem' : 'montagem')
                        }}
                        className="block w-full px-3 py-1.5 text-left text-sm hover:bg-gray-100 dark:text-slate-100 dark:hover:bg-slate-700"
                      >
                        {i.nome} <span className="text-xs text-gray-400">({i.tipo})</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {manualItem && manualItem.tipo !== 'equipamento' && (
              <div>
                <Rotulo>Etapa</Rotulo>
                <select className={classeInput} value={manualEtapa} onChange={(e) => setManualEtapa(e.target.value)}>
                  {ETAPAS.map((et) => (
                    <option key={et.chave} value={et.chave}>
                      {et.titulo}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <Rotulo>Observação</Rotulo>
              <input
                className={classeInput}
                placeholder="ex.: Montagem concluída — lançamento manual até o envio do cronograma da Citrotec"
                value={manualObservacao}
                onChange={(e) => setManualObservacao(e.target.value)}
              />
            </div>

            <button
              type="button"
              disabled={confirmando || !manualItem}
              onClick={handleLancarManual}
              className="self-start rounded-lg bg-navy px-4 py-2 text-sm font-medium text-white hover:bg-navy/90 disabled:opacity-50 dark:bg-slate-700"
            >
              {confirmando ? <Spinner className="h-4 w-4" /> : 'Lançar avanço manual'}
            </button>
          </div>
        )}

        {tipoEnvio === 'bandejas' && (
          <div className="flex flex-col gap-4">
            {!baseAtiva && <p className="text-sm text-alert">Esta fase ainda não tem Base de massas importada.</p>}
            <div>
              <Rotulo>Data de referência (quarta-feira)</Rotulo>
              <select className={`${classeInput} max-w-xs`} value={dataReferencia} onChange={(e) => setDataReferencia(e.target.value)}>
                {quartas.map((q) => (
                  <option key={q.iso} value={q.iso}>
                    {q.br}
                  </option>
                ))}
              </select>
            </div>

            {carregandoBandejas ? (
              <Spinner className="h-5 w-5" />
            ) : (
              <div className="overflow-x-auto rounded-xl border border-gray-100 dark:border-slate-700">
                <table className="w-full min-w-[820px] text-sm">
                  <thead>
                    <tr className="bg-gray-50 text-xs uppercase text-gray-500 dark:bg-slate-700/40 dark:text-slate-400">
                      <th className="px-3 py-2 text-left">Equipamento</th>
                      <th className="px-3 py-2 text-right">Massa total (kg)</th>
                      <th className="px-3 py-2 text-right">Massa vazio (kg)</th>
                      <th className="px-3 py-2 text-right">Massa bandejas (kg)</th>
                      <th className="px-3 py-2 text-right">Níveis totais</th>
                      <th className="px-3 py-2 text-right">Peso/nível (kg)</th>
                      <th className="px-3 py-2 text-right">Níveis concluídos</th>
                      <th className="px-3 py-2 text-right">Kg montado</th>
                      <th className="px-3 py-2 text-right">% Avanço</th>
                    </tr>
                  </thead>
                  <tbody>
                    {linhasBandejas.map((l) => (
                      <tr key={l.tag} className="border-t border-gray-100 dark:border-slate-700">
                        <td className="px-3 py-1.5">
                          {l.tag}
                          {l.aConfirmar && (
                            <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-medium text-amber-700 dark:bg-amber-900/40 dark:text-amber-300">
                              níveis a confirmar
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-1.5 text-right tabular-nums">{formatarKg(l.massaTotal)}</td>
                        <td className="px-3 py-1.5 text-right tabular-nums">{formatarKg(l.massaVazio)}</td>
                        <td className="px-3 py-1.5 text-right tabular-nums">{formatarKg(l.massaBandejas)}</td>
                        <td className="px-3 py-1.5 text-right tabular-nums">{l.niveisTotais}</td>
                        <td className="px-3 py-1.5 text-right tabular-nums">{formatarKg(l.pesoPorNivel, 1)}</td>
                        <td className="px-3 py-1.5 text-right">
                          <input
                            type="number"
                            min="0"
                            className="w-24 rounded border border-gray-300 px-2 py-1 text-right text-sm dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100"
                            value={bandejasValores[l.tag] ?? ''}
                            onChange={(e) => setBandejasValores((v) => ({ ...v, [l.tag]: e.target.value }))}
                          />
                          {l.excedeTotal && <p className="mt-1 text-[11px] text-alert">acima dos {l.niveisTotais} níveis totais</p>}
                          {l.regrediu && <p className="mt-1 text-[11px] text-alert">regrediu vs. semana anterior</p>}
                        </td>
                        <td className="px-3 py-1.5 text-right tabular-nums">{formatarKg(l.kgMontado)}</td>
                        <td className="px-3 py-1.5 text-right tabular-nums">{formatarPercentual(l.percentualAvanco)}</td>
                      </tr>
                    ))}
                    <tr className="border-t-2 border-navy bg-gray-50 font-semibold dark:border-slate-500 dark:bg-slate-700/40">
                      <td className="px-3 py-2">TOTAL</td>
                      <td colSpan={2} />
                      <td className="px-3 py-2 text-right tabular-nums">{formatarKg(totalBandejas.massaBandejas)}</td>
                      <td colSpan={3} />
                      <td className="px-3 py-2 text-right tabular-nums">{formatarKg(totalBandejas.kgMontado)}</td>
                      <td className="px-3 py-2 text-right tabular-nums">
                        {formatarPercentual(totalBandejas.massaBandejas > 0 ? (totalBandejas.kgMontado / totalBandejas.massaBandejas) * 100 : null)}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            )}

            <button
              type="button"
              disabled={salvandoBandejas || !baseAtiva}
              onClick={handleSalvarBandejas}
              className="self-start rounded-lg bg-navy px-4 py-2 text-sm font-medium text-white hover:bg-navy/90 disabled:opacity-50 dark:bg-slate-700"
            >
              {salvandoBandejas ? <Spinner className="h-4 w-4" /> : 'Salvar níveis concluídos'}
            </button>
          </div>
        )}

        {tipoEnvio === 'baseline_qualisolda' && (
          <div className="flex flex-col gap-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div>
                <Rotulo>Escopo</Rotulo>
                <select className={classeInput} value={escopoBaseline} onChange={(e) => { setEscopoBaseline(e.target.value); limparPrevia() }}>
                  {ESCOPOS_QUALISOLDA.map((e) => (
                    <option key={e.chave} value={e.chave}>
                      {e.titulo}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <Rotulo>Origem</Rotulo>
                <select className={classeInput} value={modoBaseline} onChange={(e) => { setModoBaseline(e.target.value); limparPrevia() }}>
                  <option value="xlsx">Memorial de cálculo (.xlsx)</option>
                  <option value="antigo">Importar das tabelas antigas</option>
                </select>
              </div>
            </div>

            {modoBaseline === 'xlsx' ? (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
                  <Rotulo>Memorial do escopo (.xlsx)</Rotulo>
                  <UploadArquivo accept=".xlsx" arquivo={arquivoBaseline} onArquivoChange={setArquivoBaseline} />
                </div>
                <div>
                  <Rotulo>Data de referência do memorial (quarta-feira)</Rotulo>
                  <select className={classeInput} value={dataReferenciaBaseline} onChange={(e) => setDataReferenciaBaseline(e.target.value)}>
                    {quartas.map((q) => (
                      <option key={q.iso} value={q.iso}>
                        {q.br}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex items-end">
                  <button
                    type="button"
                    disabled={processando || !arquivoBaseline}
                    onClick={processarBaselineXlsx}
                    className="rounded-lg bg-navy px-4 py-2 text-sm font-medium text-white hover:bg-navy/90 disabled:opacity-50 dark:bg-slate-700"
                  >
                    {processando ? <Spinner className="h-4 w-4" /> : 'Processar memorial'}
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex flex-col gap-4">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                  <div>
                    <Rotulo>Data de referência da QUALISOLDA (corte)</Rotulo>
                    <select className={classeInput} value={dataQualisolda} onChange={(e) => setDataQualisolda(e.target.value)}>
                      <option value="">Selecione...</option>
                      {datasQualisoldaDisponiveis.map((d) => (
                        <option key={d} value={d}>
                          {formatarDataBR(d)}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <p className="text-xs text-gray-500 dark:text-slate-400">
                  Monta o baseline a partir do último envio já gravado deste escopo nas tabelas do módulo antigo, com data até a
                  selecionada — a data REAL do envio encontrado é a que fica gravada (pode ser anterior ao corte escolhido).
                </p>
                <button
                  type="button"
                  disabled={processando || !dataQualisolda}
                  onClick={processarBaselineAntigo}
                  className="self-start rounded-lg bg-navy px-4 py-2 text-sm font-medium text-white hover:bg-navy/90 disabled:opacity-50 dark:bg-slate-700"
                >
                  {processando ? <Spinner className="h-4 w-4" /> : 'Montar prévia do baseline'}
                </button>
              </div>
            )}
          </div>
        )}

        {tipoEnvio === 'base_massas' && areaGemea && (
          <div className="mb-4 rounded-xl border border-accent/30 bg-accent/5 p-4 dark:border-accent/40 dark:bg-accent/10">
            <p className="mb-2 text-sm text-navy dark:text-slate-100">
              {tituloFase(fase)} é fisicamente igual a {tituloFase(areaGemea.faseEspelhada)} (unidades gêmeas) — a base de massas pode ser
              gerada copiando item por item da base ativa de {tituloFase(areaGemea.faseEspelhada)}, em vez de reimportar um memorial
              próprio.
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={espelhando}
                onClick={handleEspelharAreaGemea}
                className="rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white hover:bg-accent/90 disabled:opacity-50"
              >
                {espelhando ? <Spinner className="h-4 w-4" /> : `Espelhar da ${tituloFase(areaGemea.faseEspelhada)}`}
              </button>
              {baseAtiva && (
                <button
                  type="button"
                  disabled={espelhando}
                  onClick={handleVerificarCobertura}
                  className="rounded-lg border border-gray-300 px-4 py-2 text-sm text-gray-600 hover:bg-gray-50 disabled:opacity-50 dark:border-slate-600 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  {espelhando ? <Spinner className="h-4 w-4" /> : 'Verificar cobertura do baseline QUALISOLDA'}
                </button>
              )}
            </div>
          </div>
        )}

        {tipoEnvio === 'base_massas' && (
          <div className="flex flex-col gap-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div>
                <Rotulo>{fase === 'destilaria_fase_2' ? 'Memorial — Carbono (.xlsx)' : 'Memorial — Interligação de Carbono (.xlsx)'}</Rotulo>
                <UploadArquivo accept=".xlsx" arquivo={arquivoCarbono} onArquivoChange={setArquivoCarbono} onParDeArquivos={distribuirParBaseMassas} />
              </div>
              <div>
                <Rotulo>{fase === 'destilaria_fase_2' ? 'Memorial — Inox e Equipamentos (.xlsx)' : 'Memorial — Interligação de Inox e Equipamentos (.xlsx)'}</Rotulo>
                <UploadArquivo accept=".xlsx" arquivo={arquivoInox} onArquivoChange={setArquivoInox} onParDeArquivos={distribuirParBaseMassas} />
              </div>
              <div>
                <Rotulo>Origem (opcional)</Rotulo>
                <input className={classeInput} placeholder="ex.: MC SB END Rev01" value={origemBase} onChange={(e) => setOrigemBase(e.target.value)} />
              </div>
            </div>
            {baseAtiva && (
              <p className="text-xs text-amber-600 dark:text-amber-400">
                Já existe uma base de massas ativa (revisão {baseAtiva.base.revisao}, {baseAtiva.itens.length} itens) — reimportar cria uma
                revisão nova e preserva o histórico de avanços já gravados.
              </p>
            )}
            <button
              type="button"
              disabled={processando || !arquivoCarbono || !arquivoInox}
              onClick={processarBaseMassas}
              className="self-start rounded-lg bg-navy px-4 py-2 text-sm font-medium text-white hover:bg-navy/90 disabled:opacity-50 dark:bg-slate-700"
            >
              {processando ? <Spinner className="h-4 w-4" /> : 'Processar memoriais'}
            </button>
          </div>
        )}

        {erro && <p className="mt-4 text-sm text-alert">{erro}</p>}
        {mensagemSucesso && <p className="mt-4 text-sm text-success">{mensagemSucesso}</p>}
      </Secao>

      {relatorioEspelho && <RelatorioEspelho relatorio={relatorioEspelho} fase={fase} />}

      {previa?.tipo === 'semanal' && (
        <Secao titulo="Prévia do envio">
          <div className="mb-4 grid grid-cols-2 gap-4 sm:grid-cols-4">
            <Metrica rotulo="Itens lidos" valor={previa.totais.itensLidos} />
            <Metrica rotulo="Casados" valor={previa.totais.itensCasados} />
            <Metrica rotulo="Não casados" valor={previa.totais.itensNaoCasados} />
            <Metrica rotulo="Massa realizada" valor={`${formatarKg(previa.totais.massaRealizadaKg)} kg`} />
          </div>
          {previa.linhas.some((l) => l.foraDeEscopo) && (
            <p className="mb-2 text-sm text-alert">
              {previa.linhas.filter((l) => l.foraDeEscopo).length} item(ns) fora do escopo esperado de {empresa} — gerará alerta.
            </p>
          )}
          {!previa.linhas.every((l) => l.casado) && (
            <details className="mb-4 text-xs text-gray-500 dark:text-slate-400">
              <summary className="cursor-pointer">Ver itens não casados ({previa.linhas.filter((l) => !l.casado).length})</summary>
              <ul className="mt-2 list-disc pl-5">
                {previa.linhas
                  .filter((l) => !l.casado)
                  .slice(0, 30)
                  .map((l, i) => (
                    <li key={i}>{l.itemNomeBruto}</li>
                  ))}
              </ul>
            </details>
          )}
          <BotoesConfirmar onConfirmar={confirmarSemanal} onCancelar={limparPrevia} confirmando={confirmando} />
        </Secao>
      )}

      {previa?.tipo === 'baseline' && (
        <Secao titulo={`Prévia do baseline QUALISOLDA — ${ESCOPOS_QUALISOLDA.find((e) => e.chave === previa.escopo)?.titulo}`}>
          <div className="mb-4 grid grid-cols-2 gap-4 sm:grid-cols-4">
            <Metrica rotulo="Itens" valor={previa.totais.itensLidos} />
            <Metrica rotulo="Casados" valor={previa.totais.itensCasados} />
            <Metrica rotulo="Não casados" valor={previa.totais.itensNaoCasados} />
            <Metrica rotulo="Data de referência" valor={formatarDataBR(previa.dataReferencia)} />
          </div>
          {previa.totais.itensNaoCasados > 0 && (
            <p className="mb-2 text-sm text-alert">
              {previa.totais.itensNaoCasados} item(ns) não casaram com a Base de massas ativa — não entram na massa realizada abaixo.
            </p>
          )}
          <p className="mb-2 text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-slate-400">
            Massa realizada por categoria (conferir contra o resumo do próprio memorial)
          </p>
          <div className="mb-4 overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-gray-200 text-left text-xs uppercase tracking-wide text-gray-500 dark:border-slate-700 dark:text-slate-400">
                  <th className="py-2 pr-3">Categoria</th>
                  <th className="py-2 pr-3 text-right">Massa (kg)</th>
                  <th className="py-2 pr-3 text-right">Realizado (kg)</th>
                  <th className="py-2 pr-3 text-right">Avanço</th>
                </tr>
              </thead>
              <tbody>
                {previa.categorias
                  .filter((c) => c.massa > 0)
                  .map((c) => (
                    <tr key={c.chave} className="border-b border-gray-100 dark:border-slate-700">
                      <td className="py-2 pr-3">{c.titulo}</td>
                      <td className="py-2 pr-3 text-right tabular-nums">{formatarKg(c.massa)}</td>
                      <td className="py-2 pr-3 text-right tabular-nums">{formatarKg(c.realizado)}</td>
                      <td className="py-2 pr-3 text-right font-medium">{formatarPercentual(c.percentual, 2)}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
          <BotoesConfirmar onConfirmar={confirmarBaseline} onCancelar={limparPrevia} confirmando={confirmando} />
        </Secao>
      )}

      {previa?.tipo === 'base_massas' && (
        <Secao titulo="Prévia da base de massas">
          <div className="mb-4 grid grid-cols-2 gap-4 sm:grid-cols-4">
            <Metrica rotulo="Tubulação" valor={`${formatarKg(previa.totaisPorTipo.tubulacao)} kg`} />
            <Metrica rotulo="Suportes" valor={`${formatarKg(previa.totaisPorTipo.suporte)} kg`} />
            <Metrica rotulo="Equipamentos" valor={`${formatarKg(previa.totaisPorTipo.equipamento)} kg`} />
            <Metrica rotulo="Total" valor={`${formatarKg(previa.total)} kg`} />
          </div>
          <p className="mb-4 text-xs text-gray-500 dark:text-slate-400">
            {previa.itens.length} itens · peso de etapa Fabricação {formatarPercentual(PESO_ETAPA_PADRAO.fabricacao * 100, 0)} / Montagem{' '}
            {formatarPercentual(PESO_ETAPA_PADRAO.montagem * 100, 0)} (padrão do Avanço Integrado, igual nas 2 fases)
          </p>
          <BotoesConfirmar onConfirmar={confirmarBaseMassas} onCancelar={limparPrevia} confirmando={confirmando} />
        </Secao>
      )}

      <Secao titulo={`Histórico de envios — ${tituloFase(fase)}`}>
        {carregandoEnvios ? (
          <Spinner className="h-5 w-5" />
        ) : envios.length === 0 ? (
          <p className="text-sm text-gray-500 dark:text-slate-400">Nenhum envio ainda.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-gray-200 text-left text-xs uppercase tracking-wide text-gray-500 dark:border-slate-700 dark:text-slate-400">
                  <th className="py-2 pr-3">Tipo</th>
                  <th className="py-2 pr-3">Empresa</th>
                  <th className="py-2 pr-3">Data ref.</th>
                  <th className="py-2 pr-3">Arquivo</th>
                  <th className="py-2 pr-3">Aderência</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2 pr-3">Ações</th>
                </tr>
              </thead>
              <tbody>
                {envios.map((envio) => (
                  <tr key={envio.id} className="border-b border-gray-100 dark:border-slate-700">
                    <td className="py-2 pr-3">{envio.tipo_envio === 'semanal' ? 'Semanal' : 'Baseline QUALISOLDA'}</td>
                    <td className="py-2 pr-3">{envio.empresa}</td>
                    <td className="py-2 pr-3">{formatarDataBR(envio.data_referencia)}</td>
                    <td className="py-2 pr-3">{envio.nome_arquivo}</td>
                    <td className="py-2 pr-3">{formatarPercentual(envio.aderencia_percentual, 0)}</td>
                    <td className="py-2 pr-3">{envio.ativo ? 'Ativo' : 'Substituído/excluído'}</td>
                    <td className="py-2 pr-3">
                      {envio.ativo && (
                        <div className="flex gap-2">
                          <button type="button" className="text-accent hover:underline" onClick={() => handleEditarData(envio)}>
                            Editar data
                          </button>
                          <button type="button" className="text-alert hover:underline" onClick={() => handleExcluir(envio)}>
                            Excluir
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Secao>

      <AvintAlertasPainel fase={fase} usuario={usuario} podeTratar />
    </div>
  )
}

function Metrica({ rotulo, valor }) {
  return (
    <div className="rounded-xl bg-gray-50 p-3 dark:bg-slate-900">
      <p className="text-lg font-semibold text-navy dark:text-slate-100">{valor}</p>
      <p className="text-[11px] uppercase tracking-wide text-gray-400 dark:text-slate-500">{rotulo}</p>
    </div>
  )
}

/** Relatório do espelhamento de área gêmea (ver pedido "Fase I = Fase II", item "me mostre"). */
function RelatorioEspelho({ relatorio, fase }) {
  const { novaBase, semBaseline } = relatorio
  return (
    <Secao titulo={`Base de massas espelhada — ${tituloFase(fase)}`}>
      <div className="mb-4 grid grid-cols-2 gap-4 sm:grid-cols-3">
        <Metrica rotulo="Revisão nova" valor={novaBase.revisao} />
        <Metrica rotulo="Massa total" valor={novaBase.totais?.geral ? `${formatarKg(novaBase.totais.geral)} kg` : '—'} />
        <Metrica rotulo="Itens sem baseline QUALISOLDA" valor={semBaseline.length} />
      </div>
      <p className="mb-3 text-xs text-gray-500 dark:text-slate-400">
        Reenvie os memoriais do baseline QUALISOLDA (Tipo de envio "Baseline QUALISOLDA", mesmo escopo/data de antes) pra recalculá-los
        contra esta revisão — o histórico abaixo ainda mostra os baselines antigos até você reenviar.
      </p>
      {semBaseline.length > 0 && (
        <details className="text-xs text-gray-500 dark:text-slate-400">
          <summary className="cursor-pointer">Ver itens da base sem nenhum avanço herdado da QUALISOLDA ({semBaseline.length})</summary>
          <ul className="mt-2 list-disc pl-5">
            {semBaseline.slice(0, 200).map((i, idx) => (
              <li key={idx}>
                {i.nome} ({i.tipo}) — {formatarKg(i.massa)} kg
              </li>
            ))}
          </ul>
        </details>
      )}
    </Secao>
  )
}

function BotoesConfirmar({ onConfirmar, onCancelar, confirmando }) {
  return (
    <div className="flex gap-3">
      <button
        type="button"
        disabled={confirmando}
        onClick={onConfirmar}
        className="rounded-lg bg-success px-4 py-2 text-sm font-medium text-white hover:bg-success/90 disabled:opacity-50"
      >
        {confirmando ? <Spinner className="h-4 w-4" /> : 'Confirmar envio'}
      </button>
      <button type="button" onClick={onCancelar} className="rounded-lg border border-gray-300 px-4 py-2 text-sm text-gray-600 dark:border-slate-600 dark:text-slate-300">
        Cancelar
      </button>
    </div>
  )
}
