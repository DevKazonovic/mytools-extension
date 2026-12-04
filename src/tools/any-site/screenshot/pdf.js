const MAX_POINTS = 14400
const encoder = new TextEncoder()

const number = (value) => String(Math.round(value * 100) / 100)

export async function pdfFromJpegs(pages) {
  const chunks = []
  const offsets = []
  let length = 0
  const push = (part) => {
    const bytes = typeof part === 'string' ? encoder.encode(part) : part
    chunks.push(bytes)
    length += bytes.length
  }
  const object = (id, ...parts) => {
    offsets[id] = length
    push(`${id} 0 obj\n`)
    for (const part of parts) push(part)
    push('\nendobj\n')
  }

  push('%PDF-1.4\n')
  push(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]))
  object(1, '<< /Type /Catalog /Pages 2 0 R >>')
  object(2, `<< /Type /Pages /Kids [${pages.map((_, index) => `${3 + index * 3} 0 R`).join(' ')}] /Count ${pages.length} >>`)
  for (const [index, page] of pages.entries()) {
    const pageId = 3 + index * 3
    const fit = Math.min(1, MAX_POINTS / Math.max(page.pointWidth, page.pointHeight))
    const width = number(page.pointWidth * fit)
    const height = number(page.pointHeight * fit)
    const drawing = `q ${width} 0 0 ${height} 0 0 cm /Im0 Do Q`
    const image = new Uint8Array(await page.jpeg.arrayBuffer())
    object(pageId, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${width} ${height}] /Resources << /XObject << /Im0 ${pageId + 2} 0 R >> >> /Contents ${pageId + 1} 0 R >>`)
    object(pageId + 1, `<< /Length ${drawing.length} >>\nstream\n${drawing}\nendstream`)
    object(pageId + 2, `<< /Type /XObject /Subtype /Image /Width ${page.width} /Height ${page.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${image.length} >>\nstream\n`, image, '\nendstream')
  }
  const count = 2 + pages.length * 3
  const xref = length
  push(`xref\n0 ${count + 1}\n0000000000 65535 f \n`)
  for (let id = 1; id <= count; id++) push(`${String(offsets[id]).padStart(10, '0')} 00000 n \n`)
  push(`trailer\n<< /Size ${count + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`)
  return new Blob(chunks, { type: 'application/pdf' })
}
