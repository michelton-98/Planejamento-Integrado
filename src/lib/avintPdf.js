import { jsPDF } from 'jspdf'
import { CORES, MARGEM_X, carregarLogos, desenharCabecalho, desenharRodape, hexParaRgb } from './pdfShared'
import { formatarDataBR, formatarKg, formatarPercentual } from './avintConfig'

// PDF da Visão Geral do Avanço Integrado — A4 PAISAGEM, sempre em fundo
// claro (mesmo com o app em modo escuro: aqui só desenhamos cores fixas,
// nunca lemos classes/tema da tela — ver item 3 do prompt original).
// Reaproveita o cabeçalho/rodapé/logos padrão de pdfShared.js (mesmo usado
// nos relatórios de RDO/Validações).

function desenharCard(doc, x, y, largura, altura, { titulo, percentual, linhaKg, delta, cor }) {
  doc.setFillColor(...hexParaRgb(CORES.cinzaClaro))
  doc.roundedRect(x, y, largura, altura, 5, 5, 'F')
  doc.setFillColor(...hexParaRgb(cor))
  doc.roundedRect(x, y, largura, 5, 2, 2, 'F')
  doc.rect(x, y + 3, largura, 2, 'F')

  doc.setFont('helvetica', 'bold')
  doc.setFontSize(9)
  doc.setTextColor(...hexParaRgb(CORES.navy))
  doc.text(titulo, x + largura / 2, y + 22, { align: 'center', maxWidth: largura - 16 })

  doc.setFontSize(26)
  doc.setTextColor(...hexParaRgb(cor))
  doc.text(percentual, x + largura / 2, y + 48, { align: 'center' })

  doc.setFont('helvetica', 'normal')
  doc.setFontSize(8.5)
  doc.setTextColor(...hexParaRgb(CORES.cinzaTexto))
  doc.text(linhaKg, x + largura / 2, y + 63, { align: 'center' })

  if (delta) {
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(8)
    doc.setTextColor(...hexParaRgb(delta.cor))
    doc.text(delta.texto, x + largura / 2, y + 77, { align: 'center' })
  }
}

const CORES_LINHA_GRUPO = '#eef2f7'

/**
 * Gera e baixa o PDF da Visão Geral — `linhasTabela`: saída de
 * montarLinhasTabela (avintIndicadores.js) por fase, já combinada; `cards`:
 * array de 3 `{ titulo, percentual, realizadoKg, previstoKg, deltaPP, cor, saldoKg? }`.
 */
