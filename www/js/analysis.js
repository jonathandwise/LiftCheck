// Turns raw pose landmarks into per-frame features, reps, checks and scores.
import { angle, leanFromVertical, fromVertical, mid, smooth, deriv, percentile, median, sliceVals, maxOf, minOf } from './geom.js';
import { LIFTS } from './lifts.js';

const L = { nose: 0, earL: 7, earR: 8, S: [11, 12], E: [13, 14], W: [15, 16], pinky: [17, 18], index: [19, 20], H: [23, 24], K: [25, 26], A: [27, 28], heel: [29, 30], toe: [31, 32] };

// ---------- landmark series ----------
function series(raw) {
  const n = raw.frames.length;
  const ts = raw.frames.map((f) => f.t);
  const X = [], Y = [], V = [];
  for (let k = 0; k < 33; k++) { X.push(new Array(n)); Y.push(new Array(n)); V.push(new Array(n)); }
  for (let i = 0; i < n; i++) {
    const lm = raw.frames[i].lm;
    for (let k = 0; k < 33; k++) {
      X[k][i] = lm ? lm[k * 3] : NaN;
      Y[k][i] = lm ? lm[k * 3 + 1] : NaN;
      V[k][i] = lm ? lm[k * 3 + 2] : 0;
    }
  }
  // Reject limb glitches: a projected segment can look shorter (pointing at
  // the camera) but never much longer than usual. Drop the distal points.
  const segs = [[11, 13, [13, 15, 17, 19, 21]], [12, 14, [14, 16, 18, 20, 22]], [13, 15, [15, 17, 19, 21]], [14, 16, [16, 18, 20, 22]],
    [23, 25, [25, 27, 29, 31]], [24, 26, [26, 28, 30, 32]], [25, 27, [27, 29, 31]], [26, 28, [28, 30, 32]]];
  for (const [a, b, kill] of segs) {
    const len = [];
    for (let i = 0; i < n; i++) len.push(Math.hypot(X[a][i] - X[b][i], Y[a][i] - Y[b][i]));
    const ref = median(len);
    if (!Number.isFinite(ref)) continue;
    for (let i = 0; i < n; i++) if (len[i] > 1.4 * ref) for (const k of kill) { X[k][i] = NaN; Y[k][i] = NaN; }
  }
  // Hampel filter on hands/elbows: remove short spikes.
  const half = Math.max(3, Math.round((raw.fps || 30) * 0.15));
  for (const k of [13, 14, 15, 16, 17, 18, 19, 20]) { hampel(X[k], half); hampel(Y[k], half); }
  const maxGap = Math.round((raw.fps || 30) * 0.5);
  const sig = Math.max(1, (raw.fps || 30) * 0.05);
  for (let k = 0; k < 33; k++) {
    fillGaps(X[k], maxGap); fillGaps(Y[k], maxGap);
    X[k] = smooth(X[k], sig); Y[k] = smooth(Y[k], sig);
    V[k] = smooth(V[k], sig * 2);
  }
  return { n, ts, X, Y, V };
}

function hampel(a, half) {
  const src = a.slice();
  for (let i = 0; i < a.length; i++) {
    if (!Number.isFinite(src[i])) continue;
    const w = [];
    for (let j = i - half; j <= i + half; j++) if (j >= 0 && j < a.length && Number.isFinite(src[j])) w.push(src[j]);
    if (w.length < 3) continue;
    w.sort((x, y) => x - y);
    const m = w[w.length >> 1];
    const dev = w.map((x) => Math.abs(x - m)).sort((x, y) => x - y)[w.length >> 1];
    if (Math.abs(src[i] - m) > 3 * 1.4826 * dev + 4) a[i] = NaN;
  }
}

function fillGaps(a, maxGap) {
  let i = 0;
  while (i < a.length) {
    if (Number.isFinite(a[i])) { i++; continue; }
    let j = i;
    while (j < a.length && !Number.isFinite(a[j])) j++;
    if (i > 0 && j < a.length && j - i <= maxGap) {
      const a0 = a[i - 1], a1 = a[j];
      for (let k = i; k < j; k++) a[k] = a0 + ((a1 - a0) * (k - i + 1)) / (j - i + 1);
    }
    i = j;
  }
}

