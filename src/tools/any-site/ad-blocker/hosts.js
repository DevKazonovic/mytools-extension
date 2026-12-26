var myspaceAdBlockerHosts = (() => {
  const BUCKETS = 64

  function bucketOf(host) {
    let hash = 0x811c9dc5
    for (let index = 0; index < host.length; index++) {
      hash ^= host.charCodeAt(index)
      hash = Math.imul(hash, 0x01000193) >>> 0
    }
    return hash % BUCKETS
  }

  function chainOf(host) {
    const labels = host.toLowerCase().split('.')
    if (labels.length < 2) return [host.toLowerCase()]
    const chain = []
    for (let index = 0; index <= labels.length - 2; index++) chain.push(labels.slice(index).join('.'))
    return chain
  }

  return { BUCKETS, bucketOf, chainOf, bucketKey: (host) => `ad-blocker:hosts:${bucketOf(host)}` }
})()
