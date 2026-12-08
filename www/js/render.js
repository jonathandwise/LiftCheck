// Canvas compositor: video frame + skeleton overlay + analysis panel.
import { scoreOf } from './analysis.js';

export const COL = {
  pass: '#c8ff3c', warn: '#ffb020', fail: '#ff2f9a', na: '#6b7090', wait: '#4a4f6a',
  teal: '#33e1ec', orange: '#ff8a1f', white: '#ffffff', text: '#e9ebf5', dim: '#9aa0bd',
  panel: 'rgba(30,32,52,0.94)', panelLine: 'rgba(255,255,255,0.08)', purple: '#a78bfa',
};
const FONT = '"Roboto Condensed","sans-serif-condensed","Arial Narrow",Roboto,sans-serif';
const font = (px, w = 400) => `${w} ${px}px ${FONT}`;

export const PANEL_W = 440;
export const CANVAS_H = 1350;

export function layout(vw, vh, withPanel = true) {
  if (!withPanel) {
    // Video only, ~1080 px on the long side.
    const scale = 1080 / Math.max(vw, vh);
    const vidW = Math.round(vw * scale), vidH = Math.round(vh * scale);
    return { scale, vidW, vidH, vx: 0, vy: 0, areaW: vidW, W: vidW, H: vidH, px: vidW, noPanel: true };
  }
  const maxVW = 1100;
  const scale = Math.min(CANVAS_H / vh, maxVW / vw);
  const vidW = Math.round(vw * scale), vidH = Math.round(vh * scale);
  const areaW = Math.max(vidW, 600);
  return { scale, vidW, vidH, vx: Math.round((areaW - vidW) / 2), vy: Math.round((CANVAS_H - vidH) / 2), areaW, W: areaW + PANEL_W, H: CANVAS_H, px: areaW };
}

// Map cm coords (y up) to canvas px.
function mapper(lay, ppc) {
  return (p) => (p ? { x: lay.vx + p.x * ppc * lay.scale, y: lay.vy - p.y * ppc * lay.scale } : null);
}

const SEG_SIDE = [['S', 'E', 0], ['E', 'W', 0], ['S', 'H', 1], ['H', 'K', 2], ['K', 'A', 3], ['A', 'heel', 3], ['heel', 'toe', 3], ['A', 'toe', 3]];

