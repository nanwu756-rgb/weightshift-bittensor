import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  bundle, calibration, defaults, evidence, explain, policy, prepare, replay,
  scenario, unpack, validateCandidate, validateSnapshot
} from '../src/check.mjs';

const header = { version: 1, netuid: 19, block: 500 };
const permissive = { moved: 100, drop: 100, lost: 4096 };
const close = (actual, expected) =>
  assert.ok(Math.abs(actual - expected) < 1e-10, actual + ' vs ' + expected);
const weights = (a, b) => [[10, a], [20, b]];
const one = (a, b) => ({
  ...header, kappa: 0.5, miners: [{ uid: 10 }, { uid: 20 }],
  validators: [{ uid: 5, stake: 1, weights: weights(a, b) }]
});
const swap = () => ({
  ...one(9, 1),
  validators: [
    { uid: 7, stake: 50, weights: weights(1, 9) },
    { uid: 5, stake: 50, weights: weights(9, 1) }
  ]
});
const patch = (...rows) => ({ ...header, rows });
const swapped = () => patch({ uid: 7, weights: weights(9, 1) }, { uid: 5, weights: weights(1, 9) });

test('two 50% voters swapping 90/10 and 10/90 block at 40% movement despite identical endpoints', () => {
  const s = swap();
  const run = replay(s, swapped());
  const report = evidence(run, s);
  assert.deepEqual(run.order, [5, 7]); // Equal stake breaks ties by UID.
  assert.deepEqual(report.points.map(p => p.stake), [0, 50, 100]);
  assert.deepEqual(report.points.map(p => p.moved), [0, 40, 0]);
  assert.deepEqual(report.points.map(p => p.violations), [[], ['moved', 'drop'], []]);
  assert.equal(report.first, 1);
  assert.equal(report.worst, 1);
  assert.equal(report.peak, 40);
  assert.equal(report.status, 'BLOCK');
  assert.deepEqual(report.atFirst.map(m => [m.uid, m.before, m.after]), [[10, 0.5, 0.1], [20, 0.5, 0.9]]);
  assert.deepEqual(report.atFirst, report.atPeak);
  assert.ok(report.atFinal.every(m => m.before === m.after && m.delta === 0));
  assert.equal(run.points[1].worstUid, 10);
});

test('gate limits are inclusive and each can fail independently', () => {
  const check = (moved, drop) => replay(swap(), swapped(), { moved, drop });
  assert.equal(check(40, 40).status, 'PASS');
  assert.deepEqual(check(39.99, 40).points[1].violations, ['moved']);
  assert.deepEqual(check(40, 39.99).points[1].violations, ['drop']);

  const lose = n => replay(one(10000 - n, n), patch({ uid: 5, weights: [[10, 1]] }));
  assert.equal(lose(9).status, 'PASS');
  assert.equal(lose(10).points[1].lost, 1);
  assert.deepEqual(lose(10).points[1].violations, ['lost']);
  assert.equal(lose(10).step(1).changes.find(m => m.uid === 20).disappears, true);
});

test('an empty rank vector always blocks and the unallocated mass counts in full', () => {
  const s = one(3, 1);
  const clear = scenario(s, 'empty');
  const run = replay(s, clear, permissive);
  assert.equal(run.status, 'BLOCK');
  assert.deepEqual(run.points[1].violations, ['empty', 'cleared']);
  assert.deepEqual(run.points[1].clearedUids, [5]);
  assert.equal(run.points[1].moved, 100);
  assert.equal(run.points[1].lost, 2);
  const restore = scenario(s, 'control');
  s.validators[0].weights = [];
  const invalid = replay(s, restore, permissive);
  assert.equal(invalid.first, 0);
  assert.equal(invalid.points[1].moved, 100);
  assert.deepEqual(invalid.points[1].violations, ['baseline']);
  const noRank = replay(s, clear, permissive);
  assert.deepEqual(noRank.points[0].violations, ['baseline', 'empty']);
  assert.equal(noRank.peak, 0);
  assert.equal(noRank.status, 'BLOCK');
});

test('one cleared voter blocks even when aggregate normalized incentive barely moves', () => {
  const s = JSON.parse(readFileSync(new URL('../fixtures/sn8.json', import.meta.url)));
  const voter = s.validators.reduce((a, b) => b.stake > a.stake ? b : a);
  const p = { version: 1, netuid: s.netuid, block: s.block, rows: [{ uid: voter.uid, weights: [] }] };
  const run = replay(s, p, permissive);
  assert.equal(run.status, 'BLOCK');
  assert.equal(run.points[1].cleared, 1);
  assert.deepEqual(run.points[1].clearedUids, [voter.uid]);
  assert.deepEqual(run.points[1].violations, ['cleared']);
  assert.ok(run.points[1].moved < 0.001);
  assert.ok(run.points[0].retained - run.points[1].retained > 0.47);
});

