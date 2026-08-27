import type { ProcessTemplate, Role } from '../types/process'
import { boxOf, edgeGeometry, graphBounds, shapePath } from './shapes'
import { NODE_KINDS } from './nodeKinds'

/**
 * Bild-/PDF-Export eines Prozesses (Konzept "Export").
 *
 * Baut bewusst eine eigenständige, statische SVG-Zeichnung aus den Bausteinen statt die
 * interaktive Arbeitsfläche (`GraphCanvas.tsx`) zu fotografieren: deren Bausteine nutzen
 * CSS-Variablen (Theme-Farben) und `foreignObject`/HTML für die Beschriftung - beides würde in
 * einer eigenständig geladenen SVG-Datei (ohne Zugriff auf das Stylesheet der Seite) unstyled
 * oder gar nicht dargestellt. Diese Zeichnung nutzt dieselbe Geometrie
 * (`shapePath`/`boxOf`/`edgeGeometry`, exakte Form wie im Editor), aber feste Farben und
 * echten SVG-Text statt HTML - dadurch unabhängig von Theme/Stylesheet reproduzierbar.
 */

const PADDING = 40
const LINE_HEIGHT = 15

function escapeXml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

/** Grobe Wortumbruch-Schätzung - reicht für eine lesbare Export-Zeichnung, muss nicht pixelgenau sein. */
function wrapText(text: string, maxCharsPerLine: number, maxLines: number): string[] {
  const words = text.split(/\s+/).filter(Boolean)
  const lines: string[] = ['']
  for (const word of words) {
    const line = lines[lines.length - 1]
    const candidate = line ? `${line} ${word}` : word
    if (candidate.length <= maxCharsPerLine || !line) {
      lines[lines.length - 1] = candidate
    } else if (lines.length < maxLines) {
      lines.push(word)
    } else {
      lines[lines.length - 1] = `${line.slice(0, -1)}…`
      return lines
    }
  }
  return lines
}

function renderTemplateSvg(template: ProcessTemplate, roles: Role[]): { svg: string; width: number; height: number } {
  const bounds = graphBounds(template.nodes)
  if (!bounds) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="120"><rect width="400" height="120" fill="white" /><text x="20" y="60" font-family="system-ui, sans-serif" font-size="14">Keine Bausteine</text></svg>`
    return { svg, width: 400, height: 120 }
  }

  const dx = PADDING - bounds.minX
  const dy = PADDING - bounds.minY
  const width = bounds.maxX - bounds.minX + PADDING * 2
  const height = bounds.maxY - bounds.minY + PADDING * 2

  const shiftedNodes = template.nodes.map((n) => ({ ...n, position: { x: n.position.x + dx, y: n.position.y + dy } }))
  const nodeById = new Map(shiftedNodes.map((n) => [n.id, n]))
  const roleById = new Map(roles.map((r) => [r.id, r]))

  const nodesSvg = shiftedNodes
    .map((node) => {
      const box = boxOf(node)
      const meta = NODE_KINDS[node.kind]
      const maxCharsPerLine = Math.max(8, Math.floor(box.width / 7))
      const lines = wrapText(node.name, maxCharsPerLine, 2)
      const startY = box.y + box.height / 2 - ((lines.length - 1) * LINE_HEIGHT) / 2
      const nameTspans = lines
        .map((line, i) => `<tspan x="${box.x + box.width / 2}" y="${startY + i * LINE_HEIGHT}">${escapeXml(line)}</tspan>`)
        .join('')
      const role = node.roleId ? roleById.get(node.roleId) : undefined
      const roleSvg = role
        ? `<text x="${box.x + box.width / 2}" y="${box.y + box.height - 10}" text-anchor="middle" font-family="system-ui, sans-serif" font-size="10" fill="${role.color}">${escapeXml(role.name)}</text>`
        : ''
      return `<path d="${shapePath(node.kind, box)}" fill="white" stroke="${meta.color}" stroke-width="1.5" />
        <text text-anchor="middle" font-family="system-ui, sans-serif" font-size="12" font-weight="600" fill="#1e293b">${nameTspans}</text>
        ${roleSvg}`
    })
    .join('\n')

  const edgesSvg = template.edges
    .map((edge) => {
      const from = nodeById.get(edge.from)
      const to = nodeById.get(edge.to)
      if (!from || !to) return ''
      const geo = edgeGeometry(from, to)
      const labelSvg = edge.label
        ? `<rect x="${geo.labelX - 18}" y="${geo.labelY - 9}" width="36" height="16" rx="4" fill="white" stroke="#cbd5e1" />
           <text x="${geo.labelX}" y="${geo.labelY + 3}" text-anchor="middle" font-family="system-ui, sans-serif" font-size="10" font-weight="600" fill="#334155">${escapeXml(edge.label)}</text>`
        : ''
      return `<path d="${geo.path}" stroke="#94a3b8" stroke-width="1.75" fill="none" marker-end="url(#arrow)" />${labelSvg}`
    })
    .join('\n')

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
    <defs>
      <marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
        <path d="M 0 0 L 10 5 L 0 10 z" fill="#94a3b8" />
      </marker>
    </defs>
    <rect x="0" y="0" width="${width}" height="${height}" fill="white" />
    ${edgesSvg}
    ${nodesSvg}
  </svg>`
  return { svg, width, height }
}