// Draws skeleton, numbered joints, bar, guides. `jointStatus` = array of status per joint def.
export function drawOverlay(ctx, lay, feat, lift, i, opts = {}) {
  const F = feat.F, f = F[i];
  if (!f || !f.S) return;
  const M = mapper(lay, feat.ppc);
  const k = lay.scale * (lay.vidH / 1350) ** 0 * 1; // line scale
  const lw = Math.max(3, 6 * Math.min(1, lay.vidW / 760));

  // Guides
  for (const g of lift.guides(f) || []) {
    ctx.save();
    ctx.strokeStyle = 'rgba(255,255,255,0.75)'; ctx.setLineDash([3, 9]); ctx.lineWidth = 3;
    ctx.beginPath();
    if (g.type === 'vline') { const p = M({ x: g.x, y: 0 }); ctx.moveTo(p.x, lay.vy); ctx.lineTo(p.x, lay.vy + lay.vidH); }
    else { const p = M({ x: 0, y: g.y }); ctx.moveTo(lay.vx, p.y); ctx.lineTo(lay.vx + lay.vidW, p.y); }
    ctx.stroke(); ctx.setLineDash([]);
    ctx.fillStyle = COL.white; ctx.font = font(20, 500);
    if (g.type === 'vline') { const p = M({ x: g.x, y: 0 }); ctx.fillText(g.label, p.x + 6, lay.vy + lay.vidH - 12); }
    else { const p = M({ x: 0, y: g.y }); ctx.fillText(g.label, lay.vx + 10, p.y - 8); }
    ctx.restore();
  }

  // Bar path: faint full rep path + strobing recent dots.
  const r = f.rep >= 0 && opts.reps ? opts.reps[f.rep] : null;
  const from = r ? Math.max(0, r.i0 - Math.round(feat.fps * 0.5)) : Math.max(0, i - Math.round(feat.fps * 2));
  ctx.save();
  for (let j = from; j <= i; j += 2) {
    const b = F[j].bar && F[j].valid ? M(F[j].bar) : null;
    if (!b) continue;
    const age = (i - j) / feat.fps;
    const recent = age < 0.8;
    ctx.fillStyle = recent ? COL.orange : 'rgba(255,255,255,0.55)';
    ctx.beginPath(); ctx.arc(b.x, b.y, recent ? 5 : 3, 0, 7); ctx.fill();
  }
  ctx.restore();

  // Joint statuses.
  const statuses = lift.joints.map((jd) => (jd.status ? jd.status(jd.value(f), f.phase) : 'pass'));
  const segColor = (idx) => {
    // map segment group to the most relevant joint status
    const map = lift.view === 'front' ? null : { 0: 0, 1: 1, 2: 2, 3: 3 };
    const s = map && statuses[map[idx]] ? statuses[map[idx]] : 'pass';
    return s === 'fail' ? COL.fail : s === 'warn' ? COL.warn : COL.pass;
  };

  ctx.save(); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  const sides = lift.view === 'front' ? [f.L, f.R] : [f];
  for (const sd of sides) {
    for (const [a, b, g] of SEG_SIDE) {
      const pa = M(sd[a]), pb = M(sd[b]);
      if (!pa || !pb) continue;
      ctx.strokeStyle = 'rgba(0,0,0,0.45)'; ctx.lineWidth = lw + 4;
      ctx.beginPath(); ctx.moveTo(pa.x, pa.y); ctx.lineTo(pb.x, pb.y); ctx.stroke();
      ctx.strokeStyle = segColor(g); ctx.lineWidth = lw;
      ctx.beginPath(); ctx.moveTo(pa.x, pa.y); ctx.lineTo(pb.x, pb.y); ctx.stroke();
    }
  }
  if (lift.view === 'front') {
    for (const [a, b] of [[f.L.S, f.R.S], [f.L.H, f.R.H]]) {
      const pa = M(a), pb = M(b); if (!pa || !pb) continue;
      ctx.strokeStyle = COL.pass; ctx.lineWidth = lw; ctx.beginPath(); ctx.moveTo(pa.x, pa.y); ctx.lineTo(pb.x, pb.y); ctx.stroke();
    }
  }
  // joint dots
  for (const sd of sides) for (const key of ['S', 'E', 'W', 'H', 'K', 'A']) {
    const p = M(sd[key]); if (!p) continue;
    ctx.fillStyle = COL.white; ctx.strokeStyle = 'rgba(0,0,0,0.6)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(p.x, p.y, lw * 0.9, 0, 7); ctx.fill(); ctx.stroke();
  }
  // bar marker
  const b = M(f.bar);
  if (b) {
    ctx.strokeStyle = COL.teal; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.arc(b.x, b.y, 15, 0, 7); ctx.stroke();
    ctx.fillStyle = COL.teal; ctx.beginPath(); ctx.arc(b.x, b.y, 5, 0, 7); ctx.fill();
  }
  // numbered joint tags
  lift.joints.forEach((jd, n) => {
    const p = M(jd.at(f)); if (!p) return;
    const tx = p.x + 34, ty = p.y;
    ctx.strokeStyle = 'rgba(255,255,255,0.8)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(p.x + 6, p.y); ctx.lineTo(tx - 13, ty); ctx.stroke();
    numberBadge(ctx, tx, ty, n + 1, statusColor(statuses[n]), 14);
  });
  ctx.restore();
}

function statusColor(s) { return s === 'fail' ? COL.fail : s === 'warn' ? COL.warn : s === 'na' ? COL.na : COL.pass; }

function numberBadge(ctx, x, y, n, color, r) {
  ctx.fillStyle = color; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.6)'; ctx.lineWidth = 2; ctx.stroke();
  ctx.fillStyle = '#10121e'; ctx.font = font(r * 1.35, 700); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(String(n), x, y + 1); ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
}

function whenIdx(r, when, lift) {
  if (typeof when === 'number') return when;
  if (when === 'conEnd') return lift.concentricOut ? r.iF : r.i1;
  if (when === 'eccEnd') return lift.concentricOut ? r.i1 : r.iF;
  return r[when] ?? r.i1;
}