test('clearing compares post-mask rows and respects owners and pre-existing empty rows', () => {
  const s = swap();
  s.miners.push({ uid: 5 });
  const self = patch({ uid: 5, weights: [[5, 1]] });
  assert.deepEqual(replay(s, self, permissive).points[1].violations, ['cleared']);
  s.validators.find(v => v.uid === 5).owner = true;
  assert.equal(replay(s, self, permissive).status, 'PASS');
  s.validators.push({ uid: 8, stake: 1, weights: [] });
  const unchanged = replay(s, scenario(s, 'control'));
  assert.equal(unchanged.status, 'PASS');
  assert.ok(unchanged.points.every(p => p.cleared === 0));
  const clear = replay(s, scenario(s, 'empty'), permissive);
  assert.deepEqual(clear.points.map(p => p.cleared), [0, 1, 2, 2]);
  assert.deepEqual(clear.points.at(-1).clearedUids.slice().sort(), [5, 7]);
});

test('a partial patch counts only updated stake and retains unpatched rows at every step', () => {
  const s = swap();
  s.validators[0].stake = 30;
  s.validators[1].stake = 60;
  s.validators.push({ uid: 6, stake: 10, weights: weights(2, 3) });
  const p = patch({ uid: 6, weights: weights(3, 2) }, { uid: 7, weights: weights(1, 1) });
  const run = prepare(s, p);
  assert.deepEqual(run.order, [7, 6]);
  assert.deepEqual(prepare(s, p, { order: 'smallest' }).order, [6, 7]);
  assert.deepEqual(prepare(s, p, { order: 'uid' }).order, [6, 7]);
  close(run.step(2).point.stake, 40);
  const original = run.base.validators.find(v => v.uid === 5);
  assert.deepEqual(run.step(2).after.validators.find(v => v.uid === 5).weights, original.weights);
  assert.deepEqual(run.step(1).after.validators.find(v => v.uid === 6).weights,
    run.base.validators.find(v => v.uid === 6).weights);
  for (const index of [-1, 0.5, 3, NaN]) assert.throws(() => run.step(index), /outside rollout/);
});

test('explain conserves raw rank delta including a changed cap on an unchanged voter', () => {
  const s = one(8, 2);
  s.validators[0].stake = 60;
  s.validators.push({ uid: 6, stake: 40, weights: weights(6, 4) });
  const step = prepare(s, patch({ uid: 5, weights: weights(2, 8) })).step(1);
  for (const [i, miner] of step.after.miners.entries()) {
    const terms = explain(step, miner.uid);
    assert.equal(terms.length, 2);
    close(terms.reduce((total, row) => total + row.rawDelta, 0),
      miner.rank - step.base.miners[i].rank);
  }
  const indirect = explain(step, 10).find(row => row.uid === 6);
  assert.equal(indirect.before, indirect.after);
  close(indirect.keptBefore, 0.6);
  close(indirect.keptAfter, 0.2);
  close(indirect.rawDelta, -0.16);
  assert.throws(() => explain(step, 99), /Unknown target/);
});

test('prune 100 preserves tied floating peaks and inclusive cutoff values', () => {
  const s = one(0.007, 0.007);
  const peaks = scenario(s, 'prune', 100);
  assert.deepEqual(peaks.rows[0].weights, weights(0.007, 0.007));
  assert.equal(replay(s, peaks).status, 'PASS');
  assert.deepEqual(scenario(one(4, 1), 'prune', 25).rows[0].weights, weights(4, 1));
  assert.deepEqual(scenario(one(4, 1), 'prune', 26).rows[0].weights, [[10, 4]]);
  assert.deepEqual(scenario(one(4, 1), 'sharpen', 2).rows[0].weights, weights(65535, 4096));
  assert.throws(() => scenario(s, 'prune', 101));
  assert.throws(() => scenario(s, 'sharpen', 0));
  assert.throws(() => scenario(s, 'missing'));
});

