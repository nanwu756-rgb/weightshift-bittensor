// Compensated sums keep small stakes visible alongside much larger ones.
// The cutoff comparison is inclusive and deliberately has no fuzzy margin.
class YumaSum {
  sum = 0;
  error = 0;

  add(x) {
    const next = this.sum + x;
    this.error += this.sum >= x ? (this.sum - next) + x : (x - next) + this.sum;
    this.sum = next;
  }

  get value() {
    return this.sum + this.error;
  }
}

/**
 * One Yuma incentive pass over a validated, prefiltered snapshot.
 * All shares are fractions. Input order is preserved. See docs/model.md.
 */
export function epoch(snapshot) {
  const { miners: targets, validators: rows, kappa } = snapshot;
  const columns = new Map(targets.map(({ uid }) => [uid, []]));
  const stake = new YumaSum();
  for (const row of rows) stake.add(row.stake);

  const trust = rows.map(() => new YumaSum());
  const validators = rows.map((row, i) => {
    const weights = [];
    const mass = new YumaSum();
    for (const [uid, w] of row.weights) {
      if (w <= 0 || (uid === row.uid && row.owner !== true)) continue;
      weights.push([uid, w]);
      mass.add(w);
    }
    for (const edge of weights) {
      edge[1] /= mass.value;
      columns.get(edge[0]).push({ i, weight: edge[1] });
    }
    return { uid: row.uid, stakeShare: row.stake / stake.value, trust: 0, weights };
  });

  const total = new YumaSum();
  const miners = targets.map(({ uid }) => {
    const votes = columns.get(uid);
    votes.sort((a, b) => b.weight - a.weight);
    const positive = new YumaSum();
    let consensus = 0;
    // Missing entries implicitly vote zero. Their stake remains in the
    // denominator, so a column below kappa has a zero clipping threshold.
    for (const { i, weight } of votes) {
      positive.add(rows[i].stake);
      if (kappa < 1 && consensus === 0 && positive.value / stake.value >= kappa) {
        consensus = weight;
      }
    }
    // A tiny dissenting stake can disappear when a ratio rounds to 1.
    // Unanimity requires a positive weight from every eligible validator.
    if (kappa === 1 && votes.length && votes.length === rows.length) {
      consensus = votes.at(-1).weight;
    }
    const support = stake.value ? Math.min(1, positive.value / stake.value) : 0;
    const rank = new YumaSum();
    for (const { i, weight } of votes) {
      const clipped = Math.min(weight, consensus);
      trust[i].add(clipped);
      rank.add(validators[i].stakeShare * clipped);
    }
    total.add(rank.value);
    return { uid, consensus, rank: Math.min(1, rank.value), incentive: 0, support };
  });

  for (const [i, v] of validators.entries()) v.trust = Math.min(1, trust[i].value);
  if (total.value > 0) {
    for (const m of miners) m.incentive = m.rank / total.value;
  }
  return { miners, validators, retained: Math.min(1, total.value) };
}
