import { readFileSync, writeFileSync, readdirSync } from 'node:fs'
import { validateSnapshot } from './src/check.mjs'
const read=(path,encoding='utf8')=>readFileSync(new URL(path,import.meta.url),encoding).replaceAll('\r\n','\n')
const data=['64','51','8'].map(n=>validateSnapshot(JSON.parse(read('fixtures/sn'+n+'.json'))))
const mixedCase=JSON.parse(read('fixtures/mixed.case.json'))
const handoff=JSON.stringify(mixedCase.snapshot)===JSON.stringify(data[0])?mixedCase.candidate:null
const captures=readdirSync(new URL('fixtures/',import.meta.url)).filter(f=>/^finney-\d+-\d+\.json$/.test(f)).sort().map(f=>validateSnapshot(JSON.parse(read('fixtures/'+f))))
captures.sort((a,b)=>b.block-a.block||a.netuid-b.netuid)
const field={
  history:validateSnapshot(JSON.parse(read('fixtures/history-51-9748856.json'))),
  patches:JSON.parse(read('fixtures/field.json')),
  emissions:JSON.parse(read('fixtures/lium-emissions.json')).observations
}
const code=['src/yuma.mjs','src/check.mjs','src/topk.mjs','src/settled.mjs','web/insights.js','web/cases.js','web/view.js'].map(path=>read(path)
  .replace(/^import .* from '\.\/yuma\.mjs'$/gm,'')
  .replace(/^export /gm,'')).join('\n')
const inline=x=>JSON.stringify(x).replaceAll('<','\\u003c')
const html=`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; font-src data:; script-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'">
<title>Weightshift · Bittensor release replay</title>
<style>
@font-face{font-family:Inter;font-style:normal;font-weight:100 900;src:url('data:font/woff2;base64,${read('assets/Inter.woff2','base64')}') format('woff2')}
${read('web/style.css')}
${read('web/insights.css')}
${read('web/cases.css')}
</style>
</head>
<body>
<header></header><main></main><footer></footer>
<dialog aria-labelledby="dialogtitle"></dialog>
<div id="toast" role="status" hidden></div><div role="tooltip" hidden id="tip"></div>
<input type="file" id="file" accept=".json,application/json" hidden>
<noscript>Please enable JavaScript for local replay.</noscript>
<script>
'use strict'
const embedded=${inline(data)}
const mixed=${inline(handoff)}
const observations=${inline(captures)}
const fieldData=${inline(field)}
const interLicense=${inline(read('assets/OFL.txt'))}
${code.replace(/<\/script/gi,'<\\/script')}
</script>
</body></html>`
writeFileSync(new URL('lab.html',import.meta.url),html)
console.log('Built lab.html · '+Math.ceil(Buffer.byteLength(html)/1024)+' KiB')
await import('./tools/build-gate.mjs')
await import('./tools/build-trial.mjs')
