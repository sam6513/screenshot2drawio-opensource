// Applied once to newly imported native cells; saved human edits are never restyled.
export function styleImportedDiagram(xml, Parser = DOMParser, Serializer = XMLSerializer) {
  const doc = new Parser().parseFromString(xml, 'application/xml')
  if (doc.querySelector('parsererror') || !doc.querySelector('mxGraphModel')) throw new Error('流程图样式导入失败，请刷新重试。')
  const cells = [...doc.querySelectorAll('mxCell')]
  const styles = new Map(cells.map(cell => [cell, new Map((cell.getAttribute('style') || '').split(';').filter(Boolean).map(entry => {
    const separator = entry.indexOf('=')
    return separator < 0 ? [entry, ''] : [entry.slice(0, separator), entry.slice(separator + 1)]
  }))]))
  const pollutants = new Set(cells.filter(cell => cell.getAttribute('edge') === '1' && styles.get(cell).get('dashed') === '1').map(cell => cell.getAttribute('target')))
  for (const cell of cells) {
    const style = styles.get(cell)
    const set = values => { for (const [key, value] of Object.entries(values)) style.set(key, value) }
    if (cell.getAttribute('edge') === '1') {
      set({ edgeStyle: 'orthogonalEdgeStyle', rounded: '0', curved: '0', startArrow: 'none', endArrow: 'block', startSize: '3', endSize: '3', labelBackgroundColor: '#d9d9d9', strokeColor: '#36393d', fontColor: '#1f2328' })
      if (style.get('dashed') === '1') set({ dashPattern: '2 3' })
    } else if (cell.getAttribute('vertex') === '1' && !style.has('group')) {
      set({ whiteSpace: 'wrap', strokeWidth: '1', fontColor: '#1f2328' })
      if (!style.has('edgeLabel')) set({ fillColor: '#ffffff', strokeColor: '#36393d' })
      if (style.get('shape') === 'process') set({ fillColor: '#eeeeee', strokeColor: '#36393d' })
      if (pollutants.has(cell.getAttribute('id') || cell.parentElement?.getAttribute('id'))) set({ rounded: '1', arcSize: '50', fillColor: 'none', strokeColor: 'none' })
    }
    cell.setAttribute('style', [...style].map(([key, value]) => value === '' ? key : key + '=' + value).join(';') + ';')
  }
  return new Serializer().serializeToString(doc)
}

// draw.io treats even "stroke-dasharray:0" as dashed. Let solid Mermaid arrows keep their native line type.
export function forDrawioImport(source) {
  return source.replace(/^([ \t]*linkStyle[ \t]+\S+[ \t]+)([^\n]*)$/gm, (line, prefix, properties) => {
    const parts = properties.trim().replace(/;$/, '').split(/,(?![^()]*\))/)
    const kept = parts.filter(part => !/^\s*stroke-dasharray\s*:\s*(?:none|0(?:px)?(?:\s+0(?:px)?)*)\s*$/i.test(part))
    if (kept.length === parts.length) return line
    return kept.length ? prefix + kept.join(',') : ''
  })
}