// ---------- features ----------
export function buildFeatures(raw, lift, heightCm = 178) {
  const s = series(raw);
  const { n, ts, X, Y, V } = s;
  const P = (k, i) => (Number.isFinite(X[k][i]) ? { x: X[k][i], y: Y[k][i] } : null);
  const vis = (k) => V[k].reduce((a, b) => a + b, 0) / Math.max(1, n);

  // Near side for side-view lifts: the one the model sees best.
  const sideScore = (j) => [L.S, L.E, L.W, L.H, L.K, L.A].reduce((a, p) => a + vis(p[j]), 0);
  const near = sideScore(0) >= sideScore(1) ? 0 : 1;

  // Pixel scale: torso length ~0.288 x standing height.
  const torsoPx = [], shoulderSpread = [];
  for (let i = 0; i < n; i++) {
    let a, b;
    if (lift.view === 'front') { a = mid(P(11, i), P(12, i)); b = mid(P(23, i), P(24, i)); }
    else { a = P(L.S[near], i); b = P(L.H[near], i); }
    const d = a && b ? Math.hypot(a.x - b.x, a.y - b.y) : NaN;
    torsoPx.push(d);
    const s1 = P(11, i), s2 = P(12, i);
    shoulderSpread.push(s1 && s2 && d ? Math.abs(s1.x - s2.x) / d : NaN);
  }
  const torsoRef = percentile(torsoPx, 0.9);
  const ppc = torsoRef / (0.288 * heightCm) || 1; // pixels per cm
  const torsoMed = median(torsoPx);
  const spread = median(shoulderSpread);

  const C = (p) => (p ? { x: p.x / ppc, y: -p.y / ppc } : null);
  const sidePts = (j, i) => ({
    S: C(P(L.S[j], i)), E: C(P(L.E[j], i)), W: C(P(L.W[j], i)), H: C(P(L.H[j], i)), K: C(P(L.K[j], i)), A: C(P(L.A[j], i)),
    heel: C(P(L.heel[j], i)), toe: C(P(L.toe[j], i)),
    hand: C(avgPts([P(L.W[j], i), P(L.index[j], i), P(L.pinky[j], i)])),
    vis: (V[L.W[j]][i] + V[L.E[j]][i]) / 2,
  });

  // Facing direction (+1: facing +x / right of image).
  const dirVotes = [];
  for (let i = 0; i < n; i++) {
    if (lift.dirFrom === 'head') {
      const sh = P(L.S[near], i), hp = P(L.H[near], i);
      if (sh && hp) dirVotes.push(Math.sign(sh.x - hp.x));
    } else {
      const he = P(L.heel[near], i), to = P(L.toe[near], i);
      if (he && to && Math.abs(to.x - he.x) > 2) dirVotes.push(Math.sign(to.x - he.x));
      const no = P(0, i), e1 = P(7, i), e2 = P(8, i);
      const ear = mid(e1, e2);
      if (no && ear) dirVotes.push(Math.sign(no.x - ear.x) * 0.5);
    }
  }
  const dir = dirVotes.reduce((a, b) => a + b, 0) >= 0 ? 1 : -1;

  const F = new Array(n);
  for (let i = 0; i < n; i++) {
    const ok = Number.isFinite(torsoPx[i]) && torsoPx[i] > 0.7 * torsoMed && torsoPx[i] < 1.35 * torsoMed;
    const Ls = sidePts(0, i), Rs = sidePts(1, i);
    const N = near === 0 ? Ls : Rs, Fr = near === 0 ? Rs : Ls;
    const f = { i, t: ts[i], valid: ok, dir, L: Ls, R: Rs, nose: C(P(0, i)) };
    // Head reference at about nose height. Ears are visible from the front
    // and from behind; the nose is only a guess when filmed from behind.
    const eL = V[7][i] > 0.3 ? C(P(7, i)) : null, eR = V[8][i] > 0.3 ? C(P(8, i)) : null;
    f.head = eL || eR ? mid(eL, eR) : f.nose;
    if (lift.view === 'front') {
      for (const k of ['S', 'E', 'W', 'H', 'K', 'A', 'heel', 'toe']) f[k] = mid(Ls[k], Rs[k]);
      f.bar = mid(Ls.hand, Rs.hand);
      f.elbowL = angle(Ls.S, Ls.E, Ls.W); f.elbowR = angle(Rs.S, Rs.E, Rs.W);
      // Screen-side arms (the model's left/right can swap when filmed from behind).
      const lFirst = Ls.S && Rs.S ? Ls.S.x <= Rs.S.x : true;
      f.SL = lFirst ? Ls : Rs; f.SR = lFirst ? Rs : Ls;
      f.elbowSL = lFirst ? f.elbowL : f.elbowR; f.elbowSR = lFirst ? f.elbowR : f.elbowL;
      // Per-arm extras for front-view lifts (shoulder press, lateral raise).
      f.abdL = angle(Ls.H, Ls.S, Ls.W); f.abdR = angle(Rs.H, Rs.S, Rs.W);
      f.abdSL = lFirst ? f.abdL : f.abdR; f.abdSR = lFirst ? f.abdR : f.abdL;
      f.foreVL = fromVertical(Ls.E, Ls.W); f.foreVR = fromVertical(Rs.E, Rs.W);
      f.handDiff = Ls.hand && Rs.hand ? Math.abs(Ls.hand.y - Rs.hand.y) : NaN;
      f.shoulderTilt = Ls.S && Rs.S ? Math.abs(Ls.S.y - Rs.S.y) : NaN;
      f.elbow = Math.min(f.elbowL, f.elbowR);
      f.knee = Math.min(angle(Ls.H, Ls.K, Ls.A), angle(Rs.H, Rs.K, Rs.A));
      f.hip = angle(f.S, f.H, f.K);
    } else {
      for (const k of ['S', 'E', 'W', 'H', 'K', 'A', 'heel', 'toe']) f[k] = N[k];
      // Use far hand only if near hand is badly occluded.
      f.bar = N.vis < 0.3 && Fr.vis > 0.6 ? Fr.hand : N.hand;
      f.elbow = angle(N.S, N.E, N.W);
      f.knee = angle(N.H, N.K, N.A);
      f.hip = angle(N.S, N.H, N.K);
    }
    f.mf = f.heel && f.toe ? mid(f.heel, f.toe) : f.A;
    f.torso = leanFromVertical(f.H, f.S, dir);
    f.forearmV = fromVertical(f.E, f.W);
    f.armV = fromVertical(f.S, f.W);
    f.upperArm = f.S && f.E ? Math.atan2((f.E.x - f.S.x) * dir, f.S.y - f.E.y) * 57.2958 : NaN;
    f.barAhead = f.bar && f.mf ? (f.bar.x - f.mf.x) * dir : NaN;
    f.barVsShoulder = f.bar && f.S ? f.bar.y - f.S.y : NaN;
    F[i] = f;
  }
  for (const f of F) if (!f.bar || !f.S || !f.H) f.valid = false;

  // Lift signal + vertical speed.
  const sigRaw = F.map((f) => (f.valid ? lift.signal(f) : NaN));
  const spdPos = F.map((f) => (f.valid ? lift.speedY(f) : NaN));
  const sig = smooth(sigRaw, Math.max(1, (raw.fps || 30) * 0.06));
  const vel = deriv(smooth(spdPos, Math.max(2, (raw.fps || 30) * 0.1)), ts).map((v) => v / 100); // m/s
  // Tracking quality: impossible elbow jumps (>50° between frames).
  let jumps = 0;
  for (let i = 1; i < n; i++) if (Math.abs(F[i].elbow - F[i - 1].elbow) > 50 * (30 / (raw.fps || 30))) jumps++;
  const jumpRate = jumps / Math.max(1, ts[n - 1] - ts[0]);
  F.forEach((f, i) => { f.s = sig[i]; f.v = vel[i]; });

  const viewWarning =
    lift.view === 'side' && spread > 0.55 ? 'This looks like a front view. Film this lift from the side for accurate checks.'
    : lift.view === 'front' && spread < 0.3 ? `This looks like a side view. Film this lift from ${lift.viewLabel === 'back' ? 'behind (or the front)' : 'the front (or behind)'} for accurate checks.`
    : jumpRate > 0.6 ? 'Arm tracking was unsteady. Use good light, keep your whole body in frame, and avoid baggy sleeves covering the elbows.'
    : null;

  return { F, ts, jumpRate, fps: raw.fps || 30, ppc, near, dir, w: raw.w, h: raw.h, viewWarning, detectedFrac: raw.frames.filter((f) => f.lm).length / Math.max(1, n) };
}

