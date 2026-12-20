// A file can bind a public row to an exact context, never prove its own provenance.
// Keep these checks identical in the standalone page and CLI. verify() handles policy.
const boundObservations = new WeakMap()

// A JSON round trip deliberately loses this association. Recheck the live
// context and arrays too, since JS callers can mutate a packet after binding.
export function observationDetails(packet) {
  const saved = boundObservations.get(packet)
  if (!saved) return null
  const c = packet.context, r = packet.observed?.chain
  if (!c || !r || Object.keys(c).length !== Object.keys(saved.context).length
    || !Object.keys(saved.context).every(k => Object.hasOwn(c,k) && c[k] === saved.context[k])
    || !['uids','weights'].every(k => Array.isArray(r[k]) && r[k].length === saved.row[k].length
      && saved.row[k].every((n,i) => r[k][i] === n))) return null
  return {...saved.details,pendingCommitBlocks:[...saved.details.pendingCommitBlocks]}
}

export function bindObservation(packet, raw) {
  const check = (ok, code) => { if (!ok) throw new Error(code) }
  const record = x => x !== null && typeof x === 'object' && !Array.isArray(x)
  const int = (x, max=Number.MAX_SAFE_INTEGER, min=0) =>
    Number.isSafeInteger(x) && x >= min && x <= max
  const digest = x => typeof x === 'string' && /^[0-9a-f]{64}$/.test(x) && x !== '0'.repeat(64)
  const hash = x => typeof x === 'string' && x.startsWith('0x') && digest(x.slice(2))
  const timestamp = x => {
    if (typeof x !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?\+00:00$/.test(x)) return false
    const seconds = x.slice(0,19)
    const time = new Date(seconds+'Z')
    return Number.isFinite(time.getTime()) && time.toISOString().slice(0,19)===seconds
  }
  const shape = (x, fields) => record(x) && Object.keys(x).length === fields.length
    && fields.every(k => Object.hasOwn(x,k))
  check(record(packet) && packet.version === 2 && record(packet.context)
    && record(packet.observed), 'OBSERVATION_PACKET')
  check(packet.observed.chain == null, 'CHAIN_ALREADY_SET')
  const c = packet.context
  check(shape(raw, [
    'schema','network','genesis','block','hash','parent','specVersion','timestamp',
    'finalizedAtRead','netuid','mechid','mechanismIndex','mechanismCount','validatorUid',
    'validatorRegistration','validatorIdentity','metagraphActive','validatorPermit','activityCutoff',
    'epochConsensus','commitReveal','lastUpdate','ageBlocks','pendingCommitBlocks','row',
    'targetIdentityDigest','targetsRegisteredAfterUpdate'
  ]) && raw.schema === 'weightshift/observation/1', 'OBSERVATION_SCHEMA')
  check(raw.network === 'finney'
    && raw.genesis === '0x2f0555cc76fc2840a25a6ea3b9637146806f1f44b090c175ffde2a7e5ab36c03'
    && ['network','netuid','mechid','validatorUid','block','hash'].every(k=>c[k]===raw[k])
    && int(raw.netuid,4095,1) && int(raw.validatorUid,65535)
    && int(raw.mechanismCount,16,1) && int(raw.mechid,raw.mechanismCount-1)
    && raw.mechanismIndex === raw.netuid + 4096*raw.mechid, 'OBSERVATION_SCOPE')
  check(int(raw.block,Number.MAX_SAFE_INTEGER,2) && hash(raw.hash) && hash(raw.parent)
    && raw.hash !== raw.parent && raw.hash !== raw.genesis && raw.parent !== raw.genesis
    && int(raw.finalizedAtRead) && raw.finalizedAtRead > raw.block
    && int(raw.specVersion,4294967295,1) && timestamp(raw.timestamp), 'OBSERVATION_HEADER')
  check(int(raw.lastUpdate,raw.block) && raw.ageBlocks === raw.block - raw.lastUpdate
    && typeof raw.commitReveal === 'boolean' && typeof raw.metagraphActive === 'boolean'
    && typeof raw.validatorPermit === 'boolean' && int(raw.activityCutoff,65535)
    && ['Yuma','Null'].includes(raw.epochConsensus)
    && Array.isArray(raw.pendingCommitBlocks)
    && raw.pendingCommitBlocks.every((b,i,a)=>int(b,raw.lastUpdate) && (!i || b>=a[i-1])),
    'OBSERVATION_UPDATES')
  check(int(raw.validatorRegistration,raw.block) && digest(raw.validatorIdentity)
    && digest(raw.targetIdentityDigest), 'OBSERVATION_IDENTITY')
  if (Object.hasOwn(c,'validatorIdentity') || Object.hasOwn(c,'targetIdentityDigest')) {
    check(c.validatorIdentity === raw.validatorIdentity && c.targetIdentityDigest === raw.targetIdentityDigest,
      'OBSERVATION_IDENTITY')
  }
  const r = raw.row
  check(shape(r,['uids','weights']) && Array.isArray(r.uids) && Array.isArray(r.weights)
    && int(r.uids.length,65536,1) && r.uids.length === r.weights.length
    && new Set(r.uids).size === r.uids.length && r.uids.every(x=>int(x,65535))
    && r.weights.every(x=>int(x,65535)) && r.weights.some(x=>x>0), 'OBSERVATION_ROW')
  // When a current registration is newer than the update, the row alone cannot
  // carry the old vote forward to this identity. Preserve it as diagnostic data.
  check(raw.validatorRegistration <= raw.lastUpdate
    && raw.pendingCommitBlocks.every(b=>b>=raw.validatorRegistration)
    && Array.isArray(raw.targetsRegisteredAfterUpdate)
    && raw.targetsRegisteredAfterUpdate.length===0, 'OBSERVATION_REGISTRATION')
  const bound = {...packet,context:{...c},observed:{...packet.observed,chain:{uids:[...r.uids],weights:[...r.weights]}}}
  boundObservations.set(bound,{
    context:{...c},row:{uids:[...r.uids],weights:[...r.weights]},
    details:{lastUpdate:raw.lastUpdate,ageBlocks:raw.ageBlocks,commitReveal:raw.commitReveal,
      pendingCommitBlocks:[...raw.pendingCommitBlocks]}
  })
  return bound
}