test('calibration finds the highest passing lower grid point and verifies the entire rollout', () => {
  const s = one(4, 1);
  assert.deepEqual(calibration(s, 'prune', 40, defaults), { value: 25, peak: 0 });
  assert.equal(calibration(s, 'prune', 0, defaults), null);
  assert.equal(calibration(s, 'sharpen', 1, defaults), null);
  assert.equal(calibration(s, 'shift', 2, defaults), null);
  const mixed = swap();
  // At every exponent the final distribution remains 50/50. The intermediate
  // state still constrains which exponent can be recommended.
  const limits = { moved: 3, drop: 3 };
  const result = calibration(mixed, 'sharpen', 3, limits);
  assert.ok(result.value > 1 && result.value < 2.9);
  const allowed = replay(mixed, scenario(mixed, 'sharpen', result.value), limits);
  assert.equal(allowed.status, 'PASS');
  close(result.peak, allowed.peak);
  for (let i = Math.round(result.value * 10) + 1; i < 30; i++) {
    const blocked = replay(mixed, scenario(mixed, 'sharpen', i / 10), limits);
    assert.equal(blocked.status, 'BLOCK');
    close(blocked.points.at(-1).moved, 0);
  }
});

test('snapshot and candidate validation reject incompatible IDs, malformed edges and invalid shares', () => {
  const s = swap();
  assert.equal(validateSnapshot(s), s);
  for (const invalid of [
    { version: 2 }, { netuid: 0 }, { block: Number.MAX_SAFE_INTEGER + 1 },
    { mechid: 1 }, { kappa: 0 }, { kappa: Infinity }, { name: 'x'.repeat(501) },
    { miners: [] }, { miners: [{ uid: 10 }, { uid: 10 }] },
    { miners: [{ uid: 10, incentive: 1.1 }, { uid: 20 }] },
    { validators: s.validators.map(v => ({ ...v, owner: true })) },
    { validators: s.validators.map(v => ({ ...v, stake: 0 })) },
    { validators: s.validators.map(v => ({ ...v, stake: NaN })) }
  ]) assert.throws(() => validateSnapshot({ ...s, ...invalid }));
  for (const invalid of [
    { block: 501 }, { netuid: 20 }, { mechid: 1 }, { rows: [] },
    { rows: [{ uid: 3, weights: [] }] }, { rows: [swapped().rows[0], swapped().rows[0]] }
  ]) assert.throws(() => validateCandidate(s, { ...swapped(), ...invalid }));
  for (const edges of [
    [[10, 1], [10, 2]], [[99, 1]], [[10, 0]], [[10, -1]], [[10, 65536]],
    [[10, Infinity]], [['10', 1]], [[10, '1']], [[10]], [[10, 1, 2]]
  ]) assert.throws(() => validateCandidate(s, patch({ uid: 5, weights: edges })));
  for (const limits of [{ typo: 1 }, { moved: -1 }, { drop: 101 }, { lost: 1.5 }, { order: 'none' }]) {
    assert.throws(() => policy(limits));
  }
});

test('a serialized case replays identically and malformed cases fail on import', () => {
  const s = swap();
  const p = swapped();
  const limits = policy({ order: 'uid', drop: 45 });
  const data = bundle(s, p, limits);
  const restored = unpack(JSON.parse(JSON.stringify(data)));
  assert.deepEqual(restored, data);
  const expected = evidence(replay(s, p, limits), s);
  assert.deepEqual(evidence(replay(restored.snapshot, restored.candidate, restored.limits), restored.snapshot),
    expected);
  for (const invalid of [{ kind: 'other' }, { version: 0 }, { limits: null },
    { candidate: { ...p, block: 900 } }, { limits: { moved: '5' } }]) {
    assert.throws(() => unpack({ ...data, ...invalid }));
  }
});

test('all bundled snapshots survive deterministic replay without mutation or use of observed incentives', () => {
  for (const id of [64, 8, 51]) {
    const s = JSON.parse(readFileSync(new URL('../fixtures/sn' + id + '.json', import.meta.url)));
    const before = structuredClone(s);
    const control = replay(s, scenario(s, 'control'));
    assert.equal(control.status, 'PASS');
    assert.equal(control.peak, 0);
    const p = scenario(s, 'sharpen', 2);
    const report = evidence(replay(s, p), s);
    assert.deepEqual(s, before);
    const stripped = { ...s, miners: s.miners.map(({ uid }) => ({ uid })) };
    assert.deepEqual(evidence(replay(stripped, p), stripped), report);
    assert.deepEqual(evidence(replay(s, { ...p, rows: [...p.rows].reverse() }), s), report);
  }
});
