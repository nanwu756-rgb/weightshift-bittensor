#!/usr/bin/env node
// Offline reproduction of docs/validation.md. No endpoint or wallet access.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cpus } from 'node:os';
import { performance } from 'node:perf_hooks';
import { parseArgs } from 'node:util';
import { calibration, defaults, replay, scenario, validateSnapshot } from '../src/check.mjs';
import { epoch } from '../src/yuma.mjs';

const { values } = parseArgs({ options: { json: { type: 'boolean' } } });
const warmups = 5;
const samples = 11;
const sum = arr => arr.reduce((a, b) => a + b, 0);
const material = x => x >= 0.001 - 1e-14;
const vanished = x => x <= 1e-14;
const pct = x => (100 * x).toFixed(4);

function load(netuid) {
  const path = new URL('../fixtures/sn' + netuid + '.json', import.meta.url);
  const s = validateSnapshot(JSON.parse(readFileSync(path, 'utf8')));
  assert.equal(s.netuid, netuid);
  return s;
}

function observedFit(s) {
  const model = epoch(s);
  assert.ok(model.retained > 0, 'Expected a non-empty modeled distribution');
  assert.ok(s.miners.every(m => Number.isFinite(m.incentive)), 'Missing observed incentive');
  const mass = sum(s.miners.map(m => m.incentive));
  assert.ok(mass > 0, 'Expected positive observed incentive mass');
  const observed = new Map(s.miners.map(m => [m.uid, m.incentive / mass]));
  const deviations = model.miners.map(({ uid, incentive }) => {
    const share = observed.get(uid);
    return { uid, observed: share, model: incentive, difference: Math.abs(share - incentive) };
  });
  const tv = sum(deviations.map(d => d.difference)) / 2;
  const overlap = sum(deviations.map(d => Math.min(d.observed, d.model)));
  assert.ok(Math.abs(tv + overlap - 1) < 1e-12);
  return {
    netuid: s.netuid, block: s.block, capturedAt: s.capturedAt,
    blocksSinceEpoch: s.metadata.blocksSinceEpoch, observedMass: mass, tv,
    largestGap: deviations.reduce((a, b) => b.difference > a.difference ? b : a),
    observedMaterial: deviations.filter(d => material(d.observed)).length,
    modelMaterial: deviations.filter(d => material(d.model)).length,
    observedToZero: deviations.filter(d => material(d.observed) && vanished(d.model)).map(d => d.uid),
    modelToZero: deviations.filter(d => material(d.model) && vanished(d.observed)).map(d => d.uid)
  };
}

function simulate(s, kind) {
  const amount = { sharpen: 2, prune: 10 }[kind];
  const run = replay(s, scenario(s, kind, amount));
  const final = run.points.at(-1);
  const first = run.first === null ? null : run.step(run.first);
  if (kind === 'control') {
    assert.equal(run.status, 'PASS');
    assert.ok(run.points.every(p => p.moved === 0 && p.lost === 0 && p.drop === 0));
  }
  if (kind === 'empty') {
    assert.equal(run.status, 'BLOCK');
    assert.ok(Math.abs(final.moved - 100) < 1e-9 && final.violations.includes('empty'));
  }
  const lower = run.status === 'BLOCK' && amount ? calibration(s, kind, amount) : null;
  if (lower) {
    const trial = replay(s, scenario(s, kind, lower.value));
    assert.equal(trial.status, 'PASS');
    assert.ok(Math.abs(trial.peak - lower.peak) < 1e-9);
  }
  return {
    netuid: s.netuid, kind, amount, status: run.status, first: run.first,
    firstFailures: first?.point.violations ?? [], firstBlockedPoint: first?.point ?? null,
    firstLostUids: first?.changes.filter(c => c.disappears).map(c => c.uid) ?? [],
    peakMovedPct: run.peak, finalMovedPct: final.moved, finalDropPp: final.drop,
    finalLost: final.lost, finalLostUids: run.step(run.order.length).changes
      .filter(c => c.disappears).map(c => c.uid),
    lowerPassingGridPoint: lower
  };
}

function synthetic() {
  const miners = Array.from({ length: 512 }, (_, uid) => ({ uid }));
  const validators = Array.from({ length: 64 }, (_, uid) => ({
    uid, stake: uid + 1,
    weights: miners.slice(64).map(m => [m.uid, 1 + ((m.uid * 97 + uid * 41) % 251)])
  }));
  return validateSnapshot({ version: 1, netuid: 1, name: 'Synthetic', block: 1,
    kappa: 0.5, miners, validators });
}

function medianMs(batch, task) {
  const elapsed = [];
  let checksum = 0;
  for (let i = -warmups; i < samples; i++) {
    const start = performance.now();
    for (let j = 0; j < batch; j++) checksum += task();
    const duration = performance.now() - start;
    if (i >= 0) elapsed.push(duration / batch);
  }
  assert.ok(Number.isFinite(checksum));
  return elapsed.sort((a, b) => a - b)[Math.floor(samples / 2)];
}

function measure(s, syntheticCase = false) {
  const candidate = scenario(s, 'sharpen', 2);
  const epochBatch = syntheticCase ? 1 : 50;
  const replayBatch = syntheticCase ? 1 : 5;
  return {
    dataset: syntheticCase ? 'Synthetic' : 'SN' + s.netuid,
    validators: s.validators.length, targets: s.miners.length,
    weights: sum(s.validators.map(v => v.weights.length)), steps: candidate.rows.length + 1,
    epochBatch, replayBatch, epochMs: medianMs(epochBatch, () => epoch(s).retained),
    fullReplayMs: medianMs(replayBatch, () => replay(s, candidate).peak)
  };
}

const snapshots = [8, 51, 64].map(load);
const report = {
  environment: { node: process.version, os: process.platform, arch: process.arch,
    cpu: cpus()[0]?.model.trim() ?? 'unknown', warmups, samples },
  policy: defaults, fit: snapshots.map(observedFit),
  scenarios: snapshots.flatMap(s =>
    ['control', 'sharpen', 'prune', 'shift', 'empty'].map(kind => simulate(s, kind))),
  timing: [...snapshots.map(s => measure(s)), measure(synthetic(), true)]
};

if (values.json) {
  console.log(JSON.stringify(report, null, 2));
} else {
  console.log('Historical fit against the normalized incentive field in each saved snapshot');
  console.table(report.fit.map(f => ({
    SN: f.netuid, block: f.block, lagBlocks: f.blocksSinceEpoch, 'TV %': pct(f.tv),
    'max gap pp': pct(f.largestGap.difference), uid: f.largestGap.uid,
    'observed >=0.1%': f.observedMaterial, 'modeled >=0.1%': f.modelMaterial,
    'observed to zero': f.observedToZero.length
  })));
  console.log('Simulated rollout against the modeled baseline', defaults);
  console.table(report.scenarios.map(r => ({
    SN: r.netuid, scenario: r.kind, result: r.status, first: r.first ?? '-',
    'peak %': r.peakMovedPct.toFixed(4), 'final %': r.finalMovedPct.toFixed(4),
    'final drop pp': r.finalDropPp.toFixed(4), 'final lost': r.finalLost,
    'passing grid': r.lowerPassingGridPoint?.value ?? '-'
  })));
  console.log('Median wall-clock milliseconds per operation', report.environment);
  console.table(report.timing.map(t => ({
    ...t, epochMs: t.epochMs.toFixed(4), fullReplayMs: t.fullReplayMs.toFixed(4)
  })));
}
