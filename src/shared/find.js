export function rangesIn(root, needle, limit) {
  const nodes = []
  let text = ''
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  while (walker.nextNode()) {
    nodes.push({ node: walker.currentNode, start: text.length })
    text += walker.currentNode.data
  }
  const point = (offset) => {
    let low = 0
    let high = nodes.length - 1
    while (low < high) {
      const middle = (low + high + 1) >> 1
      if (nodes[middle].start <= offset) low = middle
      else high = middle - 1
    }
    return [nodes[low].node, offset - nodes[low].start]
  }
  const ranges = []
  const haystack = text.toLowerCase()
  for (let at = haystack.indexOf(needle); at !== -1 && ranges.length < limit; at = haystack.indexOf(needle, at + needle.length)) {
    const range = new Range()
    range.setStart(...point(at))
    range.setEnd(...point(at + needle.length))
    ranges.push(range)
  }
  return ranges
}

export function paint(ranges, index) {
  CSS.highlights.delete('myspace-find')
  CSS.highlights.delete('myspace-find-current')
  if (!ranges.length) return
  CSS.highlights.set('myspace-find', new Highlight(...ranges))
  CSS.highlights.set('myspace-find-current', new Highlight(ranges[index]))
}
