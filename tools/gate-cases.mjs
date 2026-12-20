import {readFileSync, writeFileSync, existsSync, mkdirSync} from 'node:fs'
import {verify} from '../src/verify.mjs'
import assert from 'node:assert/strict'

export function readFixture(path) {
  return JSON.parse(readFileSync(new URL('../fixtures/'+path+'.json',import.meta.url),'utf8'))
}
export function incidentCases(){
  return ['leadpoet','lium','gm'].map(id=>{
    const raw=readFixture('provenance/'+id)
    const key=id==='leadpoet'?'gateway':id==='gm'?'budget':'sdk'
    return {id,name:raw.project,source:raw.source,key,proof:raw.constructed227,
      versions:raw.runs.map(({id:rev,input,expected,actual,revision,rejected})=>{
        const packet={version:2,context:{network:'replay',netuid:raw.netuid,mechid:0},
          policy:{require:[key],protect:id==='leadpoet'?[]:id==='gm'?[7]:[2]},
          expected, observed:{[key]:actual}}
        const v=verify(packet)
        assert.equal(v.status,rev==='fixed'?'PASS':'BLOCK')
        if(rejected)assert.equal(v.code,'LENGTH')
        return {id:rev,revision,input,packet}
      })}
  })
}
export function contract(packet){
  const {context,policy,expected}=packet
  return {context,policy,expected}
}
export function chainPacket(obs) {
  const {netuid,mechid,block,validatorUid,hash,validatorIdentity,targetIdentityDigest}=obs
  return {version:2,context:{network:'finney',netuid,mechid,block,validatorUid,hash,validatorIdentity,targetIdentityDigest},
    policy:{require:['chain']},expected:obs.row,observed:{}}
}
export function generate(write=false){
  const base=new URL('../fixtures/gate/',import.meta.url)
  if(write)mkdirSync(base,{recursive:true})
  function output(file,doc){
    const path=new URL(file+'.json',base)
    const data=JSON.stringify(doc,null,2)+'\n'
    if(write)writeFileSync(path,data)
    else assert.equal(readFileSync(path,'utf8').replaceAll('\r\n','\n'),data,'stale fixtures/gate/'+file+'.json')
  }
  for(const c of incidentCases()){
    const locked=contract(c.versions.at(-1).packet)
    output(c.id+'-lock',locked)
    for(const v of c.versions){
      const report=verify(v.packet,locked)
      output(c.id+'-'+v.id,v.packet)
      console.log(c.id,v.id,report.status,report.code)
    }
    if(c.id==='leadpoet'){
      const corrected=c.versions.at(-1).packet
      output('incomplete',{...corrected,observed:{}})
      // Independent controls for a validator sending to two destinations.
      const both={...corrected,policy:{require:['gateway','sdk']},
        observed:{sdk:corrected.expected,gateway:c.versions[0].packet.observed.gateway}}
      output('split',both)
      output('split-lock',contract(both))
    }
  }
  output('finney-baseline',chainPacket(readFixture('observations/sn93-m1')))
  const obs=readFixture('observations/sn51-m0')
  const old=readFixture('finney-51-9756416')
  assert.equal(old.metadata.chain.hash,obs.hash)
  const scores=old.validators.find(v=>v.uid===obs.validatorUid).weights
  const max=Math.max(...scores.map(p=>p[1]))
  const packet=chainPacket(obs)
  packet.expected={uids:scores.map(p=>p[0]),weights:scores.map(p=>Math.round(p[1]/max*65535))}
  assert.equal(verify({...packet,observed:{chain:obs.row}}).status,'PASS')
  output('sn51-baseline',packet)
  // Same SN51-derived synthetic case as trial_blockmachine.py (swap_both).
  // Preserve the raw storage order and keep every scenario off the chain path.
  const replay={version:2,context:{network:'replay',netuid:51,mechid:0},policy:{require:['sdk']}}
  const swapped=structuredClone(obs.row)
  assert.deepEqual(swapped.uids.slice(0,2),[1,7])
  assert.deepEqual(swapped.weights.slice(0,2),[37,1083])
  swapped.weights.splice(0,2,1083,37)
  const changed={...replay,observed:{sdk:swapped}}
  const control={...replay,observed:{sdk:obs.row}}
  output('shared-error',{...changed,expected:swapped})
  output('review-candidate',changed)
  output('review-fixed',control)
  output('review-lock',contract({...replay,expected:obs.row}))
  const pinned=contract(chainPacket(readFixture('observations/sn93-m1')))
  output('sn93-update-lock',{...pinned,policy:{...pinned.policy,requireUpdateSince:9757051}})
}