// Full composite frame.
export function drawFrame(ctx, video, an, i, opts = {}) {
  const feat = an.feat, lift = an.lift;
  const lay = opts.lay || layout(feat.w, feat.h);
  ctx.fillStyle = '#0d0f19'; ctx.fillRect(0, 0, lay.W, lay.H);
  if (video) {
    try { ctx.drawImage(video, lay.vx, lay.vy, lay.vidW, lay.vidH); } catch (e) {}
  }
  if (opts.overlay !== false) drawOverlay(ctx, lay, feat, lift, i, { reps: an.reps });
  if (!lay.noPanel) drawPanel(ctx, lay, an, i);
}

export function drawPanel(ctx, lay, an, i) {
  const { feat, lift, reps } = an;
  const F = feat.F, f = F[i] || F[F.length - 1];
  const x0 = lay.px, W = PANEL_W, pad = 22;
  const X = x0 + pad, IW = W - pad * 2;
  ctx.fillStyle = COL.panel; ctx.fillRect(x0, 0, W, lay.H);
  let y = 54;
  const k = f.rep;
  const r = k >= 0 ? reps[k] : null;
  const inRep = r && i >= r.i0;

  // Title + score
  ctx.fillStyle = COL.white; ctx.font = font(36, 700);
  ctx.fillText(an.title, X, y);
  const sc = r && inRep ? scoreOf(r.checks, i) : r ? null : an.overall;
  ctx.textAlign = 'right';
  ctx.font = font(48, 700); ctx.fillText(sc == null ? '—' : String(sc), X + IW - 46, y + 4);
  ctx.font = font(16, 400); ctx.fillStyle = COL.dim; ctx.fillText('/100', X + IW, y + 4);
  ctx.textAlign = 'left';
  y += 28;
  ctx.fillStyle = COL.dim; ctx.font = font(18);
  ctx.fillText(`${lift.viewLabel || lift.view} view` + (reps.length ? `, rep ${Math.max(1, k + 1)} of ${reps.length}` : ', no reps found'), X, y);
  y += 22;

  // Phase tabs
  const tw = (IW - 9) / 4;
  lift.phases.forEach((p, n) => {
    const tx = X + n * (tw + 3);
    const active = inRep && f.phase === n || (!inRep && n === 0);
    ctx.fillStyle = active ? COL.teal : 'rgba(255,255,255,0.12)';
    ctx.fillRect(tx, y, tw, 30);
    ctx.fillStyle = active ? '#0d1020' : COL.text; ctx.font = font(17, active ? 700 : 400); ctx.textAlign = 'center';
    ctx.fillText(p, tx + tw / 2, y + 21); ctx.textAlign = 'left';
  });
  y += 42;

  // Rep chips (window of 4)
  const nChip = 4;
  const startChip = Math.max(0, Math.min(reps.length - nChip, (k < 0 ? 0 : k) - 2));
  const cw = (IW - 9) / nChip;
  for (let c = 0; c < nChip; c++) {
    const rk = startChip + c;
    const cx = X + c * (cw + 3);
    const rr = reps[rk];
    ctx.fillStyle = 'rgba(255,255,255,0.07)'; ctx.fillRect(cx, y, cw, 48);
    if (rk === k && inRep) { ctx.strokeStyle = COL.teal; ctx.lineWidth = 2; ctx.strokeRect(cx + 1, y + 1, cw - 2, 46); }
    ctx.fillStyle = COL.dim; ctx.font = font(14); ctx.fillText(rr ? `rep ${rk + 1}` : '', cx + 8, y + 18);
    let s = null;
    if (rr) s = i >= rr.i1 ? rr.score : i >= rr.i0 ? scoreOf(rr.checks, i) : null;
    ctx.fillStyle = COL.white; ctx.font = font(28, 700); ctx.textAlign = 'right';
    ctx.fillText(rr ? (s == null ? '–' : String(s)) : '', cx + cw - 8, y + 38); ctx.textAlign = 'left';
    if (rr && s != null) {
      // tiny check bars
      const bw = (cw - 60) / rr.checks.length;
      rr.checks.forEach((ch, n) => {
        ctx.fillStyle = ch.when <= i ? statusColor(ch.status) : COL.wait;
        ctx.fillRect(cx + 8 + n * bw, y + 38, Math.max(2, bw - 2), 5);
      });
    }
  }
  y += 78;

  // Chart
  ctx.fillStyle = COL.white; ctx.font = font(18, 700); ctx.fillText(lift.chart.label, X, y);
  ctx.fillStyle = COL.dim; ctx.font = font(14); ctx.textAlign = 'right';
  ctx.fillText(`${f.t.toFixed(1)} of ${feat.F[feat.F.length - 1].t.toFixed(0)} s`, X + IW, y); ctx.textAlign = 'left';
  ctx.fillStyle = COL.teal; ctx.fillRect(X, y + 6, 40, 3);
  y += 16;
  drawChart(ctx, X, y, IW, 150, an, i);
  y += 166;

  // Big speed
  const v = Number.isFinite(f.v) ? Math.abs(f.v) : 0;
  const vs = v < 0.03 ? 0 : v;
  ctx.fillStyle = COL.white; ctx.font = font(74, 700);
  const vt = vs.toFixed(2);
  ctx.fillText(vt, X, y + 62);
  const vw = ctx.measureText(vt).width;
  ctx.font = font(18); ctx.fillStyle = COL.dim; ctx.fillText('m/s', X + vw + 8, y + 62);
  const up = (f.v || 0) > 0;
  ctx.fillStyle = vs ? COL.teal : COL.dim; ctx.font = font(26, 700);
  ctx.fillText(vs ? (up ? '▲' : '▼') : '', X + vw + 8, y + 36);
  ctx.fillStyle = COL.dim; ctx.font = font(16); ctx.fillText(lift.id === 'pullup' ? 'body speed now' : 'bar speed now', X + IW - 150, y + 32);
  ctx.fillStyle = COL.teal; ctx.font = font(18, 700);
  ctx.fillText(vs ? (up ? (lift.id === 'pullup' ? 'rising' : 'bar rising') : (lift.id === 'pullup' ? 'lowering' : 'bar lowering')) : (lift.id === 'pullup' ? 'still' : 'bar still'), X + IW - 150, y + 54);
  y += 90;

  // Rep numbers
  const shown = r || reps[0];
  sectionHeader(ctx, X, y, IW, shown ? `Rep ${shown.n} numbers` : 'Rep numbers', '');
  y += 12;
  const nums = shown ? shown.numbers : [];
  const colW = IW / 2;
  nums.slice(0, 6).forEach((nm, n) => {
    const cx = X + (n % 2) * colW, cy = y + Math.floor(n / 2) * 46;
    const ready = shown && i >= whenIdx(shown, nm.when, lift);
    ctx.fillStyle = COL.dim; ctx.font = font(14); ctx.fillText(nm.label, cx, cy + 14);
    ctx.fillStyle = COL.white; ctx.font = font(24, 700); ctx.fillText(ready ? nm.value : '...', cx, cy + 38);
  });
  y += Math.ceil(Math.min(6, nums.length) / 2) * 46 + 14;

  // Live
  sectionHeader(ctx, X, y, IW, 'Live', 'now');
  y += 10;
  lift.joints.forEach((jd, n) => {
    const val = jd.value(f);
    const st = jd.status ? jd.status(val, f.phase) : 'pass';
    numberBadge(ctx, X + 10, y + 13, n + 1, statusColor(st), 10);
    ctx.fillStyle = COL.text; ctx.font = font(18); ctx.fillText(jd.label, X + 30, y + 19);
    ctx.fillStyle = statusColor(st); ctx.font = font(20, 700); ctx.textAlign = 'right';
    ctx.fillText(jd.fmt(val), X + IW, y + 19); ctx.textAlign = 'left';
    y += 27;
  });
  for (const ex of lift.extras) {
    const val = ex.value(f);
    const st = ex.status ? ex.status(val) : null;
    ctx.fillStyle = COL.purple; ctx.beginPath(); ctx.arc(X + 10, y + 13, 4, 0, 7); ctx.fill();
    ctx.fillStyle = COL.text; ctx.font = font(18); ctx.fillText(ex.label, X + 30, y + 19);
    ctx.fillStyle = st ? statusColor(st) : COL.white; ctx.font = font(20, 700); ctx.textAlign = 'right';
    ctx.fillText(ex.fmt(val), X + IW, y + 19); ctx.textAlign = 'left';
    y += 27;
  }
  y += 14;

  // Checks
  sectionHeader(ctx, X, y, IW, shown ? `Rep ${shown.n} checks` : 'Checks', 'scored');
  y += 10;
  let banner = null;
  if (shown) {
    for (const ch of shown.checks) {
      const done = i >= ch.when;
      const color = !done ? COL.wait : statusColor(ch.status);
      ctx.fillStyle = color; ctx.fillRect(X + 4, y + 7, 13, 13);
      ctx.fillStyle = done ? COL.text : COL.dim; ctx.font = font(17); ctx.fillText(ch.label, X + 28, y + 19);
      ctx.textAlign = 'right'; ctx.font = font(17, done ? 700 : 400);
      ctx.fillStyle = done ? (ch.status === 'pass' ? COL.pass : ch.status === 'na' ? COL.dim : color) : COL.dim;
      ctx.fillText(done ? ch.text : 'waiting', X + IW, y + 19); ctx.textAlign = 'left';
      y += 25;
      if (done && ch.status !== 'na') {
        if (!banner || rank(ch.status) > rank(banner.status) || (rank(ch.status) === rank(banner.status) && ch.when >= banner.when)) banner = ch;
      }
    }
  }
  // Banner
  const by = lay.H - 70;
  if (feat.viewWarning && (!banner || banner.status === 'pass')) banner = { status: 'warn', cue: feat.viewWarning };
  if (!reps.length) banner = { status: 'warn', cue: feat.viewWarning || 'No reps detected. Check the lift type and camera angle.' };
  if (banner) {
    ctx.fillStyle = statusColor(banner.status); ctx.fillRect(X, by, IW, 46);
    ctx.fillStyle = '#10121e'; ctx.font = font(18, 700);
    wrapText(ctx, banner.cue || '', X + 12, by + 20, IW - 24, 20, 2);
  }
}

