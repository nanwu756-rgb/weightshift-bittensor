import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, rmdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { byteLimit, unpack } from '../src/check.mjs';

const cli = fileURLToPath(new URL('../cli.mjs', import.meta.url));
const publicInput = fileURLToPath(new URL('../fixtures/sn64.json', import.meta.url));

function invoke(expected, ...args) {
  const result = spawnSync(process.execPath, [cli, ...args], {
    windowsHide: true, encoding: 'utf8', timeout: 15000
  });
  if (result.error) throw result.error;
  assert.equal(result.signal, null);
  assert.equal(result.status, expected, args.join(' ') + '\n' + result.stderr);
  if (expected === 2) {
    assert.equal(result.stdout, '');
    assert.match(result.stderr, /Weightshift input error/);
    return result.stderr;
  }
  assert.equal(result.stderr, '');
  return result.stdout;
}

function files(t) {
  const folder = mkdtempSync(join(tmpdir(), 'weightshift cli '));
  const snapshot = join(folder, 'input.json');
  const patch = join(folder, 'candidate.json');
  const saved = join(folder, 'case.json');
  t.after(() => {
    for (const file of [snapshot, patch, saved]) rmSync(file, { force: true });
    rmdirSync(folder);
  });
  const header = { version: 1, block: 17, netuid: 52 };
  const a = [[10, 9], [20, 1]];
  const b = [[10, 1], [20, 9]];
  const s = {
    ...header, kappa: 0.5, miners: [{ uid: 10 }, { uid: 20 }],
    validators: [{ uid: 1, stake: 50, weights: a }, { uid: 2, stake: 50, weights: b }]
  };
  const p = { ...header, rows: [{ uid: 2, weights: a }, { uid: 1, weights: b }] };
  // A UTF-8 BOM is common in JSON files written by Windows PowerShell.
  writeFileSync(snapshot, '\uFEFF' + JSON.stringify(s));
  writeFileSync(patch, JSON.stringify(p));
  return { snapshot, patch, saved, s, p };
}

test('explicit control passes with deterministic JSON and an unchanged final state', () => {
  const args = ['check', publicInput, '--scenario', 'control', '--format', 'json'];
  const text = invoke(0, ...args);
  assert.equal(invoke(0, ...args), text);
  const report = JSON.parse(text);
  assert.equal(report.status, 'PASS');
  assert.equal(report.first, null);
  assert.equal(report.peak, 0);
  assert.equal(report.netuid, 64);
  assert.ok(report.points.every(point => !point.violations.length));
});

