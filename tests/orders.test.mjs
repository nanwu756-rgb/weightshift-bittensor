import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { analyzeOrders, replay, scenario, unpack } from '../src/check.mjs';

const mixed = unpack(JSON.parse(readFileSync(new URL('../fixtures/mixed.case.json', import.meta.url))));

// Separate oracle. Visit complete permutations in ascending UID order and
// replay every step, without memoization, pruning or the subset recurrence.
function enumerate(snapshot, candidate, settings) {
  const ids = candidate.rows.map(row => row.uid).sort((a, b) => a - b);
  const result = {
    status: 'exact', total: 0, passing: 0, firstFailures: Array(ids.length + 1).fill(0),
    bestOrder: null, bestPeak: null, worstPeak: 0, checked: 2 ** ids.length
  };
  function visit(order, remaining) {
    if (remaining.length) {
      for (const id of remaining) visit([...order, id], remaining.filter(uid => uid !== id));
      return;
    }
    const run = replay(snapshot, candidate, { ...settings, order });
    const peak = Math.max(...run.points.map(p => p.moved));
    result.total++;
    result.worstPeak = Math.max(result.worstPeak, peak);
    if (run.first !== null) {
      result.firstFailures[run.first]++;
      return;
    }
    result.passing++;
    if (result.bestPeak === null || peak < result.bestPeak) {
      result.bestPeak = peak;
      result.bestOrder = order;
    }
  }
  visit([], ids);
  return result;
}

test('32 mixed-case subsets reproduce all 120 orders, first failures and minimum legal peak', () => {
  const { snapshot, candidate, limits } = mixed;
  const result = analyzeOrders(snapshot, candidate, limits);
  assert.deepEqual(result, enumerate(snapshot, candidate, limits));
  assert.equal(result.total, 120);
  assert.equal(result.passing, 20);
  assert.equal(result.checked, 32);
  assert.deepEqual(result.firstFailures, [0, 0, 24, 32, 44, 0]);
  assert.deepEqual(result.bestOrder, [1, 59, 61, 252, 46]);
  assert.equal(result.bestPeak.toFixed(4), '3.8867');
  assert.equal(result.worstPeak.toFixed(4), '6.7575');
  const reversed = { ...candidate, rows: [...candidate.rows].reverse() };
  assert.deepEqual(analyzeOrders(snapshot, reversed, { ...limits, order: 'smallest' }), result);
});

function uniform(n, targets = 2) {
  const miners = Array.from({ length: targets }, (_, i) => ({ uid: 100 + i }));
  const validators = Array.from({ length: n }, (_, i) => ({
    uid: n - i, stake: 1, weights: miners.map(m => [m.uid, 1])
  }));
  return { version: 1, netuid: 25, block: 17, kappa: 0.5, miners, validators };
}

test('worst peak includes blocked continuations and each failure counts its entire suffix once', () => {
  const s = uniform(4);
  const p = scenario(s, 'empty');
  const result = analyzeOrders(s, p);
  assert.deepEqual(result, enumerate(s, p));
  assert.equal(result.passing, 0);
  assert.equal(result.bestPeak, null);
  assert.equal(result.bestOrder, null);
  assert.deepEqual(result.firstFailures, [0, 24, 0, 0, 0]);
  // At the first failure, cleared rows have moved zero normalized incentive.
  // A later state loses all rank and moves 100%.
  assert.equal(result.worstPeak, 100);
  assert.equal(replay(s, p).points[1].moved, 0);
});

test('an invalid baseline counts all failures at step zero, including recovery attempts', () => {
  const s = uniform(3);
  const restore = scenario(s, 'control');
  for (const v of s.validators) v.weights = [];
  const result = analyzeOrders(s, restore);
  assert.deepEqual(result.firstFailures, [6, 0, 0, 0]);
  assert.equal(result.worstPeak, 100);
  assert.deepEqual(result, enumerate(s, restore));
});

test('order counts remain exact up to 12! and equal optimal paths choose ascending UIDs', () => {
  const s = uniform(12);
  const result = analyzeOrders(s, scenario(s, 'control'));
  assert.equal(result.total, 479001600);
  assert.equal(result.passing, result.total);
  assert.equal(result.checked, 4096);
  assert.equal(result.bestPeak, 0);
  assert.equal(result.worstPeak, 0);
  assert.deepEqual(result.bestOrder, Array.from({ length: 12 }, (_, i) => i + 1));
});

test('row and matrix work limits yield no estimates while invalid input still fails validation', () => {
  for (const s of [uniform(13), uniform(12, 40)]) {
    const p = scenario(s, 'control');
    assert.deepEqual(analyzeOrders(s, p), { status: 'budget' });
    assert.throws(() => analyzeOrders(s, { ...p, block: 18 }), /match snapshot/);
    assert.throws(() => analyzeOrders(s, p, { order: [1] }), /every candidate/);
  }
});

test('exhaustive comparisons cover 24 deterministic partial and full patches with 1–6 updates', () => {
  let seed = 731;
  const rand = n => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed % n;
  };
  for (let trial = 0; trial < 24; trial++) {
    const n = 1 + trial % 6;
    const s = uniform(n + (trial % 2), 3);
    const scores = () => s.miners.map(m => [m.uid, rand(13)]).filter(([, w]) => w);
    for (const v of s.validators) {
      v.stake = 1 + rand(15);
      v.weights = scores();
    }
    s.kappa = [0.3, 0.5, 0.66][rand(3)];
    const p = scenario(s, 'control');
    p.rows = p.rows.slice(0, n).map(v => ({ uid: v.uid, weights: scores() }));
    const settings = { moved: rand(80), drop: rand(50), lost: rand(3) };
    assert.deepEqual(analyzeOrders(s, p, settings), enumerate(s, p, settings), 'trial ' + trial);
  }
});