function avgPts(pts) {
  const v = pts.filter(Boolean);
  if (!v.length) return null;
  return { x: v.reduce((a, p) => a + p.x, 0) / v.length, y: v.reduce((a, p) => a + p.y, 0) / v.length };
}

// ---------- reps ----------
export function detectReps(F, lift, fps) {
  const s = F.map((f) => f.s);
  const lo = percentile(s, 0.05), hi = percentile(s, 0.95);
  const range = hi - lo;
  if (!(range >= lift.minRom)) return [];
  const thUp = lo + 0.6 * range, thDn = lo + 0.3 * range;
  const crossings = [];
  // If the clip starts mid-rep, ignore that partial rep.
  let state = 'rest', up = -1;
  const first = s.findIndex(Number.isFinite);
  if (first >= 0 && s[first] > thDn) state = 'skip';
  for (let i = 0; i < s.length; i++) {
    if (!Number.isFinite(s[i])) continue;
    if (state === 'skip') { if (s[i] < thDn) state = 'rest'; continue; }
    if (state === 'rest' && s[i] > thUp) { state = 'out'; up = i; }
    else if (state === 'out' && s[i] < thDn) { crossings.push([up, i]); state = 'rest'; }
  }
  const reps = [];
  let prevEnd = 0;
  for (let r = 0; r < crossings.length; r++) {
    const [cu, cd] = crossings[r];
    const nextUp = r + 1 < crossings.length ? crossings[r + 1][0] : s.length - 1;
    const iMin0 = argExt(s, prevEnd, cu, -1);
    const iPk = argExt(s, cu, cd, 1);
    const iMin1 = argExt(s, cd, nextUp, -1);
    const s0 = s[iMin0], sp = s[iPk], s1 = s[iMin1];
    const e0 = (i) => (s[i] - s0) / (sp - s0), e1 = (i) => (s[i] - s1) / (sp - s1);
    let iF = iPk; for (let i = iMin0; i <= iPk; i++) if (e0(i) >= 0.95) { iF = i; break; }
    let iL = iPk; for (let i = cd; i >= iPk; i--) if (e1(i) >= 0.95) { iL = i; break; }
    let i0 = iMin0; for (let i = iF; i >= iMin0; i--) if (e0(i) <= 0.06) { i0 = i; break; }
    let i1 = iMin1; for (let i = iL; i <= iMin1; i++) if (e1(i) <= 0.06) { i1 = i; break; }
    reps.push({ n: reps.length + 1, i0, iF, iP: iPk, iL, i1, rom: sp - Math.min(s0, s1) });
    prevEnd = i1;
  }
  // Drop partial / tiny reps (e.g. walking to the phone).
  const medRom = median(reps.map((r) => r.rom));
  return reps.filter((r) => r.rom >= 0.5 * medRom).map((r, k) => ({ ...r, n: k + 1 }));
}