test('a real candidate patch exits 1 on a transient failure and prints it in Markdown', t => {
  const { snapshot, patch } = files(t);
  const args = ['check', snapshot, '--candidate', patch];
  const report = JSON.parse(invoke(1, ...args, '--format', 'json'));
  assert.equal(report.status, 'BLOCK');
  assert.deepEqual(report.points.map(p => p.moved), [0, 40, 0]);
  assert.equal(report.first, 1);
  assert.deepEqual(report.points[1].violations, ['moved', 'drop']);
  const md = invoke(1, ...args, '--format', 'md');
  assert.match(md, /^## Weightshift.*BLOCK/);
  assert.match(md, /Peak 40\.000% at step 1.*Final 0\.000%.*First failed step 1/);
  assert.match(md, /UID 10\s+-40\.000 pp/);
  assert.match(md, /UID 20\s+\+40\.000 pp/);
});

test('bundle and replay preserve evidence, allow explicit limits and protect existing files', t => {
  const { snapshot, patch, saved, s, p } = files(t);
  const original = invoke(1, 'check', snapshot, '--candidate', patch, '--order', 'uid',
    '--drop', '40', '--moved', '39.5', '--format', 'json', '--bundle', saved);
  const raw = readFileSync(saved, 'utf8');
  const data = unpack(JSON.parse(raw));
  assert.deepEqual(data.snapshot, s);
  assert.deepEqual(data.candidate, p);
  assert.deepEqual(data.limits, { moved: 39.5, drop: 40, lost: 0, order: 'uid' });
  assert.equal(invoke(1, 'check', saved, '--format', 'json'), original);
  const overridden = JSON.parse(invoke(0, 'check', saved, '--moved', '40', '--format', 'json'));
  assert.equal(overridden.status, 'PASS');
  assert.equal(overridden.limits.order, 'uid');
  assert.equal(overridden.limits.drop, 40);
  invoke(2, 'check', saved, '--scenario', 'control');
  invoke(2, 'check', saved, '--candidate', patch);
  invoke(2, 'check', snapshot, '--scenario', 'control', '--bundle', saved);
  assert.equal(readFileSync(saved, 'utf8'), raw);
});

test('missing, conflicting and invalid gate arguments cannot silently pass', t => {
  const { snapshot, patch } = files(t);
  for (const flags of [
    [], ['--candidate', patch, '--scenario', 'shift'], ['--candidate', patch, '--amount', '2'],
    ['--scenario', 'control', '--amount', '1'], ['--scenario', 'missing'],
    ['--scenario', 'prune', '--amount', '101'], ['--scenario', 'sharpen', '--amount', 'NaN'],
    ['--scenario', 'control', '--order', 'random'], ['--scenario', 'control', '--lost', '.5'],
    ['--scenario', 'control', '--moved', '6%'], ['--scenario', 'control', '--format', 'html']
  ]) invoke(2, 'check', snapshot, ...flags);
});

test('stale, unknown and duplicate candidate rows exit 2 before any gate result', t => {
  const { snapshot, patch, p } = files(t);
  const invalid = [
    { netuid: 51 }, { block: 18 }, { mechid: 1 }, { rows: [] },
    { rows: [p.rows[0], p.rows[0]] },
    { rows: [{ uid: 8, weights: [[10, 1]] }] },
    { rows: [{ uid: 1, weights: [[30, 1]] }] },
    { rows: [{ uid: 1, weights: [[10, 0]] }] }
  ];
  for (const change of invalid) {
    writeFileSync(patch, JSON.stringify({ ...p, ...change }));
    invoke(2, 'check', snapshot, '--candidate', patch);
  }
});

test('invalid JSON and oversized input fail closed before report generation', t => {
  const { snapshot, saved } = files(t);
  invoke(2, 'check', saved, '--scenario', 'control');
  writeFileSync(snapshot, '{"bad":');
  invoke(2, 'check', snapshot, '--scenario', 'control');
  writeFileSync(snapshot, Buffer.alloc(byteLimit + 1, 32));
  assert.match(invoke(2, 'check', snapshot, '--scenario', 'control'), /6 MiB/);
});

test('the empty scenario still blocks when every configurable gate is permissive', () => {
  const report = JSON.parse(invoke(1, 'check', publicInput, '--scenario', 'empty',
    '--moved', '100', '--drop', '100', '--lost', '4096', '--format', 'json'));
  const final = report.points.at(-1);
  assert.equal(report.status, 'BLOCK');
  assert.equal(final.moved, 100);
  assert.deepEqual(final.violations, ['empty','cleared']);
  assert.equal(final.cleared,13);
});

test('an order-independent gate blocks a passing witness and fails closed over budget', () => {
  const mixed=fileURLToPath(new URL('../fixtures/mixed.case.json',import.meta.url))
  const verdict=JSON.parse(invoke(1,'orders',mixed,'--format','json'))
  assert.equal(verdict.orders.passing,20)
  assert.equal(verdict.orders.total,120)
  assert.equal(verdict.status,'BLOCK')
  const witness=filesForOrder(mixed)
  assert.equal(witness.status,'PASS')
  const limit=JSON.parse(invoke(1,'orders',publicInput,'--scenario','control','--format','json'))
  assert.equal(limit.selectedOrderStatus,'PASS')
  assert.equal(limit.status,'INCONCLUSIVE')
  invoke(2,'orders',mixed,'--bundle','unused.json')
})

function filesForOrder(mixed) {
  return JSON.parse(invoke(0,'orders',mixed,'--moved','100','--drop','100','--lost','1','--format','json'))
}

test('orders evaluates the same saved witness even when its selected route passes', t=>{
  const mixed=fileURLToPath(new URL('../fixtures/mixed.case.json',import.meta.url))
  const {saved}=files(t)
  invoke(0,'plan',mixed,'--bundle',saved)
  const result=JSON.parse(invoke(1,'orders',saved,'--format','json'))
  assert.equal(result.selectedOrderStatus,'PASS')
  assert.equal(result.status,'BLOCK')
  assert.equal(result.orders.passing,20)
})