export async function gerarPdfVisaoGeral({ dataReferencia, cards, linhasFaseI, linhasFaseII, totalFaseI, totalFaseII }) {
  const logos = await carregarLogos()
  const doc = new jsPDF({ unit: 'pt', format: 'a4', orientation: 'landscape' })
  const pageWidth = doc.internal.pageSize.getWidth()
  const larguraUtil = pageWidth - MARGEM_X * 2

  let y = desenharCabecalho(doc, {
    logos,
    titulo: 'Avanço Integrado — Destilarias',
    subtitulo: `Data de referência: ${formatarDataBR(dataReferencia)}`,
    nota: null,
  })

  const larguraCard = (larguraUtil - 24) / 3
  cards.forEach((card, i) => {
    desenharCard(doc, MARGEM_X + i * (larguraCard + 12), y, larguraCard, 88, card)
  })
  y += 102

  // --- Tabela principal: Cód. | Etapa/Item | Fase I (Prev/Real/Av) | Fase II (idem) | Geral (Av) ---
  const colunas = [
    { titulo: '', largura: 22 },
    { titulo: 'Etapa / Item', largura: 170 },
    { titulo: 'Fase I — Massa (kg)', largura: 72, align: 'right' },
    { titulo: 'Fase I — Realizado (kg)', largura: 72, align: 'right' },
    { titulo: 'Fase I — Avanço', largura: 55, align: 'right' },
    { titulo: 'Fase II — Massa (kg)', largura: 72, align: 'right' },
    { titulo: 'Fase II — Realizado (kg)', largura: 72, align: 'right' },
    { titulo: 'Fase II — Avanço', largura: 55, align: 'right' },
    { titulo: 'Geral — Avanço', largura: 55, align: 'right' },
  ]
  const escala = larguraUtil / colunas.reduce((s, c) => s + c.largura, 0)
  const colX = []
  let acc = MARGEM_X
  for (const c of colunas) {
    colX.push(acc)
    acc += c.largura * escala
  }

  function cabecalhoTabela() {
    doc.setFillColor(...hexParaRgb(CORES.navy))
    doc.rect(MARGEM_X, y, larguraUtil, 20, 'F')
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(7.5)
    doc.setTextColor(255, 255, 255)
    colunas.forEach((c, i) => {
      doc.text(c.titulo, colX[i] + (c.align === 'right' ? c.largura * escala - 4 : 4), y + 13, { align: c.align === 'right' ? 'right' : 'left' })
    })
    y += 20
  }

  cabecalhoTabela()

  function linhaTabela(linha, { grupo = false, total = false } = {}) {
    if (y > doc.internal.pageSize.getHeight() - 60) {
      doc.addPage()
      y = 40
      cabecalhoTabela()
    }
    const altura = 16
    if (grupo || total) {
      doc.setFillColor(...hexParaRgb(total ? CORES.cinzaTrilha : CORES_LINHA_GRUPO))
      doc.rect(MARGEM_X, y, larguraUtil, altura, 'F')
    }
    doc.setFont('helvetica', grupo || total ? 'bold' : 'normal')
    doc.setFontSize(7.5)
    doc.setTextColor(...hexParaRgb(CORES.navy))

    const valores = [
      linha.codigo ?? '',
      linha.titulo,
      formatarKg(linha.faseI.previsto),
      formatarKg(linha.faseI.realizado),
      formatarPercentual(linha.faseI.avanco, 1),
      formatarKg(linha.faseII.previsto),
      formatarKg(linha.faseII.realizado),
      formatarPercentual(linha.faseII.avanco, 1),
      formatarPercentual(linha.geral, 1),
    ]
    valores.forEach((valor, i) => {
      const c = colunas[i]
      doc.text(String(valor), colX[i] + (c.align === 'right' ? c.largura * escala - 4 : 4), y + 11, { align: c.align === 'right' ? 'right' : 'left' })
    })
    y += altura
  }

  for (let i = 0; i < linhasFaseI.length; i++) {
    const a = linhasFaseI[i]
    const b = linhasFaseII[i]
    const previstoGeral = a.previsto + b.previsto
    const realizadoGeral = a.realizado + b.realizado
    linhaTabela(
      {
        codigo: a.codigo,
        titulo: a.titulo,
        faseI: a,
        faseII: b,
        geral: previstoGeral > 0 ? (realizadoGeral / previstoGeral) * 100 : 0,
      },
      { grupo: true },
    )
    for (let j = 0; j < a.sub.length; j++) {
      const subA = a.sub[j]
      const subB = b.sub[j]
      const pGeral = subA.previsto + subB.previsto
      const rGeral = subA.realizado + subB.realizado
      linhaTabela({
        codigo: subA.codigo,
        titulo: subA.titulo,
        faseI: subA,
        faseII: subB,
        geral: pGeral > 0 ? (rGeral / pGeral) * 100 : 0,
      })
    }
  }

  const previstoGeralTotal = totalFaseI.previsto + totalFaseII.previsto
  const realizadoGeralTotal = totalFaseI.realizado + totalFaseII.realizado
  linhaTabela(
    {
      titulo: 'TOTAL',
      faseI: totalFaseI,
      faseII: totalFaseII,
      geral: previstoGeralTotal > 0 ? (realizadoGeralTotal / previstoGeralTotal) * 100 : 0,
    },
    { total: true },
  )

  const totalPaginas = doc.internal.getNumberOfPages()
  for (let p = 1; p <= totalPaginas; p++) {
    doc.setPage(p)
    desenharRodape(doc, `Referente a ${formatarDataBR(dataReferencia)}`, `${p} de ${totalPaginas}`)
  }

  doc.save(`avanco-integrado-${dataReferencia}.pdf`)
}
