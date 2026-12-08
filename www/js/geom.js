// Small geometry + signal helpers. Coordinates in cm, x to the right, y up.
export const DEG = 180 / Math.PI;

export function angle(a, b, c) {
  // Interior angle at b (degrees) between b->a and b->c.
  if (!a || !b || !c) return NaN;
  const v1x = a.x - b.x, v1y = a.y - b.y, v2x = c.x - b.x, v2y = c.y - b.y;
  const d = Math.hypot(v1x, v1y) * Math.hypot(v2x, v2y);
  if (!d) return NaN;
  return Math.acos(Math.max(-1, Math.min(1, (v1x * v2x + v1y * v2y) / d))) * DEG;
}

// Angle of vector from->to measured from vertical-up, signed: + when the top
// point is toward `dir` (dir = +1 means "forward" is +x).
export function leanFromVertical(from, to, dir = 1) {
  if (!from || !to) return NaN;
  return Math.atan2((to.x - from.x) * dir, to.y - from.y) * DEG;
}

// Unsigned angle of a segment from vertical (0 = vertical either way).
export function fromVertical(a, b) {
  if (!a || !b) return NaN;
  const dx = Math.abs(b.x - a.x), dy = Math.abs(b.y - a.y);
  return Math.atan2(dx, dy) * DEG;
}

export const mid = (a, b) => (a && b ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } : a || b || null);
export const dist = (a, b) => (a && b ? Math.hypot(a.x - b.x, a.y - b.y) : NaN);

// Signed distance from point p to the infinite line a-b (cm).
export function distToLine(p, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const L = Math.hypot(dx, dy);
  if (!L) return NaN;
  return ((p.x - a.x) * dy - (p.y - a.y) * dx) / L;
}

export function percentile(arr, q) {
  const v = arr.filter(Number.isFinite).sort((a, b) => a - b);
  if (!v.length) return NaN;
  const i = (v.length - 1) * q;
  const lo = Math.floor(i), hi = Math.ceil(i);
  return v[lo] + (v[hi] - v[lo]) * (i - lo);
}

export const median = (arr) => percentile(arr, 0.5);

// Gaussian smoothing that skips NaNs (zero-phase).
export function smooth(arr, sigma) {
  if (sigma <= 0) return arr.slice();
  const r = Math.max(1, Math.ceil(sigma * 3));
  const k = [];
  for (let i = -r; i <= r; i++) k.push(Math.exp(-(i * i) / (2 * sigma * sigma)));
  const out = new Array(arr.length);
  for (let i = 0; i < arr.length; i++) {
    if (!Number.isFinite(arr[i])) { out[i] = NaN; continue; }
    let s = 0, w = 0;
    for (let j = -r; j <= r; j++) {
      const v = arr[i + j];
      if (Number.isFinite(v)) { s += v * k[j + r]; w += k[j + r]; }
    }
    out[i] = w ? s / w : NaN;
  }
  return out;
}

// Central-difference derivative, per second.
export function deriv(arr, ts) {
  const out = new Array(arr.length).fill(NaN);
  for (let i = 0; i < arr.length; i++) {
    const a = Math.max(0, i - 1), b = Math.min(arr.length - 1, i + 1);
    const dt = ts[b] - ts[a];
    if (dt > 0 && Number.isFinite(arr[a]) && Number.isFinite(arr[b])) out[i] = (arr[b] - arr[a]) / dt;
  }
  return out;
}

export function sliceVals(F, a, b, fn) {
  const out = [];
  for (let i = Math.max(0, a); i <= Math.min(F.length - 1, b); i++) {
    const v = fn(F[i], i);
    if (Number.isFinite(v)) out.push(v);
  }
  return out;
}
export const maxOf = (v) => (v.length ? Math.max(...v) : NaN);
export const minOf = (v) => (v.length ? Math.min(...v) : NaN);
export const meanOf = (v) => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : NaN);
export const rangeOf = (v) => (v.length ? Math.max(...v) - Math.min(...v) : NaN);
