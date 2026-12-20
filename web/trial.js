const $=id=>document.getElementById(id)
const html=markup=>{$('root').innerHTML=markup; window.scrollTo(0,0)}
const button=(id,label,cls='primary')=>`<button type="button" class="${cls}" id="${id}">${label}</button>`
const on=(id,fn)=>$(id).onclick=fn
const save=(name,data)=>{
  const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}))
  const a=document.createElement('a')
  a.href=url;a.download=name;a.click()
  setTimeout(()=>URL.revokeObjectURL(url),5000)
}
let session,sequence,ticking=false,hidden=false,handle
const packetExample=trialCase(8).packet
function intro(){
  html(`<div class="hero"><div>
  <p class="tag">VALIDATOR ENGINEERING &nbsp; / &nbsp; PRIVATE PILOT</p>
  <h1>How long does a weight check take?</h1>
  <p class="lead">Try your usual check on eight synthetic submissions. Half include a Weightshift report. Find the first affected output and the lowest affected UID.</p>
  <div class="facts"><span>8 reviews</span><span>90 s each</span><span>Works offline</span></div>
  <h2>Before you start</h2>
  <p>Load the sample into your existing test or diagnostic script. Use the same check in both conditions. Each packet supplies an approved reference, a gateway row and an SDK row, unless a required output is missing.</p>
  <p>Use the warm-up for setup. Measure setup time separately. Use Practice if you do not have your own check.</p>
  ${button('sample','Download sample JSON','quiet')}
  </div><section class="box">
  <h2>Review session</h2>
  <p>The practice mode is open to everyone. An assigned code is only for an invited maintainer with a prepared check.</p>
  <label for="invite">Assigned code (optional)</label>
  <input id="invite" placeholder="Leave blank for practice" maxlength="8" autocomplete="off">
  <label for="setup">Setup time in seconds</label>
  <input id="setup" type="number" min="0" max="86400" step="1" placeholder="Required for invited sessions">
  <p class="note">The page saves nothing automatically. The optional local export includes your study code, responses, elapsed time, tab visibility and self-reported use of your check. No wallet, names, files or scores are collected. Close the page to leave.</p>
  <label class="check"><input id="consent" type="checkbox"> I choose to take part. I can stop at any time.</label>
  <p class="warn" role="alert" id="err"></p>${button('begin','Open untimed warm-up →')}
  </section></div>`)
  on('sample',()=>save('sample.json',packetExample))
  on('begin',()=>{
    const assigned=$('invite').value.trim().toUpperCase(), code=assigned||'A-000000'
    const setup=$('setup').value
    try{
      sequence=trialSchedule(code)
      if(assigned&&setup===''||!$('setup').validity.valid)throw Error('Enter setup time from 0 to 86400 seconds.')
      if(!$('consent').checked)throw Error('Review the local data notice before starting.')
      session={code,practice:!assigned,version:trialVersion,setupSeconds:Number(setup),rows:[]}
      showCase(true)
    }catch(e){$('err').textContent=e.message}
  })
}
function badge(warm=false){
  return warm?'Untimed warm-up':(session.practice?'Practice':'Private pilot')+' · '+(session.rows.length+1)+' / 8'
}
function ready(){
  if(session.rows.length===8)return finish()
  const aid=sequence[session.rows.length].assisted
  html(`<div class="short box"><p class="tag">${badge()}</p>
    <h1>${aid?'Your check + report':'Your usual check'}</h1>
    <p>Use your prepared check${aid?' alongside the Weightshift report':''}. Switching windows keeps the timer running. No feedback is shown until the end.</p>
    <p>Submit one answer within 90 seconds. If you get interrupted, flag the review. You can stop between reviews.</p>
    <div class="actions">${button('go','Start timed review →')} ${button('stop','Finish early','quiet')}</div></div>`)
  on('go',()=>showCase(false));on('stop',finish)
}
function showCase(warm){
  const {id,assisted}=warm?{id:8,assisted:true}:sequence[session.rows.length]
  const {packet,answer}=trialCase(id)
  const panel=(name,row)=>`<div class="row"><b>${name}</b><div class="grid">${row?row.uids.map((u,i)=>`<span>${u} → ${row.weights[i]}</span>`).join(''):'Output unavailable'}</div></div>`
  const result=assisted?markdown(verify(packet)):''
  html(`<div class="head"><div><p class="tag">${badge(warm)}</p><h2>${assisted?'Your check + report':'Your usual check'}</h2></div>
    <div class="actions">${button('packet','Get case JSON','quiet')} <strong id="clock">${warm?'No timer':'90 s'}</strong></div></div>
  <div class="study"><div>
  <p class="task">Each UID must keep its approved integer. Pair order is free. Both outputs are required. UID <b>${packet.policy.protect[0]}</b> must stay positive.</p>
  ${assisted?'<div class="report"><b>Weightshift report</b><pre id="report"></pre></div>':''}
  ${panel('Approved · UID → u16',packet.expected)}
  ${panel('Gateway',packet.observed.gateway)}
  ${panel('SDK',packet.observed.sdk)}
  </div><section class="box form">
  <h2>Record a diagnosis</h2>
  <label for="code">What happened?</label>
  <select id="code"><option value="">Choose a result</option><option value="MATCH">All pairs match</option><option value="MISMATCH">Wrong recipient or value</option><option value="FLOOR">Protected positive vote missing</option><option value="MISSING_STAGE">Required output missing</option></select>
  <label for="stage">First affected output</label>
  <select id="stage"><option value="">Choose an output</option><option value="none">None</option><option value="gateway">Gateway</option><option value="sdk">SDK</option></select>
  <label for="uid">Lowest affected UID</label><input id="uid" type="number" min="0" max="65535" step="1" placeholder="Blank for match or missing output">
  <label class="check"><input id="used" type="checkbox"> I used my existing check on this case.</label>
  <label class="check"><input id="pause" type="checkbox"> I was interrupted.</label>
  <p id="err" role="alert" class="warn"></p>
  <div class="actions">${button('submit',warm?'Check warm-up':'Lock answer')} ${button('skip',warm?'Show example':'Skip','quiet')}</div>
  <p class="note">${warm?'The example is outside the scored set. Try downloading the packet and running your usual test.':'The clock includes downloading the case, running your check and entering the answer.'}</p>
  </section></div>`)
  if(assisted)$('report').textContent=result
  on('packet',()=>save(warm?'sample.json':'case-'+(session.rows.length+1)+'.json',packet))
  let mono=performance.now(),wall=Date.now(),done=false
  hidden=document.hidden
  const elapsed=()=>trialClock(performance.now()-mono,Date.now()-wall)
  function lock(reason){
    if(done)return
    const timing=elapsed()
    if(!warm&&timing.timeout)reason='timeout'
    const code=$('code').value,stage=$('stage').value,uid=$('uid').value
    const response=reason==='answer'?{stage,code,uid:uid===''?null:Number(uid)}:null
    if(response&&(!$('uid').validity.valid||!validTrialAnswer(response))){
      $('err').textContent='Choose both fields. Enter an integer UID only for a wrong pair or a missing protected vote.'
      return
    }
    done=true;ticking=false;clearInterval(handle)
    if(warm){
      const correct=response&&Object.keys(answer).every(k=>response[k]===answer[k])
      html(`<section class="short box"><p class="tag">WARM-UP</p><h1>${correct?'Correct.':'Review the example.'}</h1>
        <p>Two gateway weights changed owners. Select “Wrong recipient or value”, choose “Gateway” and enter the lower affected UID, ${answer.uid}. For a clean row choose “None” and leave the UID blank. For missing output name the absent stage and leave the UID blank.</p>
        <p>Record setup time separately, including any adapter work. The next eight reviews are timed.</p>
        <label for="total">Total setup seconds</label><input type="number" id="total" min="0" max="86400" step="1" value="${session.setupSeconds}" required>
        <p class="actions">${button('continue','Continue →')} ${button('again','Retry example','quiet')}</p></section>`)
      on('continue',()=>{if($('total').reportValidity()){session.setupSeconds=Number($('total').value);ready()}})
      on('again',()=>showCase(true));return
    }
    session.rows.push({id,assisted,response,reason,elapsed:timing.elapsed,clock:timing.clock,hidden,
      checked:$('used').checked,interrupted:$('pause').checked})
    ready()
  }
  on('submit',()=>lock('answer'));on('skip',()=>lock('skip'))
  if(!warm){
    ticking=true
    handle=setInterval(()=>{
      const t=elapsed()
      $('clock').textContent=Math.ceil((capMs-t.elapsed)/1000)+' s'
      if(t.timeout)lock('timeout')
    },100)
  }
}
document.addEventListener('visibilitychange',()=>{if(ticking&&document.hidden)hidden=true})
function finish(){
  const summary=summarizeTrial(session)
  const score=a=>a.correct+' / '+a.n
  const delta=ms=>ms===null?'—':(ms>0?'+':'')+(ms/1000)+' s'
  const {medianSavedMs,medianCappedDeltaMs}=summary
  const note=session.practice?'Practice is excluded from both analyses.':
    !summary.complete?'This session is incomplete. Both medians require all eight reviews.':
    trialComparison(medianSavedMs,medianCappedDeltaMs).interpretation
  html(`<section class="short box"><p class="tag">${session.practice?'PRACTICE · EXCLUDED':'PRIVATE RESULT'} · ${session.rows.length}/8</p><h1>Session closed</h1>
    <div class="metrics"><span>Correct · usual check<b>${score(summary.baseline)}</b></span><span>Correct · with report<b>${score(summary.assisted)}</b></span></div>
    <h2>Paired time differences</h2>
    <p>Usual check minus report-assisted time. Positive values mean the assisted review took less time.</p>
    <div class="comparison">
      <div>Primary median<b id="primary">${delta(medianSavedMs)}</b><small>${summary.validPairs} / 4 usable pairs</small></div>
      <div>Capped median<b id="sensitivity">${delta(medianCappedDeltaMs)}</b><small>${summary.stablePairs} / 4 stable pairs</small></div>
    </div>
    <p id="interpretation">${note}</p>
    <p class="note">Stable pairs have no interruption or clock anomaly. The primary median needs at least three stable pairs with correct answers and the usual check used on both sides. The capped median needs all four stable pairs. It assigns 90 seconds to each incorrect, skipped, unchecked or timed-out review.</p>
    <p class="note">This result is local. The study lead must separately confirm role, usual check and permission before analysis. Close the page to discard it.</p>
    <div class="actions">${button('download','Save local record')} ${button('inspect','View record','quiet')}</div>
    <pre id="record" hidden></pre></section>`)
  on('download',()=>save((session.practice?'practice-':'return-')+session.code+'.json',session))
  on('inspect',()=>{const pre=$('record');pre.textContent=JSON.stringify(session,null,2);pre.hidden=!pre.hidden})
}
intro()