function argExt(s, a, b, sign) {
  let best = a, bv = -Infinity;
  for (let i = a; i <= b; i++) {
    if (!Number.isFinite(s[i])) continue;
    const v = s[i] * sign;
    if (v > bv) { bv = v; best = i; }
  }
  return best;
}

// ---------- checks & scoring ----------
export const PENALTY = { pass: 0, warn: 0.4, fail: 1, na: 0 };

export function analyze(raw, liftId, heightCm) {
  const lift = LIFTS[liftId];
  const feat = buildFeatures(raw, lift, heightCm);
  const { F, ts, fps } = feat;
  const reps = detectReps(F, lift, fps);
  const T = (i) => ts[Math.max(0, Math.min(ts.length - 1, i))];
  const idx = (t) => { let b = 0; for (let i = 0; i < ts.length; i++) if (ts[i] <= t) b = i; return b; };
  const ctx = {
    F, ts, fps, lift, T, idx,
    win: (a, b, fn) => sliceVals(F, a, b, fn),
    back: (i, sec) => Math.max(0, idx(T(i) - sec)),
    fwd: (i, sec) => Math.min(F.length - 1, idx(T(i) + sec)),
  };

  for (const r of reps) {
    r.tOut = T(r.iF) - T(r.i0);
    r.tHold = T(r.iL) - T(r.iF);
    r.tRet = T(r.i1) - T(r.iL);
    const [ca, cb] = lift.concentricOut ? [r.i0, r.iF] : [r.iL, r.i1];
    const conVel = ctx.win(ca, cb, (f) => Math.abs(f.v));
    r.peakV = percentile(conVel, 0.9);
    const y0 = lift.speedY(F[ca]), y1 = lift.speedY(F[cb]);
    r.avgV = Math.abs(y1 - y0) / 100 / Math.max(0.05, T(cb) - T(ca));
    r.tCon = lift.concentricOut ? r.tOut : r.tRet;
    r.tEcc = lift.concentricOut ? r.tRet : r.tOut;
    r.romCm = Math.abs(lift.speedY(F[r.iP]) - lift.speedY(F[r.i0]));
  }
  if (reps.length) for (const r of reps) r.speedVsFirst = reps[0].peakV ? r.peakV / reps[0].peakV - 1 : NaN;

  const variant = lift.variant ? lift.variant(reps, ctx) : null;
  for (const r of reps) {
    r.checks = lift.checks.map((c) => {
      let res;
      try { res = c.eval(r, ctx, variant); } catch (e) { res = { status: 'na', text: '—' }; }
      const when = typeof c.when === 'function' ? c.when(r, ctx) : r[c.when];
      return { id: c.id, label: res.label || c.label, weight: c.weight, when, ...res };
    });
    r.score = scoreOf(r.checks);
    r.numbers = lift.numbers(r, ctx, variant);
  }

  // Phase per frame + rep index.
  const phase = new Array(F.length).fill(0), repOf = new Array(F.length).fill(-1);
  reps.forEach((r, k) => {
    for (let i = r.i0; i <= r.i1; i++) {
      repOf[i] = k;
      phase[i] = i < r.iF ? 1 : i <= r.iL ? 2 : 3;
    }
    // frames between reps belong to the next rep for display
  });
  let cur = -1;
  for (let i = 0; i < F.length; i++) {
    if (repOf[i] >= 0) cur = repOf[i];
    F[i].phase = phase[i];
    F[i].rep = repOf[i] >= 0 ? repOf[i] : nextRep(reps, i, cur);
  }
  const overall = reps.length ? Math.round(reps.reduce((a, r) => a + r.score, 0) / reps.length) : null;
  return {
    liftId, lift, feat, reps, overall, variant,
    title: lift.title ? lift.title(variant) : lift.short,
    summary: summarize(reps, lift),
  };
}

