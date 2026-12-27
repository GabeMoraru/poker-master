// Steadies the noisy values of rarely met hands: a trend on hand strength, plus what similar hands (a rank or two apart,
// same suitedness) agree on. Each hand's own measurement counts as much as its sample deserves.
import {readFileSync} from 'node:fs';

export const HANDS = 169;
export const equity = JSON.parse(readFileSync(new URL('./equity.json', import.meta.url), 'utf8'));

const high = (k) => Math.min(Math.floor(k / 13), k % 13);
const low = (k) => Math.max(Math.floor(k / 13), k % 13);
/** 0 pair, 1 suited, 2 offsuit */
const kind = (k) => (high(k) === low(k) ? 0 : k % 13 > Math.floor(k / 13) ? 1 : 2);
const each = (f) => Array.from({length: HANDS}, (_, k) => f(k));
const versus = (a, among) => {
  let [sum, total] = [0, 0];
  for (const b of among) {
    const combos = [6, 4, 12][kind(b)];
    sum += equity[a * HANDS + b] * combos;
    total += combos;
  }
  return sum / total;
};
const all = each((k) => k);
const vsAny = each((k) => versus(k, all));
const strong = all.filter((k) => vsAny[k] > 0.6);
const FEATURES = each((k) => {
  const t = versus(k, strong) - 0.4;
  return [1, vsAny[k] - 0.5, t, t ** 2, t ** 3, kind(k) === 0 ? 1 : 0, kind(k) === 1 ? 1 : 0, high(k) === 0 ? 1 : 0];
});
const SIMILAR = each((a) =>
  each((b) => {
    if (kind(a) !== kind(b)) return 0;
    const distance = (high(a) - high(b)) ** 2 / 1.5 + (low(a) - low(b)) ** 2 / 4;
    return 0.95 * Math.exp(-distance / 2) + (a === b ? 0.05 : 0);
  }),
);

/** solves the symmetric positive system A x = b */
function solve(A, b) {
  const n = b.length;
  const L = A.map(() => new Float64Array(n));
  for (let i = 0; i < n; i++)
    for (let j = 0; j <= i; j++) {
      let sum = A[i][j];
      for (let m = 0; m < j; m++) sum -= L[i][m] * L[j][m];
      L[i][j] = i === j ? Math.sqrt(sum) : sum / L[j][j];
    }
  const x = [...b];
  for (let i = 0; i < n; i++) {
    for (let m = 0; m < i; m++) x[i] -= L[i][m] * x[m];
    x[i] /= L[i][i];
  }
  for (let i = n - 1; i >= 0; i--) {
    for (let m = i + 1; m < n; m++) x[i] -= L[m][i] * x[m];
    x[i] /= L[i][i];
  }
  return x;
}

/** values with their sampling variances, and how far (standard deviation) a hand may really sit from the trend */
export function smooth(values, variances, stray) {
  const weights = variances.map((v) => 1 / (v + stray ** 2));
  const P = FEATURES[0].length;
  const normal = Array.from({length: P}, (_, i) =>
    Array.from({length: P}, (_, j) =>
      FEATURES.reduce((sum, x, k) => sum + weights[k] * x[i] * x[j], i === j ? 1e-6 : 0),
    ),
  );
  const target = Array.from({length: P}, (_, i) =>
    FEATURES.reduce((sum, x, k) => sum + weights[k] * x[i] * values[k], 0),
  );
  const slope = solve(normal, target);
  const trend = FEATURES.map((x) => x.reduce((sum, xi, i) => sum + xi * slope[i], 0));
  const covariance = SIMILAR.map((row, a) => row.map((s, b) => stray ** 2 * s + (a === b ? variances[a] + 1e-9 : 0)));
  const pull = solve(
    covariance,
    values.map((y, k) => y - trend[k]),
  );
  return trend.map((t, a) => t + stray ** 2 * SIMILAR[a].reduce((sum, s, b) => sum + s * pull[b], 0));
}