function rank(s) { return s === 'fail' ? 3 : s === 'warn' ? 2 : s === 'pass' ? 1 : 0; }

function sectionHeader(ctx, X, y, IW, title, right) {
  ctx.fillStyle = COL.white; ctx.font = font(19, 700); ctx.fillText(title, X, y);
  ctx.fillStyle = COL.dim; ctx.font = font(15); ctx.textAlign = 'right'; ctx.fillText(right, X + IW, y); ctx.textAlign = 'left';
  ctx.fillStyle = COL.teal; ctx.fillRect(X, y + 6, 40, 3);
}

function wrapText(ctx, text, x, y, maxW, lh, maxLines) {
  const words = text.split(' ');
  let line = '', n = 0;
  for (const w of words) {
    const t = line ? line + ' ' + w : w;
    if (ctx.measureText(t).width > maxW && line) {
      ctx.fillText(line, x, y + n * lh); n++; line = w;
      if (n >= maxLines) return;
    } else line = t;
  }
  if (line && n < maxLines) ctx.fillText(line, x, y + n * lh);
}

export function drawChart(ctx, x, y, w, h, an, i) {
  const { feat, reps } = an;
  const F = feat.F;
  const n = F.length;
  const sv = F.map((f) => f.s);
  const fin = sv.filter(Number.isFinite);
  if (!fin.length) return;
  const mn = Math.min(...fin), mx = Math.max(...fin);
  const top = y + 10, ch = h * 0.7, sh = h * 0.22, sy = y + h;
  const X = (j) => x + (j / Math.max(1, n - 1)) * w;
  const Y = (v) => top + ch - ((v - mn) / Math.max(1e-6, mx - mn)) * ch;
  ctx.fillStyle = 'rgba(255,255,255,0.04)'; ctx.fillRect(x, y, w, h);
  // zero/top labels
  ctx.fillStyle = COL.dim; ctx.font = font(12);
  ctx.fillText(`${Math.round(mx - mn)} ${an.lift.chart.unit}`, x + 4, top + 10);
  const drawSeg = (a, b, stroke, fill) => {
    ctx.beginPath(); let started = false;
    for (let j = a; j <= b; j++) {
      if (!Number.isFinite(sv[j])) continue;
      if (!started) { ctx.moveTo(X(j), Y(sv[j])); started = true; } else ctx.lineTo(X(j), Y(sv[j]));
    }
    if (!started) return;
    ctx.strokeStyle = stroke; ctx.lineWidth = 2.5; ctx.stroke();
    ctx.lineTo(X(b), top + ch); ctx.lineTo(X(a), top + ch); ctx.closePath();
    ctx.fillStyle = fill; ctx.fill();
  };
  drawSeg(0, i, COL.teal, 'rgba(51,225,236,0.25)');
  if (i < n - 1) drawSeg(i, n - 1, 'rgba(255,255,255,0.3)', 'rgba(255,255,255,0.05)');
  // rep labels
  reps.forEach((r, k) => {
    ctx.fillStyle = i >= r.i0 ? COL.white : COL.dim; ctx.font = font(13, 700);
    ctx.fillText(String(k + 1), X(r.iP) - 3, top - 1);
    ctx.strokeStyle = 'rgba(255,255,255,0.12)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(X(r.i0), top); ctx.lineTo(X(r.i0), sy); ctx.stroke();
  });
  // speed strip
  const vmax = Math.max(0.5, ...F.map((f) => Math.abs(f.v || 0)));
  for (let j = 0; j <= i; j++) {
    const v = Math.abs(F[j].v || 0);
    if (v < 0.05) continue;
    const bh = (v / vmax) * sh;
    ctx.fillStyle = COL.fail; ctx.fillRect(X(j), sy - bh, Math.max(1, w / n), bh);
  }
  ctx.fillStyle = COL.dim; ctx.font = font(11); ctx.fillText('m/s', x + 2, sy - 2);
  // playhead
  ctx.strokeStyle = COL.white; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(X(i), y); ctx.lineTo(X(i), sy); ctx.stroke();
  if (Number.isFinite(sv[i])) { ctx.fillStyle = COL.teal; ctx.beginPath(); ctx.arc(X(i), Y(sv[i]), 6, 0, 7); ctx.fill(); ctx.strokeStyle = COL.white; ctx.stroke(); }
}

