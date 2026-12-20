import {createRequire} from 'node:module'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {trialCase,trialSchedule,summarizeTrial} from '../src/trial.mjs'
import {analyzeTrial} from '../tools/trial-results.mjs'
const {chromium}=createRequire(import.meta.url)('playwright')
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined})
try {
  const p=await browser.newPage({viewport:{width:1240,height:860}})
  const errors=[]
  p.on('pageerror',e=>errors.push(e.message))
  p.on('request',r=>{if(/^https?:/.test(r.url()))errors.push(r.url())})
  p.setDefaultTimeout(4000)
  const click=id=>p.locator('#'+id).click()
  const download=async id=>{
    const [d]=await Promise.all([p.waitForEvent('download',{timeout:12000}),click(id)])
    assert.equal(await d.failure(),null)
    return JSON.parse(readFileSync(await d.path()))
  }
  const fits=async()=>assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1))
  const url=new URL('../trial.html',import.meta.url).href
  await p.goto(url)
  await fits()
  if(process.env.TRIAL_SCREENSHOT)await p.screenshot({path:process.env.TRIAL_SCREENSHOT,fullPage:true})
  assert.deepEqual(await download('sample'),trialCase(8).packet)
  await click('begin')
  assert.match(await p.innerText('#err'),/notice/)
  await click('consent');await click('begin')
  await click('skip');await click('continue')
  const schedule=trialSchedule('A-000000')
  for(const [i,t] of schedule.entries()){
    await p.setViewportSize({width:[360,393,640,810,900,1024,1280,1440][i],height:885})
    await click('go')
    await fits()
    assert.equal(await p.locator('#report').count(),Number(t.assisted))
    const {packet,answer}=trialCase(t.id)
    assert.deepEqual(await download('packet'),packet)
    await click('submit')
    assert.match(await p.innerText('#err'),/Choose/)
    await p.selectOption('#code',answer.code)
    await p.selectOption('#stage',answer.stage)
    if(i===0){
      await click('submit')
      assert.match(await p.innerText('#err'),/integer UID/)
    }
    if(answer.code==='MATCH'){
      await p.fill('#uid','0');await click('submit')
      assert.match(await p.innerText('#err'),/integer UID/)
      await p.fill('#uid','')
    }
    if(answer.uid!==null)await p.fill('#uid',String(answer.uid))
    await click('used');await click('submit')
  }
  await fits()
  assert.match(await p.innerText('#interpretation'),/Practice is excluded/)
  assert.equal(await p.innerText('#primary'),'—')
  assert.equal(await p.innerText('#sensitivity'),'—')
  await click('inspect')
  const r=await download('download')
  assert.equal(r.practice,true)
  assert.deepEqual(r,JSON.parse(await p.innerText('#record')))
  assert.equal(summarizeTrial(r).validPairs,4)
  assert.equal(analyzeTrial([], [r]).eligible,0)
  await p.clock.install()
  await p.reload()
  await p.fill('#invite','C-654321');await click('consent');await click('begin')
  assert.match(await p.innerText('#err'),/setup time/)
  await p.fill('#setup','12');await click('begin');await click('skip')
  await click('continue');await click('go')
  await p.clock.fastForward(91000)
  await click('go');await click('pause');await click('skip');await click('stop')
  const s=await download('download')
  assert.equal(s.rows[0].reason,'timeout')
  assert.equal(s.rows[1].interrupted,true)
  assert.equal(s.rows[1].reason,'skip')
  assert.equal(summarizeTrial(s).complete,false)
  assert.match(await p.innerText('#interpretation'),/incomplete/)
  // Synthetic UI regression only. Do not export this session or add it to a roster.
  await p.reload()
  await p.fill('#invite','A-123456');await p.fill('#setup','12')
  await click('consent');await click('begin');await click('skip');await click('continue')
  for(const {id,assisted} of trialSchedule('A-123456')){
    await click('go')
    if(id===6){await p.clock.fastForward(91000);continue}
    const {answer}=trialCase(id)
    await p.selectOption('#code',answer.code)
    await p.selectOption('#stage',answer.stage)
    if(answer.uid!==null)await p.fill('#uid',String(answer.uid))
    await click('used')
    await p.clock.fastForward(id===1?50000:assisted?12000:20000)
    await click('submit')
  }
  assert.match(await p.innerText('#primary'),/^\+/)
  assert.match(await p.innerText('#sensitivity'),/^-/)
  assert.match(await p.innerText('#interpretation'),/Withhold/)
  await p.setViewportSize({width:360,height:800})
  await fits()
  assert.deepEqual(errors,[])
  console.log('Private pilot UI passed. Practice excluded, 8 cases, 8 widths, return validation, clock, interruption, withdrawal, no HTTP requests.')
} finally {await browser.close()}