async function svgToPngBlob(svg: string, width: number, height: number, scale = 2): Promise<Blob> {
  const svgBlob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' })
  const url = URL.createObjectURL(svgBlob)
  try {
    const img = new Image()
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve()
      img.onerror = () => reject(new Error('SVG konnte nicht geladen werden'))
      img.src = url
    })
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(width * scale)
    canvas.height = Math.round(height * scale)
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('Canvas nicht verfügbar')
    ctx.fillStyle = 'white'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('PNG konnte nicht erzeugt werden'))), 'image/png')
    })
  } finally {
    URL.revokeObjectURL(url)
  }
}

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

function slugify(name: string): string {
  return name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'prozess'
}

export async function exportTemplateAsImage(template: ProcessTemplate, roles: Role[]): Promise<void> {
  const { svg, width, height } = renderTemplateSvg(template, roles)
  const blob = await svgToPngBlob(svg, width, height)
  downloadBlob(blob, `${slugify(template.name)}.png`)
}

export async function exportTemplateAsPdf(template: ProcessTemplate, roles: Role[]): Promise<void> {
  // Dynamisch geladen statt am Dateikopf, damit pdf-lib (~400 KB) nicht im Haupt-Bundle landet,
  // das jede Nutzerin lädt - gleiches Muster wie in PdfAnnotator.tsx.
  const { PDFDocument } = await import('pdf-lib')
  const { svg, width, height } = renderTemplateSvg(template, roles)
  const pngBlob = await svgToPngBlob(svg, width, height)
  const pngBytes = new Uint8Array(await pngBlob.arrayBuffer())

  const pdfDoc = await PDFDocument.create()
  const pngImage = await pdfDoc.embedPng(pngBytes)
  // Bei sehr großen Prozessen auf eine handhabbare Seitengröße herunterskalieren, statt eine
  // unpraktisch riesige Einzelseite zu erzeugen.
  const maxWidth = 1600
  const scaleDown = Math.min(1, maxWidth / width)
  const pageWidth = width * scaleDown
  const pageHeight = height * scaleDown
  const page = pdfDoc.addPage([pageWidth, pageHeight])
  page.drawImage(pngImage, { x: 0, y: 0, width: pageWidth, height: pageHeight })
  const pdfBytes = await pdfDoc.save()
  // `Blob` erwartet eine Ansicht über ein reines ArrayBuffer, pdf-lib liefert eine über
  // ArrayBufferLike (schließt SharedArrayBuffer ein) - Kopie in ein frisches Uint8Array behebt
  // den daraus entstehenden Typkonflikt.
  downloadBlob(new Blob([new Uint8Array(pdfBytes)], { type: 'application/pdf' }), `${slugify(template.name)}.pdf`)
}