// Data for the on-screen (HTML) panel.
export function panelModel(an, i) {
  const { feat, lift, reps } = an;
  const F = feat.F, f = F[i] || F[F.length - 1];
  const k = f.rep, r = k >= 0 ? reps[k] : null, inRep = r && i >= r.i0;
  const shown = r || reps[0];
  const v = Number.isFinite(f.v) ? Math.abs(f.v) : 0, vs = v < 0.03 ? 0 : v;
  const pu = lift.id === 'pullup';
  const m = {
    title: an.title,
    score: r && inRep ? scoreOf(r.checks, i) : r ? null : an.overall,
    sub: `${lift.viewLabel || lift.view} view` + (reps.length ? `, rep ${Math.max(1, k + 1)} of ${reps.length}` : ', no reps found'),
    phases: lift.phases.map((p, n) => ({ label: p, on: inRep ? f.phase === n : n === 0 })),
    chips: reps.map((rr, rk) => ({ label: `rep ${rk + 1}`, active: rk === k && inRep, score: i >= rr.i1 ? rr.score : i >= rr.i0 ? scoreOf(rr.checks, i) : null })),
    speed: vs.toFixed(2), speedDir: vs ? ((f.v || 0) > 0 ? 'up' : 'down') : '',
    speedText: vs ? ((f.v || 0) > 0 ? (pu ? 'rising' : 'bar rising') : (pu ? 'lowering' : 'bar lowering')) : (pu ? 'still' : 'bar still'),
    speedLabel: pu ? 'body speed now' : 'bar speed now',
    repN: shown ? shown.n : null,
    numbers: shown ? shown.numbers.map((nm) => ({ label: nm.label, value: i >= whenIdx(shown, nm.when, lift) ? nm.value : '...' })) : [],
    live: lift.joints.map((jd, n) => { const val = jd.value(f); const st = jd.status ? jd.status(val, f.phase) : 'pass'; return { n: n + 1, label: jd.label, text: jd.fmt(val), status: st }; }),
    extras: lift.extras.map((ex) => { const val = ex.value(f); return { label: ex.label, text: ex.fmt(val), status: ex.status ? ex.status(val) : null }; }),
    checks: shown ? shown.checks.map((ch) => ({ label: ch.label, text: i >= ch.when ? ch.text : 'waiting', status: i >= ch.when ? ch.status : 'wait' })) : [],
    banner: null,
  };
  let banner = null;
  if (shown) for (const ch of shown.checks) {
    if (i >= ch.when && ch.status !== 'na') {
      if (!banner || rank(ch.status) > rank(banner.status) || (rank(ch.status) === rank(banner.status) && ch.when >= banner.when)) banner = ch;
    }
  }
  if (feat.viewWarning && (!banner || banner.status === 'pass')) banner = { status: 'warn', cue: feat.viewWarning };
  if (!reps.length) banner = { status: 'warn', cue: feat.viewWarning || 'No reps detected. Check the lift type and camera angle.' };
  m.banner = banner && { status: banner.status, cue: banner.cue };
  return m;
}
