import {readFileSync,writeFileSync,readdirSync,existsSync} from 'node:fs'
import {incidentCases,readFixture} from './gate-cases.mjs'
import {example} from './regression.mjs'
import {verify} from '../src/verify.mjs'
const path=s=>new URL('../'+s,import.meta.url)
const read=s=>readFileSync(path(s),'utf8').replaceAll('\r\n','\n')
const assets={incidents:incidentCases(),split:readFixture('capture/bad'),repaired:readFixture('capture/fixed'),observations:[]}
if(existsSync(path('fixtures/observations')))assets.observations=readdirSync(path('fixtures/observations'))
.filter(x=>/^sn[0-9]+-m[0-9]+(-before)?\.json$/.test(x)).sort().map(x=>({file:x,...readFixture('observations/'+x.slice(0,-5))}))
if(existsSync(path('fixtures/provenance/regression.json')))assets.bench=readFixture('provenance/regression')
if(existsSync(path('fixtures/provenance/holdout.json')))assets.holdout=readFixture('provenance/holdout')
for(const history of assets.incidents)for(const v of history.versions)verify(v.packet)
assets.example=example('shifted')
assets.pins=[readFixture('gate/finney-baseline'),readFixture('gate/sn51-baseline')]
assets.references=['shared-error','review-candidate','review-fixed'].map(k=>readFixture('gate/'+k))
assets.independent=readFixture('gate/review-lock')
assets.strict=readFixture('gate/sn93-update-lock')
const body=['src/bind.mjs','src/verify.mjs','web/gate.js','web/finney.js','web/reference.js','web/controller.js'].map(k=>read(k).replace(/^import .* from '\.\/bind\.mjs'$/gm,'').replace(/^export /gm,'')).join('\n')
const html=`<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; font-src data:; script-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'">
<title>Weightshift · Validator weight checks</title>
<style>
@font-face{font-family:Inter;font-weight:100 900;src:url('data:font/woff2;base64,${readFileSync(path('assets/Inter.woff2'),'base64')}') format('woff2')}
${read('web/gate.css')}
</style></head>
<body><header></header><main></main><footer></footer><dialog aria-labelledby="modalTitle"></dialog>
<input type="file" accept=".json,application/json" id="pick" hidden>
<input type="file" accept=".json,application/json" id="pick-lock" hidden><div role="status" id="message" hidden></div>
<noscript>Enable JavaScript for local replay.</noscript>
<script>'use strict'
const data=${JSON.stringify(assets).replaceAll('<','\\u003c')}
const fontLicense=${JSON.stringify(read('assets/OFL.txt')).replaceAll('<','\\u003c')}
${body.replace(/<\/script/gi,'<\\/script')}
start()
</script></body></html>`
writeFileSync(path('index.html'),html)
console.log('Built index.html · '+Math.ceil(Buffer.byteLength(html)/1024)+' KiB')
