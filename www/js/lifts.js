// Per-lift definitions: camera view, rep signal, live metrics, checks.
// Coordinates are cm with y up. Angles in degrees.
import { maxOf, minOf, median, rangeOf, distToLine } from './geom.js';

const r0 = (v) => (Number.isFinite(v) ? Math.round(v) : NaN);
const deg = (v) => (Number.isFinite(v) ? `${Math.round(v)}°` : '—');
const cm = (v, signed = false) => (Number.isFinite(v) ? `${signed && v > 0 ? '+' : ''}${Math.round(v)} cm` : '—');
const sec = (v) => (Number.isFinite(v) ? `${v.toFixed(1)} s` : '—');
const ms = (v) => (Number.isFinite(v) ? `${v.toFixed(2)} m/s` : '—');
const pct = (v) => (Number.isFinite(v) ? `${v > 0 ? '+' : ''}${Math.round(v * 100)}%` : '—');

// Larger is better / smaller is better graders.
const hi = (v, pass, warn) => (!Number.isFinite(v) ? 'na' : v >= pass ? 'pass' : v >= warn ? 'warn' : 'fail');
const lo = (v, pass, warn) => (!Number.isFinite(v) ? 'na' : v <= pass ? 'pass' : v <= warn ? 'warn' : 'fail');
const inRange = (v, a, b, wa, wb) => (!Number.isFinite(v) ? 'na' : v >= a && v <= b ? 'pass' : v >= wa && v <= wb ? 'warn' : 'fail');

function res(status, value, text, good, bad) {
  return { status, value, text, cue: status === 'pass' ? good : bad };
}

const commonNumbers = (r, extra = [], names = {}) => [
  ...extra,
  { label: 'Peak speed', value: ms(r.peakV), when: 'conEnd' },
  { label: names.avg || 'Avg speed (lift)', value: ms(r.avgV), when: 'conEnd' },
  { label: names.con || 'Lift time', value: sec(r.tCon), when: 'conEnd' },
  { label: names.ecc || 'Lowering time', value: sec(r.tEcc), when: 'eccEnd' },
  { label: 'Peak speed vs rep 1', value: r.n === 1 ? '—' : pct(r.speedVsFirst), when: 'conEnd' },
];

const lowering = (passS, warnS, weight = 8, w = { label: 'Lowering time', good: 'Controlled lowering', bad: 'Lower slower', unit: 'down' }) => ({
  id: 'lower', label: w.label, weight,
  when: (r, c) => (c.lift.concentricOut ? r.i1 : r.iF),
  eval: (r) => {
    const v = Math.round(r.tEcc * 10) / 10;
    return res(hi(v, passS, warnS), v, sec(v), `${w.good}, ${sec(v)}`, `${w.bad}: ${sec(v)} ${w.unit}, aim for ${passS}-${passS + 0.5} s`);
  },
});

