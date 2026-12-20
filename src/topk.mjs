/**
 * Reproduce examples/scorer.py --validator UID --top-k K on a v1 snapshot.
 * Return the complete replacement row as a new patch. See docs/topk.md.
 */
export function topK(s, uid, k) {
  const u16 = n => Number.isInteger(n) && n >= 0 && n <= 65535
  if (!s || s.version !== 1 || !u16(s.netuid) || !s.netuid ||
      !Number.isSafeInteger(s.block) || s.block < 0 ||
      (s.mechid !== undefined && s.mechid !== 0) ||
      (s.metadata?.mechid !== undefined && s.metadata.mechid !== 0)) {
    throw new Error('Expected a version 1 snapshot for mechanism 0')
  }
  if (!u16(uid)) throw new Error('Validator UID must be an integer in [0,65535]')
  if (!Number.isSafeInteger(k) || k < 1) throw new Error('K must be a positive integer')
  if (!Array.isArray(s.validators) || !s.validators.length || s.validators.length > 256 ||
      !Array.isArray(s.miners) || !s.miners.length || s.miners.length > 4096) {
    throw new Error('Expected a nonempty snapshot with at most 256 validators and 4096 targets')
  }
  const ids = list => {
    const seen = new Set()
    for (const entry of list) {
      if (!u16(entry?.uid) || seen.has(entry.uid)) throw new Error('Invalid or duplicate UID')
      seen.add(entry.uid)
    }
    return seen
  }
  const targets = ids(s.miners)
  if (!ids(s.validators).has(uid)) throw new Error('Unknown validator UID ' + uid)
  const row = s.validators.find(v => v.uid === uid)
  if (!Array.isArray(row.weights) || !row.weights.length) throw new Error('Selected validator has no weights')
  const seen = new Set()
  for (const pair of row.weights) {
    if (!Array.isArray(pair) || pair.length !== 2 || !targets.has(pair[0]) || seen.has(pair[0])) {
      throw new Error('Expected a unique known target UID per weight')
    }
    seen.add(pair[0])
    if (!Number.isFinite(pair[1]) || pair[1] < 1e-30 || pair[1] > 65535) {
      throw new Error('Expected a positive finite weight in [1e-30,65535]')
    }
  }

  // Keep all ties in the original score domain, then emit in ascending UID order.
  const ranked = row.weights.slice().sort((a, b) => b[1] - a[1])
  const peak = ranked[0][1]
  const cutoff = ranked[Math.min(k, ranked.length) - 1][1]
  const weights = []
  for (const [target, score] of ranked) {
    if (score < cutoff) break
    // Match Python round((score / peak) * 65535), including half-way ties.
    const scaled = (score / peak) * 65535
    const lower = Math.floor(scaled)
    const fraction = scaled - lower
    const value = fraction > 0.5 || (fraction === 0.5 && lower % 2 === 1) ? lower + 1 : lower
    if (value) weights.push([target, value])
  }
  weights.sort((a, b) => a[0] - b[0])
  return { version: 1, netuid: s.netuid, block: s.block, rows: [{ uid, weights }] }
}
