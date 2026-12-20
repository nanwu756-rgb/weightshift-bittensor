#!/usr/bin/env node
import {readFileSync,statSync,realpathSync,appendFileSync} from 'node:fs'
import {isAbsolute,relative,resolve,sep} from 'node:path'
import {parseArgs} from 'node:util'
import {bindObservation} from './src/bind.mjs'
import {errorResult} from './src/error.mjs'
import {LIMIT,markdown,parseDocument,verify} from './src/verify.mjs'

const env=process.env
const action=process.argv[2]==='--action'
const usage='node gate.mjs PACKET.json [--lock CONTRACT.json] [--observation RE-READ.json] [--format md|json]'
function load(file){
  if(action){
    if(!file||isAbsolute(file)||!env.GITHUB_WORKSPACE)throw Error('PATH')
    const base=realpathSync(env.GITHUB_WORKSPACE)
    file=realpathSync(resolve(base,file))
    const rel=relative(base,file)
    if(isAbsolute(rel)||rel.split(sep)[0]==='..')throw Error('PATH')
  }
  const st=statSync(file)
  if(!st.isFile()||st.size>LIMIT)throw Error('SIZE')
  return parseDocument(readFileSync(file,'utf8'))
}
let result,fmt='md'
try{
  const {values,positionals}=parseArgs({args:action?[]:process.argv.slice(2),allowPositionals:true,options:{
    lock:{type:'string'},format:{type:'string'},observation:{type:'string'},help:{type:'boolean'}}})
  if(values.help){console.log(usage);process.exit(0)}
  fmt=values.format??fmt
  if(!['md','json'].includes(fmt)||!action&&positionals.length!==1)throw Error('USAGE')
  const file=action?env.WS_PACKET:positionals[0]
  const lock=action?env.WS_LOCK:values.lock
  if((action||lock!==undefined)&&!lock)throw Error('LOCK_REQUIRED')
  let sample=load(file)
  const observation=action?(env.WS_OBSERVATION||undefined):values.observation
  if(observation!==undefined)sample=bindObservation(sample,load(observation))
  result=verify(sample,lock?load(lock):undefined)
}catch(err){
  result=errorResult(err)
}
const output=result.status==='ERROR'?'## Weightshift 2 · ERROR\n\n'+result.code+' · Check input, version and policy. Run with --help.\n':markdown(result)
if(action){
  try{
    appendFileSync(env.GITHUB_STEP_SUMMARY,output+'\n')
    appendFileSync(env.GITHUB_OUTPUT,'status='+result.status+'\nexit-code='+result.exitCode+'\nreason='+result.code+'\n')
  }catch{console.error('Unable to write GitHub outputs');process.exit(2)}
}
process.stdout.write(fmt==='json'?JSON.stringify(result,null,2)+'\n':output)
process.exitCode=result.exitCode
