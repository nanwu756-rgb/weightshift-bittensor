import {readFileSync,writeFileSync} from 'node:fs'
const url=p=>new URL('../'+p,import.meta.url)
const read=p=>readFileSync(url(p),'utf8').replaceAll('\r\n','\n')
const js=['src/bind.mjs','src/verify.mjs','src/trial.mjs','web/trial.js'].map(p=>
  read(p).replace(/^import .* from '\.\/bind\.mjs';?$/gm,'').replace(/^export /gm,'')).join('\n')
const html=`<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>Weightshift · Private maintainer trial</title>
<style>
*{box-sizing:border-box}
:root{font:16px/1.55 "Segoe UI",Arial,sans-serif;color:#172046;background:#f6f8ff}
body{margin:0}header{background:white;border-bottom:1px solid #e0e4ef}
header div,main,footer{width:min(1140px,92%);margin:auto}
header div,.head,.actions,.facts,.metrics{display:flex;align-items:center;gap:14px;flex-wrap:wrap}
header div,.head{justify-content:space-between;padding:18px 0}
header b{font-size:21px;letter-spacing:-.6px}
header b:before{content:'W';display:inline-block;color:white;font-style:italic;background:#5145e5;padding:1px 8px;border-radius:9px;margin-right:10px}
header span,footer,.note{font-size:14px;color:#566380}
header span:before{content:'●';margin-right:7px;color:#00845b}
footer{margin:40px auto 30px;border-top:1px solid #d9deea;padding-top:15px}
.hero,.study{display:grid;align-items:start;grid-template-columns:minmax(0,1.26fr) minmax(350px,.88fr);gap:6%;padding:6vh 0 2vh}
.study{gap:24px;padding:0;grid-template-columns:minmax(0,1fr) minmax(300px,365px)}
.box,.row,.report{border-radius:18px;border:1px solid #d9deea;background:white;padding:28px}
.box{box-shadow:0 8px 30px rgba(37,47,97,.035)}
.short{max-width:730px;margin:7vh auto;padding:36px}
h1,h2,.tag{margin:0;line-height:1.13}
h1{font-size:clamp(36px,4.1vw,60px);letter-spacing:-.04em}
.short h1{font-size:38px}
h2{font-size:23px;letter-spacing:-.035em}
p{color:#485675}
.tag{font-weight:750;font-size:12px;letter-spacing:.11em;color:#5246d5;margin:10px 0 16px}
.lead{font-size:19px;max-width:510px}
.facts,.metrics{margin:24px 0 30px;gap:10px}
.facts span,.metrics span{padding:6px 12px;font-size:14px;background:#eaeaff;color:#3833a8;border-radius:8px;font-weight:600}
.metrics span{flex:1;min-width:115px;padding:14px}.metrics b{display:block;font-size:24px}
.comparison{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;margin:18px 0}
.comparison div{padding:15px 17px;border:1px solid #d9deea;border-radius:12px;font-size:14px}
.comparison b{display:block;font-size:26px;font-variant-numeric:tabular-nums;margin:4px 0}
.comparison small{display:block;font-size:14px;color:#566380}
#interpretation{padding:12px 16px;background:#f2f2fc;border-left:3px solid #776bc5;color:#343262}
@media(max-width:520px){.comparison{grid-template-columns:1fr}}
button,input,select{font:inherit;padding:10px 13px;border-radius:9px;border:1px solid #bdc6d9;background:white;min-width:0;color:inherit}
input,select{width:100%;font-size:15px}input::placeholder{color:#5e6d8b}
button{font-weight:600;cursor:pointer}button:hover{filter:brightness(.96)}
button.primary{color:white;background:#5245de;border-color:#5245de}
button:focus-visible,input:focus-visible,select:focus-visible{outline:3px solid #35a2e6;outline-offset:2px}
label{display:block;font-weight:600;font-size:14px;margin:15px 0 5px}
label.check{display:flex;align-items:flex-start;gap:8px;font-weight:500}
input[type=checkbox]{width:17px;min-width:17px;height:17px;accent-color:#5245de}
.warn{color:#ad261d;font-size:14px}
#clock{font-size:20px;min-width:78px;text-align:center;font-variant-numeric:tabular-nums}
.task{margin-top:0}.form{position:sticky;top:12px;padding:21px}
.row,.report{margin:12px 0;padding:16px 19px;font-size:14px}
.report{background:#1b2145;color:white}.report b{color:#66e9cb}
pre,.grid{white-space:pre-wrap;overflow-wrap:anywhere;font:13px/1.6 Consolas,monospace}
.grid{display:grid;gap:4px;grid-template-columns:repeat(auto-fill,minmax(110px,1fr));margin-top:9px}
.grid span{background:#f3f5fb;border-radius:4px;padding:2px 6px}
@media(max-width:840px){.study,.hero{display:block}.box{margin:24px auto;padding:18px}.form{position:static}header span{font-size:12px}.head{gap:8px}.hero{padding-top:24px}.actions{gap:8px}.grid{font-size:12px}.short h1{font-size:30px}}
</style></head>
<body><header><div><b>Weightshift</b><span>Offline · No upload</span></div></header>
<main id="root"></main><footer>Protocol 1 · Synthetic u16 rows · No signing or network connection</footer>
<noscript>JavaScript is required for local timing and review.</noscript>
<!-- ${read('LICENSE')} -->
<script>'use strict'
${js.replace(/<\/script/gi,'<\\/script')}
</script></body></html>`
writeFileSync(url('trial.html'),html)
console.log('Built trial.html · '+Math.ceil(Buffer.byteLength(html)/1024)+' KiB')