function nextRep(reps, i, cur) {
  for (let k = 0; k < reps.length; k++) if (reps[k].i0 > i) return k;
  return cur >= 0 ? cur : reps.length ? reps.length - 1 : -1;
}

export function scoreOf(checks, upTo = Infinity) {
  let pen = 0;
  for (const c of checks) if (c.when <= upTo) pen += (PENALTY[c.status] || 0) * c.weight;
  return Math.max(0, Math.round(100 - pen));
}

function summarize(reps, lift) {
  if (!reps.length) return { strengths: [], fixes: [] };
  const byId = {};
  for (const r of reps) for (const c of r.checks) (byId[c.id] = byId[c.id] || []).push(c);
  const strengths = [], fixes = [];
  for (const id of Object.keys(byId)) {
    const cs = byId[id];
    const bad = cs.filter((c) => c.status === 'fail' || c.status === 'warn');
    const scored = cs.filter((c) => c.status !== 'na');
    if (!scored.length) continue;
    if (!bad.length) strengths.push({ label: cs[0].label, text: cs.map((c) => c.text).join(', ') });
    else fixes.push({ label: cs[0].label, reps: bad.length, of: cs.length, cue: (bad.find((c) => c.status === 'fail') || bad[0]).cue, text: cs.map((c) => c.text).join(', '), weight: cs[0].weight * bad.length });
  }
  fixes.sort((a, b) => b.weight - a.weight);
  return { strengths, fixes };
}
