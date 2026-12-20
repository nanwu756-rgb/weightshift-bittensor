import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, rmdirSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const action = fileURLToPath(new URL('../', import.meta.url))
const manifest = readFileSync(join(action, 'action.yml'), 'utf8').replaceAll('\r\n', '\n')
const demo = JSON.parse(readFileSync(join(action, 'fixtures/mixed.case.json')))

// Exercise the actual composite script, including the manifest's defaults.
// GitHub's own expression evaluation is covered by the workflow smoke jobs.
const [, body] = manifest.split('      run: |\n')
const script = body.replace(/^        /gm, '')
const defaults = Object.fromEntries(
  [...manifest.matchAll(/^  (\w+):\n    description: .*\n(?:    required: false\n)?    default: '?([^'\n]*)'?$/gm)]
    .map(([, key, value]) => [key, value])
)

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'weightshift action '))
  const workspace = join(dir, 'checkout')
  const scriptPath = join(dir, 'runner step')
  const summary = join(dir, 'summary')
  const output = join(dir, 'output')
  const files = [scriptPath, summary, output]
  mkdirSync(workspace)
  writeFileSync(scriptPath, script)
  t.after(() => {
    for (const path of files) rmSync(path, { force: true })
    rmdirSync(workspace)
    rmdirSync(dir)
  })
  function save(name, value) {
    const path = join(workspace, name)
    writeFileSync(path, typeof value === 'string' ? value : JSON.stringify(value))
    files.push(path)
    return name
  }
  function run(expected, inputs, actionPath = action, verdict = ['PASS', 'BLOCK', 'ERROR'][expected]) {
    writeFileSync(output, '')
    writeFileSync(summary, '')
    const env = {
      ...process.env,
      GITHUB_WORKSPACE: workspace, GITHUB_ACTION_PATH: actionPath,
      GITHUB_STEP_SUMMARY: summary, GITHUB_OUTPUT: output
    }
    for (const [key, value] of Object.entries({ ...defaults, ...inputs })) {
      env['WS_' + key.toUpperCase()] = value
    }
    const result = spawnSync(process.execPath, [scriptPath], {
      cwd: dir, env, windowsHide: true, timeout: 15000, encoding: 'utf8'
    })
    if (result.error) throw result.error
    assert.equal(result.status, expected, result.stdout + result.stderr)
    assert.equal(result.stderr, '')
    assert.equal(readFileSync(output, 'utf8'), 'status=' + verdict + '\nexit-code=' + expected + '\n')
    const md = readFileSync(summary, 'utf8')
    assert.ok(md.startsWith('## Weightshift · ' + verdict))
    assert.equal(result.stdout.trim(), md.trim())
    return md
  }
  return { run, save, workspace, dir }
}

test('composite action maps every policy through the environment and overrides bundled limits', t => {
  assert.match(manifest, /shell: 'node "\{0\}"'/)
  assert.deepEqual(defaults, { candidate: '', policy: 'fixed', moved: '5', drop: '2', lost: '0', order: 'largest' })
  for (const key of ['snapshot', ...Object.keys(defaults)]) {
    assert.ok(manifest.includes('WS_' + key.toUpperCase() + ': ${{ inputs.' + key + ' }}'))
  }
  assert.ok(!script.includes('${{'))
  const f = fixture(t)
  const snapshot = f.save('mixed challenge.json', {
    ...demo, limits: { moved: 100, drop: 100, lost: 99, order: [252, 59, 46, 1, 61] }
  })
  const blocked = f.run(1, { snapshot })
  assert.match(blocked, /Order largest .*Moved ≤ 5%.*Loss ≤ 2 pp.*Lost ≤ 0/)
  assert.match(blocked, /First failed step 2/)
  const passed = f.run(0, { snapshot, moved: '6', drop: '2', lost: '0', order: 'uid' })
  assert.match(passed, /Order uid .*Moved ≤ 6%/)
})

test('all orders can block a passing selected sequence under identical trusted limits', t => {
  const f = fixture(t)
  const snapshot = f.save('case.json', {
    ...demo, policy: 'fixed', limits: { moved: 100, drop: 100, lost: 99, order: 'uid' }
  })
  const settings = { snapshot, moved: '6', order: 'uid' }
  f.run(0, { ...settings, policy: 'fixed' })
  const md = f.run(1, { ...settings, policy: 'all' })
  assert.match(md, /^## Weightshift · BLOCK · All orders/)
  assert.match(md, /60 \/ 120 orders pass/)
  assert.match(md, /### Selected order · PASS · SN64/)
  assert.match(f.run(0, { snapshot, policy: 'all', moved: '7', drop: '3' }), /120 \/ 120 orders pass/)
  for (const policy of ['', 'ALL', 'plan', 'fixed\nstatus=PASS']) {
    f.run(2, { ...settings, policy })
  }
})

test('an inconclusive search fails closed even when the selected order is a control', t => {
  const f = fixture(t)
  const snapshot = f.save('baseline.json', demo.snapshot)
  const candidate = f.save('unchanged.json', {
    ...demo.candidate, rows: demo.snapshot.validators.map(({ uid, weights }) => ({ uid, weights }))
  })
  f.run(0, { snapshot, candidate })
  const md = f.run(1, { snapshot, candidate, policy: 'all' }, action, 'INCONCLUSIVE')
  assert.match(md, /Exact search exceeds the work limit/)
  assert.match(md, /### Selected order · PASS/)
  f.run(2, { snapshot, candidate: '../outside.json', policy: 'all' })
})

test('literal workspace paths, paired inputs and CLI errors remain distinguishable', t => {
  const f = fixture(t)
  const snapshot = f.save('--help', demo.snapshot)
  const candidate = f.save('input $(sample) & 中文.json', demo.candidate)
  const malformed = f.save('bad.json', '{"sensitive-test": ')
  const wrongBlock = f.save('old.json', { ...demo.candidate, block: 1 })
  f.run(1, { snapshot, candidate })
  f.run(0, { snapshot, candidate, moved: '7', drop: '3' })
  f.run(2, { snapshot, candidate: wrongBlock })
  f.run(2, { snapshot })
  for (const args of [{ snapshot: malformed }, { snapshot, candidate, order: '--help' },
    { snapshot, candidate, lost: '0.1' }, { snapshot, candidate, moved: '5\nstatus=PASS' }]) {
    const summary = f.run(2, args)
    assert.doesNotMatch(summary, /sensitive-test|status=PASS/)
  }
})

test('paths outside the checkout, missing files and a broken CLI fail as errors', t => {
  const f = fixture(t)
  const snapshot = f.save('valid.json', demo)
  const outside = f.save('../external.json', demo)
  for (const path of ['', '.', 'missing.json', outside, join(f.workspace, snapshot), 'C:\\data\\input.json']) {
    f.run(2, { snapshot: path })
  }
  f.run(2, { snapshot, candidate: '../external.json' })
  f.run(2, { snapshot }, f.workspace)
  const junction = join(f.workspace, 'other')
  symlinkSync(f.dir, junction, process.platform === 'win32' ? 'junction' : 'dir')
  try {
    f.run(2, { snapshot: 'other/external.json' })
  } finally {
    unlinkSync(junction)
  }
})