export const LIFTS = {
  // ------------------------------------------------------------------
  press: {
    id: 'press', name: 'Overhead / push press', short: 'OVERHEAD PRESS', view: 'side',
    title: (v) => (v && v.push ? 'PUSH PRESS' : 'OVERHEAD PRESS'),
    setup: 'Side view, phone at about hip height, 3-4 m away. Keep your whole body in frame, feet included, with room above the bar at lockout.',
    phases: ['dip', 'press', 'lockout', 'lower'],
    concentricOut: true, minRom: 20,
    signal: (f) => f.bar.y - f.S.y,
    speedY: (f) => f.bar.y,
    chart: { label: 'Bar height vs shoulder', unit: 'cm' },
    variant: (reps, c) => {
      const dips = reps.map((r) => minOf(c.win(c.back(r.i0, 0.7), r.iF, (f) => f.knee)));
      const push = dips.filter((d) => d < 160).length > reps.length / 2;
      return { push, dips };
    },
    joints: [
      { label: 'Elbow', at: (f) => f.E, value: (f) => f.elbow, fmt: deg, status: (v, ph) => (ph === 2 ? hi(v, 170, 160) : 'pass') },
      { label: 'Torso lean', at: (f) => midOf(f.S, f.H), value: (f) => f.torso, fmt: deg, status: (v) => lo(Math.abs(v), 6, 12) },
      { label: 'Hip', at: (f) => f.H, value: (f) => f.hip, fmt: deg },
      { label: 'Knee', at: (f) => f.K, value: (f) => f.knee, fmt: deg },
    ],
    extras: [
      { label: 'Forearm from vertical', value: (f) => f.forearmV, fmt: deg },
      { label: 'Bar ahead of midfoot', value: (f) => f.barAhead, fmt: (v) => cm(v, true) },
      { label: 'Bar vs shoulder', value: (f) => f.barVsShoulder, fmt: (v) => cm(v, true) },
    ],
    guides: (f) => (f.mf ? [{ type: 'vline', x: f.mf.x, label: 'midfoot' }] : []),
    numbers: (r, c, v) => commonNumbers(r, v && v.push ? [{ label: 'Dip depth, knee', value: deg(v.dips[r.n - 1]), when: 'i0' }] : []),
    checks: [
      {
        id: 'dipTorso', label: 'Torso vertical in the dip', weight: 8, when: 'i0',
        eval: (r, c, v) => {
          if (!v.push) return { status: 'na', text: 'strict', label: 'Torso vertical in the dip' };
          const a = c.back(r.i0, 0.7);
          const base = c.F[a].torso;
          const d = maxOf(c.win(a, r.i0, (f) => Math.abs(f.torso - base)));
          return res(lo(d, 4, 8), d, deg(d), 'Torso stayed upright in the dip', `Dip straight down, torso tipped ${deg(d)}`);
        },
      },
      {
        id: 'dipDepth', label: 'Dip depth, knee', weight: 4, when: 'i0',
        eval: (r, c, v) => {
          const k = v.dips[r.n - 1];
          if (!v.push) return { ...res(hi(k, 165, 155), k, deg(k), 'Knees locked: strict press', `Knees bent to ${deg(k)}: keep legs locked for a strict press`), label: 'Knees locked (strict)' };
          return res(inRange(k, 110, 160, 95, 165), k, deg(k), 'Dip depth in range', k < 110 ? `Dip is deep (${deg(k)}): keep it short and quick` : `Dip a little deeper (${deg(k)})`);
        },
      },
      {
        id: 'lockout', label: 'Elbow lockout', weight: 10, when: 'iP',
        eval: (r, c) => {
          const e = maxOf(c.win(c.back(r.iF, 0.1), r.iL, (f) => f.elbow));
          return res(hi(e, 170, 160), e, deg(e), 'Full lockout', `Lock the elbows out fully, ${deg(e)} at the top`);
        },
      },
      {
        id: 'armVert', label: 'Arm vertical at the top', weight: 5, when: 'iP',
        eval: (r, c) => { const a = c.F[r.iP].armV; return res(lo(a, 8, 15), a, deg(a), 'Arm finished vertical', `Finish with the arm vertical (${deg(a)} off)`); },
      },
      {
        id: 'midfoot', label: 'Bar over midfoot at the top', weight: 6, when: 'iP',
        eval: (r, c) => { const d = c.F[r.iP].barAhead; return res(lo(Math.abs(d), 5, 10), d, cm(d, true), 'Bar finished over midfoot', d > 0 ? `Bar ended ${cm(d)} in front of midfoot: push your head through` : `Bar ended ${cm(-d)} behind midfoot`); },
      },
      {
        id: 'leanBack', label: 'Lean-back at the top', weight: 6, when: 'iP',
        eval: (r, c) => {
          const base = median(c.win(c.back(r.i0, 0.8), c.back(r.i0, 0.5), (f) => f.torso));
          const b = Number.isFinite(base) ? base : c.F[r.i0].torso;
          const d = Math.max(0, b - c.F[r.iP].torso);
          return res(lo(d, 5, 10), d, deg(d), 'No lean-back at the top', `Squeeze glutes: leaned back ${deg(d)} at the top`);
        },
      },
      {
        id: 'rack', label: 'Forearm vertical in the rack', weight: 3, when: 'i0',
        eval: (r, c) => { const a = median(c.win(c.back(r.i0, 0.4), r.i0, (f) => f.forearmV)); return res(lo(a, 15, 25), a, deg(a), 'Forearms stacked in the rack', `Stack wrists over elbows in the rack (${deg(a)} off)`); },
      },
      lowering(1.5, 1.0, 8),
    ],
  },

  // ------------------------------------------------------------------
  bench: {
    id: 'bench', name: 'Bench press', short: 'BENCH PRESS', view: 'side', dirFrom: 'head',
    setup: 'Side view, phone at bench height, 2-3 m away, level with your chest. Get the bar, your arms and your hips in frame.',
    phases: ['lockout', 'lower', 'chest', 'press'],
    concentricOut: false, minRom: 15,
    signal: (f) => -f.bar.y,
    speedY: (f) => f.bar.y,
    chart: { label: 'Bar depth', unit: 'cm' },
    joints: [
      { label: 'Elbow', at: (f) => f.E, value: (f) => f.elbow, fmt: deg },
      { label: 'Forearm', at: (f) => midOf(f.E, f.W), value: (f) => f.forearmV, fmt: deg, status: (v, ph) => (ph === 2 ? lo(v, 12, 20) : 'pass') },
      { label: 'Hip', at: (f) => f.H, value: (f) => f.hip, fmt: deg },
    ],
    extras: [
      { label: 'Bar above shoulder', value: (f) => f.barVsShoulder, fmt: (v) => cm(v, true) },
      { label: 'Bar toward hips', value: (f) => (f.S.x - f.bar.x) * f.dir, fmt: (v) => cm(v, true) },
    ],
    guides: (f) => (f.S ? [{ type: 'vline', x: f.S.x, label: 'shoulder' }] : []),
    numbers: (r) => commonNumbers(r, [{ label: 'Bar travel', value: cm(r.romCm), when: 'iP' }]),
    checks: [
      lowering(1.0, 0.6, 8),
      {
        id: 'depth', label: 'Bar to chest', weight: 10, when: 'iP',
        eval: (r, c) => { const d = c.F[r.iP].barVsShoulder; return res(lo(d, 16, 24), d, cm(d, true), 'Bar reached the chest', `Bring the bar all the way to your chest (${cm(d)} above shoulder)`); },
      },
      {
        id: 'touch', label: 'Touch point on lower chest', weight: 5, when: 'iP',
        eval: (r, c) => { const f = c.F[r.iP]; const d = (f.S.x - f.bar.x) * f.dir; return res(inRange(d, 2, 18, -3, 24), d, cm(d, true), 'Bar touched the lower chest', d < 2 ? 'Touch lower on the chest, not at the neck' : 'Touch a bit higher, under the nipples'); },
      },
      {
        id: 'forearm', label: 'Forearm vertical at the bottom', weight: 5, when: 'iP',
        eval: (r, c) => { const a = c.F[r.iP].forearmV; return res(lo(a, 12, 20), a, deg(a), 'Wrists stacked over elbows', `Stack wrists over elbows at the bottom (${deg(a)} off)`); },
      },
      {
        id: 'hips', label: 'Hips stay on the bench', weight: 8, when: 'i1',
        eval: (r, c) => { const h0 = c.F[r.i0].H.y; const d = maxOf(c.win(r.iP, r.i1, (f) => f.H.y - h0)); return res(lo(d, 2.5, 5), d, cm(d, true), 'Hips stayed down', `Keep your hips on the bench (rose ${cm(d)})`); },
      },
      {
        id: 'lockout', label: 'Elbow lockout', weight: 8, when: 'i1',
        eval: (r, c) => { const e = maxOf(c.win(r.iL, c.fwd(r.i1, 0.4), (f) => f.elbow)); return res(hi(e, 165, 155), e, deg(e), 'Full lockout', `Finish each rep with locked elbows (${deg(e)})`); },
      },
      {
        id: 'overShoulder', label: 'Bar over shoulders at lockout', weight: 5, when: 'i1',
        eval: (r, c) => { const f = c.F[r.i1]; const d = (f.S.x - f.bar.x) * f.dir; return res(lo(Math.abs(d), 6, 12), d, cm(d, true), 'Bar finished over the shoulders', `Press back toward the rack: bar ${cm(Math.abs(d))} off the shoulders`); },
      },
    ],
  },

  // ------------------------------------------------------------------
  curl: {
    id: 'curl', name: 'Standing EZ-bar curl', short: 'EZ-BAR CURL', view: 'side',
    setup: 'Side view, phone at about chest height, 2-3 m away. Keep head to knees in frame (feet too, if you can).',
    phases: ['bottom', 'curl', 'squeeze', 'lower'],
    concentricOut: true, minRom: 40,
    signal: (f) => 180 - f.elbow,
    speedY: (f) => f.bar.y,
    chart: { label: 'Elbow bend', unit: '°' },
    joints: [
      { label: 'Elbow', at: (f) => f.E, value: (f) => f.elbow, fmt: deg },
      { label: 'Upper arm', at: (f) => midOf(f.S, f.E), value: (f) => f.upperArm, fmt: deg, status: (v) => lo(Math.abs(v), 15, 25) },
      { label: 'Torso lean', at: (f) => midOf(f.S, f.H), value: (f) => f.torso, fmt: deg },
      { label: 'Knee', at: (f) => f.K, value: (f) => f.knee, fmt: deg, status: (v) => hi(v, 165, 155) },
    ],
    extras: [{ label: 'Bar height vs hip', value: (f) => f.bar.y - f.H.y, fmt: (v) => cm(v, true) }],
    guides: (f) => (f.S ? [{ type: 'vline', x: f.S.x, label: 'elbows here' }] : []),
    numbers: (r, c) => commonNumbers(r, [{ label: 'Elbow range', value: deg(c.F[r.i0].elbow - c.F[r.iP].elbow), when: 'iP' }]),
    checks: [
      {
        id: 'ext', label: 'Full extension at the bottom', weight: 8, when: 'i0',
        eval: (r, c) => { const e = maxOf(c.win(c.back(r.i0, 0.4), r.i0, (f) => f.elbow)); return res(hi(e, 150, 135), e, deg(e), 'Full stretch at the bottom', `Straighten the arms fully at the bottom (${deg(e)})`); },
      },
      {
        id: 'top', label: 'Full curl at the top', weight: 7, when: 'iP',
        eval: (r, c) => { const e = c.F[r.iP].elbow; return res(lo(e, 55, 70), e, deg(e), 'Full squeeze at the top', `Curl higher: elbow only reached ${deg(e)}`); },
      },
      {
        id: 'elbows', label: 'Elbows pinned to sides', weight: 8, when: 'iP',
        eval: (r, c) => { const a = maxOf(c.win(r.i0, r.iP, (f) => Math.abs(f.upperArm))); return res(lo(a, 15, 25), a, deg(a), 'Elbows stayed pinned', `Keep the elbows at your sides: they drifted ${deg(a)}`); },
      },
      {
        id: 'swing', label: 'No body swing', weight: 10, when: 'iP',
        eval: (r, c) => { const d = rangeOf(c.win(c.back(r.i0, 0.2), r.iP, (f) => f.torso)); return res(lo(d, 5, 10), d, deg(d), 'No swing', `Stop the swing: torso rocked ${deg(d)}`); },
      },
      {
        id: 'knees', label: 'No knee kick', weight: 4, when: 'iP',
        eval: (r, c) => { const k = minOf(c.win(r.i0, r.iP, (f) => f.knee)); return res(hi(k, 165, 155), k, deg(k), 'Legs stayed still', `Don't dip the knees to start the curl (${deg(k)})`); },
      },
      lowering(1.5, 1.0, 8),
    ],
  },

  // ------------------------------------------------------------------
  row: {
    id: 'row', name: 'Bent-over barbell row', short: 'BARBELL ROW', view: 'side',
    setup: 'Side view, phone at about hip height, 3 m away. Get your full body in frame, including the bar at the bottom.',
    phases: ['hang', 'pull', 'squeeze', 'lower'],
    concentricOut: true, minRom: 15,
    signal: (f) => f.bar.y,
    speedY: (f) => f.bar.y,
    chart: { label: 'Bar height', unit: 'cm' },
    joints: [
      { label: 'Elbow', at: (f) => f.E, value: (f) => f.elbow, fmt: deg },
      { label: 'Torso lean', at: (f) => midOf(f.S, f.H), value: (f) => f.torso, fmt: deg, status: (v) => hi(v, 35, 25) },
      { label: 'Knee', at: (f) => f.K, value: (f) => f.knee, fmt: deg },
      { label: 'Hip', at: (f) => f.H, value: (f) => f.hip, fmt: deg },
    ],
    extras: [
      { label: 'Bar to torso', value: (f) => Math.abs(distToLine(f.bar, f.S, f.H)), fmt: (v) => cm(v) },
      { label: 'Bar ahead of midfoot', value: (f) => f.barAhead, fmt: (v) => cm(v, true) },
    ],
    guides: (f) => (f.mf ? [{ type: 'vline', x: f.mf.x, label: 'midfoot' }] : []),
    numbers: (r) => commonNumbers(r, [{ label: 'Bar travel', value: cm(r.romCm), when: 'iP' }]),
    checks: [
      {
        id: 'hinge', label: 'Hinge angle', weight: 8, when: 'i0',
        eval: (r, c) => { const a = median(c.win(r.i0, r.i1, (f) => f.torso)); return res(hi(a, 35, 25), a, `${deg(a)} fwd`, 'Good bent-over position', `Hinge further over: torso only ${deg(a)} from upright`); },
      },
      {
        id: 'steady', label: 'Torso steady (no heave)', weight: 10, when: 'iP',
        eval: (r, c) => { const d = rangeOf(c.win(r.i0, r.iP, (f) => f.torso)); return res(lo(d, 8, 15), d, deg(d), 'Torso stayed still', `Hold your back angle: torso moved ${deg(d)} during the pull`); },
      },
      {
        id: 'toBody', label: 'Bar to body', weight: 8, when: 'iP',
        eval: (r, c) => { const f = c.F[r.iP]; const d = Math.abs(distToLine(f.bar, f.S, f.H)); return res(lo(d, 7, 14), d, cm(d), 'Bar reached the torso', `Pull all the way to your stomach (${cm(d)} short)`); },
      },
      {
        id: 'stretch', label: 'Full stretch at the bottom', weight: 6, when: 'i0',
        eval: (r, c) => { const e = maxOf(c.win(c.back(r.i0, 0.4), r.i0, (f) => f.elbow)); return res(hi(e, 150, 135), e, deg(e), 'Full stretch at the bottom', `Let the arms straighten at the bottom (${deg(e)})`); },
      },
      {
        id: 'knees', label: 'Knees soft', weight: 3, when: 'i0',
        eval: (r, c) => { const k = median(c.win(r.i0, r.i1, (f) => f.knee)); return res(inRange(k, 130, 172, 115, 178), k, deg(k), 'Knees soft and steady', k > 172 ? 'Unlock the knees slightly' : `Knees too bent (${deg(k)}): hinge from the hips`); },
      },
      lowering(1.0, 0.6, 6),
    ],
  },

  // ------------------------------------------------------------------
  cablerow: {
    id: 'cablerow', name: 'Seated cable row', short: 'SEATED CABLE ROW', view: 'side',
    setup: 'Side view, phone at about seat height, 2-3 m away and square to the machine. Get the handle at full stretch, your torso and your legs in frame.',
    phases: ['stretch', 'pull', 'squeeze', 'return'],
    concentricOut: true, minRom: 15,
    // Handle distance in front of the hips; pulling in makes the signal rise.
    signal: (f) => -(f.bar.x - f.H.x) * f.dir,
    speedY: (f) => f.bar.x * f.dir, // horizontal handle travel (+ = away from body)
    speedWords: { label: 'handle speed now', up: 'returning', down: 'pulling', still: 'handle still', noArrows: true },
    chart: { label: 'Handle pulled in', unit: 'cm' },
    joints: [
      { label: 'Elbow', at: (f) => f.E, value: (f) => f.elbow, fmt: deg },
      { label: 'Torso lean', at: (f) => midOf(f.S, f.H), value: (f) => f.torso, fmt: deg, status: (v) => (v < -15 ? (v < -25 ? 'fail' : 'warn') : 'pass') },
      { label: 'Knee', at: (f) => f.K, value: (f) => f.knee, fmt: deg },
      { label: 'Hip', at: (f) => f.H, value: (f) => f.hip, fmt: deg },
    ],
    extras: [
      { label: 'Handle to torso', value: (f) => Math.abs(distToLine(f.bar, f.S, f.H)), fmt: (v) => cm(v) },
      { label: 'Elbow behind shoulder', value: (f) => (f.S && f.E ? (f.S.x - f.E.x) * f.dir : NaN), fmt: (v) => cm(v, true) },
    ],
    guides: (f) => (f.H ? [{ type: 'vline', x: f.H.x, label: 'hips' }] : []),
    numbers: (r) => commonNumbers(r, [{ label: 'Handle travel', value: cm(r.romCm), when: 'iP' }], { avg: 'Avg speed (pull)', con: 'Pull time', ecc: 'Return time' }),
    checks: [
      {
        id: 'toBody', label: 'Handle to stomach', weight: 8, when: 'iP',
        eval: (r, c) => { const f = c.F[r.iP]; const d = Math.abs(distToLine(f.bar, f.S, f.H)); return res(lo(d, 8, 14), d, cm(d), 'Handle reached your stomach', `Pull all the way to your stomach (${cm(d)} short)`); },
      },
      {
        id: 'elbows', label: 'Elbows drive back', weight: 6, when: 'iP',
        eval: (r, c) => { const f = c.F[r.iP]; const d = (f.S.x - f.E.x) * f.dir; return res(hi(d, 5, 0), d, cm(d, true), 'Elbows finished behind the body', `Drive the elbows back past your torso (${cm(d, true)})`); },
      },
      {
        id: 'upright', label: 'Torso upright at the finish', weight: 8, when: 'iP',
        eval: (r, c) => { const d = Math.max(0, -c.F[r.iP].torso); return res(lo(d, 15, 25), d, `${deg(d)} back`, 'Sat tall at the finish', `Don't lean back to finish the pull (${deg(d)} back)`); },
      },
      {
        id: 'rock', label: 'No rocking', weight: 10, when: 'iP',
        eval: (r, c) => { const d = rangeOf(c.win(r.i0, r.iP, (f) => f.torso)); return res(lo(d, 12, 20), d, deg(d), 'Torso stayed still', `Stop swinging: torso moved ${deg(d)} during the pull`); },
      },
      {
        id: 'legs', label: 'Legs still (no leg drive)', weight: 5, when: 'iP',
        eval: (r, c) => { const d = rangeOf(c.win(r.i0, r.iP, (f) => f.knee)); return res(lo(d, 15, 25), d, `${deg(d)} change`, 'Legs stayed still', `Keep the legs still: knees moved ${deg(d)}`); },
      },
      {
        id: 'stretch', label: 'Full stretch', weight: 6, when: 'i0',
        eval: (r, c) => { const e = maxOf(c.win(c.back(r.i0, 0.4), r.i0, (f) => f.elbow)); return res(hi(e, 155, 140), e, deg(e), 'Full stretch at the front', `Let the arms straighten at the front (${deg(e)})`); },
      },
      lowering(1.2, 0.7, 6, { label: 'Return time', good: 'Controlled return', bad: 'Return slower', unit: 'back' }),
    ],
  },

  // ------------------------------------------------------------------
  pulldown: {
    id: 'pulldown', name: 'Lat pulldown (machine)', short: 'LAT PULLDOWN', view: 'side',
    setup: 'Side view, phone at about shoulder height when seated, 2-3 m away. Keep the bar at full stretch and your hips in frame.',
    phases: ['stretch', 'pull', 'squeeze', 'return'],
    concentricOut: true, minRom: 20,
    signal: (f) => -f.bar.y,
    speedY: (f) => f.bar.y,
    chart: { label: 'Bar pulled down', unit: 'cm' },
    joints: [
      { label: 'Elbow', at: (f) => f.E, value: (f) => f.elbow, fmt: deg },
      { label: 'Torso lean', at: (f) => midOf(f.S, f.H), value: (f) => f.torso, fmt: deg, status: (v) => lo(-v, 20, 30) },
    ],
    extras: [{ label: 'Bar above shoulder', value: (f) => f.barVsShoulder, fmt: (v) => cm(v, true) }],
    guides: (f) => (f.S ? [{ type: 'hline', y: f.S.y + 14, label: 'upper chest' }] : []),
    numbers: (r) => commonNumbers(r, [{ label: 'Bar travel', value: cm(r.romCm), when: 'iP' }]),
    checks: [
      {
        id: 'depth', label: 'Pull to upper chest', weight: 10, when: 'iP',
        eval: (r, c) => { const d = c.F[r.iP].barVsShoulder; return res(lo(d, 14, 24), d, cm(d, true), 'Bar reached the upper chest', `Pull lower, to the upper chest (${cm(d)} above shoulder)`); },
      },
      {
        id: 'stretch', label: 'Full stretch at the top', weight: 8, when: 'i0',
        eval: (r, c) => { const e = maxOf(c.win(c.back(r.i0, 0.4), r.i0, (f) => f.elbow)); return res(hi(e, 160, 145), e, deg(e), 'Full stretch at the top', `Let the arms straighten at the top (${deg(e)})`); },
      },
      {
        id: 'lean', label: 'Lean-back', weight: 6, when: 'iP',
        eval: (r, c) => { const d = -c.F[r.iP].torso; return res(lo(d, 20, 30), d, deg(d), 'Lean-back under control', `Sit taller: leaned back ${deg(d)}`); },
      },
      {
        id: 'rock', label: 'No rocking', weight: 8, when: 'iP',
        eval: (r, c) => { const d = rangeOf(c.win(r.i0, r.iP, (f) => f.torso)); return res(lo(d, 10, 18), d, deg(d), 'Torso stayed still', `Stop rocking: torso moved ${deg(d)} to start the pull`); },
      },
      lowering(1.2, 0.7, 6),
    ],
  },

  // ------------------------------------------------------------------
  pullup: {
    id: 'pullup', name: 'Pull-up', short: 'PULL-UP', view: 'front', viewLabel: 'back',
    setup: 'Film from behind (front works too), phone at chest height, 3-4 m back. Get the bar, your head and your whole body in frame at the bottom of the hang.',
    phases: ['hang', 'pull', 'top', 'lower'],
    concentricOut: true, minRom: 15,
    signal: (f) => f.S.y - f.bar.y,
    speedY: (f) => f.S.y,
    speedWords: { label: 'body speed now', up: 'rising', down: 'lowering', still: 'still' },
    chart: { label: 'Body height', unit: 'cm' },
    joints: [
      { label: 'Elbow (screen left)', at: (f) => f.SL && f.SL.E, value: (f) => f.elbowSL, fmt: deg },
      { label: 'Elbow (screen right)', at: (f) => f.SR && f.SR.E, value: (f) => f.elbowSR, fmt: deg },
      { label: 'Head vs bar', at: (f) => f.head, value: (f) => (f.head ? f.head.y - f.bar.y : NaN), fmt: (v) => cm(v, true), status: (v, ph) => (ph === 2 ? hi(v, 6, 0) : 'pass') },
    ],
    extras: [{ label: 'Shoulder tilt', value: (f) => (f.L.S && f.R.S ? Math.abs(f.L.S.y - f.R.S.y) : NaN), fmt: (v) => cm(v) }],
    guides: (f) => (f.bar ? [{ type: 'hline', y: f.bar.y + 6, label: 'chin over' }] : []),
    numbers: (r) => commonNumbers(r, [{ label: 'Body travel', value: cm(r.romCm), when: 'iP' }]),
    checks: [
      {
        id: 'chin', label: 'Chin over the bar', weight: 12, when: 'iP',
        // head reference (ears/nose) sits ~7 cm above the chin; the hand point sits ~3 cm under the bar
        eval: (r, c) => { const f = c.F[r.iP]; const d = f.head.y - f.bar.y; return res(hi(d, 6, 0), d, cm(d, true), 'Chin cleared the bar', `Pull higher: chin didn't clear the bar`); },
      },
      {
        id: 'hang', label: 'Full hang at the bottom', weight: 8, when: 'i0',
        eval: (r, c) => { const e = maxOf(c.win(c.back(r.i0, 0.5), r.i0, (f) => Math.min(f.elbowL, f.elbowR))); return res(hi(e, 155, 140), e, deg(e), 'Full dead hang', `Go all the way down to straight arms (${deg(e)})`); },
      },
      {
        id: 'even', label: 'Even pull, left vs right', weight: 6, when: 'iP',
        eval: (r, c) => { const d = maxOf(c.win(r.i0, r.iP, (f) => Math.abs(f.L.S.y - f.R.S.y))); return res(lo(d, 3, 6), d, cm(d), 'Even pull on both sides', `Pull evenly: shoulders tilted ${cm(d)}`); },
      },
      {
        id: 'kip', label: 'Legs quiet (no kip)', weight: 8, when: 'iP',
        eval: (r, c) => { const d = rangeOf(c.win(r.i0, r.iP, (f) => (f.A && f.H ? f.H.y - f.A.y : NaN))); return res(lo(d, 8, 15), d, cm(d), 'No kipping', `Keep the legs still: they swung ${cm(d)}`); },
      },
      lowering(1.0, 0.6, 6),
    ],
  },

  // ------------------------------------------------------------------
  rdl: {
    id: 'rdl', name: 'Romanian deadlift', short: 'ROMANIAN DEADLIFT', view: 'side',
    setup: 'Side view, phone at about knee-to-hip height, 3 m away. Keep your whole body in frame, feet and the bar included.',
    phases: ['lockout', 'hinge', 'stretch', 'stand'],
    concentricOut: false, minRom: 25,
    signal: (f) => f.torso,
    speedY: (f) => f.bar.y,
    chart: { label: 'Hip hinge', unit: '°' },
    joints: [
      { label: 'Hip', at: (f) => f.H, value: (f) => f.hip, fmt: deg },
      { label: 'Torso lean', at: (f) => midOf(f.S, f.H), value: (f) => f.torso, fmt: deg },
      { label: 'Knee', at: (f) => f.K, value: (f) => f.knee, fmt: deg, status: (v) => hi(v, 130, 120) },
    ],
    extras: [
      { label: 'Bar ahead of midfoot', value: (f) => f.barAhead, fmt: (v) => cm(v, true), status: (v) => lo(Math.abs(v), 8, 14) },
      { label: 'Bar to shin line', value: (f) => (f.K && f.A ? Math.abs(distToLine(f.bar, f.K, f.A)) : NaN), fmt: (v) => cm(v) },
    ],
    guides: (f) => (f.mf ? [{ type: 'vline', x: f.mf.x, label: 'midfoot' }] : []),
    numbers: (r, c) => commonNumbers(r, [{ label: 'Bar travel', value: cm(r.romCm), when: 'iP' }]),
    checks: [
      lowering(1.5, 1.0, 6),
      {
        id: 'depth', label: 'Hinge depth', weight: 6, when: 'iP',
        eval: (r, c) => { const a = c.F[r.iP].torso; return res(hi(a, 60, 45), a, `${deg(a)} fwd`, 'Good hinge depth', `Push the hips back further (torso ${deg(a)} from upright)`); },
      },
      {
        id: 'knees', label: 'Knees soft and fixed', weight: 8, when: 'iP',
        eval: (r, c) => {
          const ks = c.win(r.i0, r.iP, (f) => f.knee);
          const d = rangeOf(ks), kmin = minOf(ks);
          const st = kmin < 120 ? 'fail' : kmin < 130 ? 'warn' : lo(d, 15, 25);
          return res(st, d, `${deg(d)} change`, 'Knees stayed soft and fixed', kmin < 130 ? `Too much knee bend (${deg(kmin)}): it's turning into a squat` : `Keep the knee angle fixed (changed ${deg(d)})`);
        },
      },
      {
        id: 'close', label: 'Bar close to the legs', weight: 8, when: 'iP',
        eval: (r, c) => { const f = c.F[r.iP]; const d = Math.abs(distToLine(f.bar, f.K, f.A)); return res(lo(d, 8, 14), d, cm(d), 'Bar stayed close to the legs', `Drag the bar down your legs (${cm(d)} away)`); },
      },
      {
        id: 'midfoot', label: 'Bar over midfoot', weight: 8, when: 'iP',
        eval: (r, c) => { const d = maxOf(c.win(r.i0, r.iP, (f) => Math.abs(f.barAhead))); return res(lo(d, 8, 14), d, cm(d), 'Bar stayed over midfoot', `Keep the bar over midfoot (drifted ${cm(d)})`); },
      },
      {
        id: 'lockout', label: 'Hips locked out at the top', weight: 6, when: 'i1',
        eval: (r, c) => { const h = maxOf(c.win(r.i1, c.fwd(r.i1, 0.5), (f) => f.hip)); return res(hi(h, 170, 160), h, deg(h), 'Full hip lockout', `Stand all the way up (hip ${deg(h)})`); },
      },
      {
        id: 'leanBack', label: 'No lean-back at the top', weight: 5, when: 'i1',
        eval: (r, c) => { const d = Math.max(0, -minOf(c.win(r.i1, c.fwd(r.i1, 0.5), (f) => f.torso))); return res(lo(d, 5, 10), d, deg(d), 'No hyperextension', `Don't lean back at the top (${deg(d)})`); },
      },
    ],
  },
};

function midOf(a, b) { return a && b ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } : a || b; }

export const LIFT_ORDER = ['bench', 'press', 'curl', 'row', 'cablerow', 'pulldown', 'pullup', 'rdl'];
export { deg, cm, sec, ms, r0 };
