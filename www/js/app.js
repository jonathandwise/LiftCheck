// LiftCheck app controller.
import { LIFTS, LIFT_ORDER } from './lifts.js';
import { analyze } from './analysis.js';
import { Pose, analyzeVideo, fixDuration } from './pose.js';
import { drawFrame, layout, panelModel, drawChart } from './render.js';
import { LiveCam } from './live.js';
import * as store from './store.js';

const $ = (id) => document.getElementById(id);
const Cap = window.Capacitor;
const Plugins = (Cap && Cap.Plugins) || {};
const isNative = !!(Cap && Cap.isNativePlatform && Cap.isNativePlatform());
const APP_VERSION = window.APP_VERSION || 'dev';
const REPO = 'jonathandwise/LiftCheck';

let settings = store.loadSettings();
let current = null; // { id, raw, an, videoUrl, blob, liftId }
let live = null;

// ---------------- navigation ----------------
const stack = ['home'];
function show(id, push = true) {
  document.querySelectorAll('.screen').forEach((s) => s.classList.toggle('active', s.id === id));
  if (push && stack[stack.length - 1] !== id) stack.push(id);
}
function back() {
  if (!$('updModal').classList.contains('hidden')) { if (!updating) $('updLater').click(); return; }
  if (!$('menu').classList.contains('hidden') || !$('liftSheet').classList.contains('hidden')) { closeSheets(); return; }
  const top = stack[stack.length - 1];
  if (top === 'home') { Plugins.App && Plugins.App.exitApp && Plugins.App.exitApp(); return; }
  if (top === 'camera') closeCamera();
  if (top === 'results') stopPlayback();
  if (top === 'processing') { if (procAbort) procAbort.cancelled = true; }
  stack.pop();
  const to = stack[stack.length - 1] || 'home';
  show(to, false);
  if (to === 'home') renderHistory();
  maybeShowUpdate();
}
if (Plugins.App) Plugins.App.addListener('backButton', back);

function toast(msg, ms = 2600) {
  const t = $('toast'); t.textContent = msg; t.classList.remove('hidden');
  clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.add('hidden'), ms);
}

// ---------------- home ----------------
function renderLifts() {
  const g = $('liftGrid'); g.innerHTML = '';
  for (const id of LIFT_ORDER) {
    const l = LIFTS[id];
    const b = document.createElement('button');
    b.className = 'lift' + (settings.lift === id ? ' on' : '');
    b.innerHTML = `<b>${l.name}</b><small>film from ${l.viewLabel === 'back' ? 'behind' : l.view === 'side' ? 'the side' : 'the front'}</small>`;
    b.onclick = () => { settings.lift = id; store.saveSettings(settings); renderLifts(); };
    g.appendChild(b);
  }
  $('setupTip').innerHTML = `<b>Camera setup:</b> ${LIFTS[settings.lift].setup}`;
}

async function renderHistory() {
  const h = $('history');
  let list = [];
  try { list = await store.listSessions(); } catch (e) { console.warn(e); }
  if (!list.length) { h.innerHTML = '<div class="empty">Your analyzed sets will show up here.</div>'; return; }
  h.innerHTML = '';
  for (const s of list) {
    const b = document.createElement('button');
    b.className = 'hitem';
    const d = new Date(s.created);
    const col = s.overall == null ? 'var(--dim)' : s.overall >= 90 ? 'var(--lime)' : s.overall >= 75 ? 'var(--amber)' : 'var(--mag)';
    b.innerHTML = `<div class="score" style="color:${col}">${s.overall ?? '–'}</div><div class="meta"><b>${s.title || LIFTS[s.liftId].short}</b><span>${s.reps} rep${s.reps === 1 ? '' : 's'} · ${d.toLocaleDateString()} ${d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</span></div><div class="dim">›</div>`;
    b.onclick = () => openSession(s.id);
    h.appendChild(b);
  }
}

$('btnRecord').onclick = openCamera;
$('fileInput').onchange = async (e) => {
  const file = e.target.files && e.target.files[0];
  e.target.value = '';
  if (file) processVideo(file, settings.lift);
};
$('btnSettings').onclick = () => { fillSettings(); show('settings'); };

// ---------------- camera ----------------
let countdownTimer = null;
async function openCamera() {
  show('camera');
  const lift = LIFTS[settings.lift];
  $('camLift').textContent = lift.short;
  $('camHint').textContent = lift.setup.split('.')[0];
  $('camReps').querySelector('.n').textContent = '0';
  $('camStats').innerHTML = '';
  setCountdownUI();
  try { await navigator.wakeLock?.request('screen').then((l) => (openCamera.lock = l)); } catch (e) {}
  live = new LiveCam($('camVideo'), $('camCanvas'), {
    liftId: settings.lift, model: settings.liveModel, height: settings.height, delegate: settings.delegate,
    onStats: (list) => {
      $('camStats').innerHTML = list ? list.map((s) => `<div><span>${s.label}</span><b>${s.value}</b></div>`).join('') : '<div><span>Step into frame</span></div>';
    },
    onReps: (n) => ($('camReps').querySelector('.n').textContent = n),
    onNewRep: () => settings.beep && beep(1320, 0.08),
    onError: (m) => toast(m, 5000),
  });
  try { await live.start(); }
  catch (e) {
    console.error(e);
    toast('Camera unavailable: ' + (e.message || e.name), 5000);
    back();
  }
}

function closeCamera() {
  clearInterval(countdownTimer); $('countdown').classList.add('hidden');
  $('recBtn').classList.remove('on');
  if (live) { live.dispose(); live = null; }
  try { openCamera.lock && openCamera.lock.release(); } catch (e) {}
}

function setCountdownUI() {
  document.querySelectorAll('#cdSeg button').forEach((b) => {
    b.classList.toggle('on', +b.dataset.cd === settings.countdown);
    b.onclick = () => { settings.countdown = +b.dataset.cd; store.saveSettings(settings); setCountdownUI(); };
  });
  $('recTime').textContent = 'delay';
}

$('camBack').onclick = back;
$('camFlip').onclick = () => live && live.flip().catch((e) => toast(e.message));
let recTimer = null;
$('recBtn').onclick = async () => {
  if (!live) return;
  if (live.rec) {
    // stop
    clearInterval(recTimer);
    $('recBtn').classList.remove('on');
    const blob = await live.stopRecording();
    closeCamera();
    stack.pop();
    if (blob && blob.size > 1000) processVideo(blob, settings.lift, true);
    else { show('home', false); toast('Recording was empty'); }
    return;
  }
  if (countdownTimer) { clearInterval(countdownTimer); countdownTimer = null; $('countdown').classList.add('hidden'); return; }
  let n = settings.countdown;
  const go = () => {
    $('countdown').classList.add('hidden');
    if (settings.beep) beep(1046, 0.35);
    live.startRecording();
    $('recBtn').classList.add('on');
    const t0 = Date.now();
    recTimer = setInterval(() => {
      const s = Math.floor((Date.now() - t0) / 1000);
      $('recTime').textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    }, 250);
  };
  if (!n) return go();
  $('countdown').textContent = n; $('countdown').classList.remove('hidden');
  if (settings.beep) beep(660, 0.12);
  countdownTimer = setInterval(() => {
    n--;
    if (n <= 0) { clearInterval(countdownTimer); countdownTimer = null; go(); return; }
    $('countdown').textContent = n;
    if (settings.beep) beep(660, 0.12);
  }, 1000);
};

let audioCtx = null;
function beep(freq, dur) {
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    const o = audioCtx.createOscillator(), g = audioCtx.createGain();
    o.frequency.value = freq; o.type = 'sine';
    g.gain.setValueAtTime(0.3, audioCtx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + dur);
    o.connect(g); g.connect(audioCtx.destination); o.start(); o.stop(audioCtx.currentTime + dur);
  } catch (e) {}
}

// ---------------- processing ----------------
let procAbort = null;
async function processVideo(blob, liftId, fromCamera = false) {
  show('processing');
  $('procBar').style.width = '0%';
  $('procText').textContent = 'Loading the pose model…';
  procAbort = { cancelled: false };
  const abort = procAbort;
  const video = document.createElement('video');
  video.muted = true; video.playsInline = true; video.preload = 'auto';
  const url = URL.createObjectURL(blob);
  video.src = url;
  let pose = null;
  try {
    pose = await Pose.create(settings.analysisModel, { delegate: settings.delegate || 'GPU' });
    if (abort.cancelled) throw new Error('cancelled');
    $('procText').textContent = `Tracking your body frame by frame (${pose.delegate})…`;
    const raw = await analyzeVideo(video, pose, (p) => {
      $('procBar').style.width = `${Math.round(p * 100)}%`;
      $('procText').textContent = `Tracking your body… ${Math.round(p * 100)}%`;
    }, abort);
    if (abort.cancelled) throw new Error('cancelled');
    if (!raw.frames.filter((f) => f.lm).length) throw new Error('No person was found in this video.');
    const id = 's' + Date.now();
    const an = analyze(raw, liftId, settings.height);
    await store.saveVideo(id, blob);
    await store.saveSession({ id, created: Date.now(), liftId, mime: blob.type, frames: store.packFrames(raw), overall: an.overall, reps: an.reps.length, title: an.title });
    current = { id, raw, an, blob, videoUrl: url, liftId };
    stack.pop();
    openResults();
    setTimeout(maybeShowUpdate, 1500);
  } catch (e) {
    console.error(e);
    URL.revokeObjectURL(url);
    if (!abort.cancelled) toast(e.message === 'cancelled' ? 'Cancelled' : 'Analysis failed: ' + e.message, 5000);
    stack.pop(); show(stack[stack.length - 1] || 'home', false); renderHistory();
  } finally {
    if (pose) pose.close();
    video.removeAttribute('src'); video.load();
  }
}
$('procCancel').onclick = () => { if (procAbort) procAbort.cancelled = true; };

async function openSession(id) {
  const s = await store.getSession(id);
  const blob = await store.getVideo(id);
  if (!s || !blob) { toast('That set could not be loaded'); return; }
  const raw = store.unpackFrames(s.frames);
  const an = analyze(raw, s.liftId, settings.height);
  current = { id, raw, an, blob, videoUrl: URL.createObjectURL(blob), liftId: s.liftId };
  openResults();
}

// ---------------- results ----------------
const resVideo = document.createElement('video');
resVideo.muted = true; resVideo.playsInline = true; resVideo.preload = 'auto';
let playing = false, rafId = 0, lay = null, curIdx = 0, exportHook = null;

async function openResults() {
  show('results');
  const an = current.an;
  $('resTitle').textContent = an.title;
  $('resSub').textContent = `${an.reps.length} rep${an.reps.length === 1 ? '' : 's'} · score ${an.overall ?? '–'}`;
  lay = layout(an.feat.w, an.feat.h, false);
  const c = $('resCanvas'); c.width = lay.W; c.height = lay.H;
  resVideo.src = current.videoUrl;
  await new Promise((r) => (resVideo.readyState >= 1 ? r() : resVideo.addEventListener('loadedmetadata', r, { once: true })));
  await fixDuration(resVideo);
  await seekTo(an.reps.length ? an.feat.F[an.reps[0].iP].t : 0);
  renderReport();
}

function frameAt(t) {
  const ts = current.an.feat.ts;
  let lo = 0, hi = ts.length - 1;
  while (lo < hi) { const m = (lo + hi + 1) >> 1; if (ts[m] <= t + 1e-3) lo = m; else hi = m - 1; }
  return lo;
}
function draw(i) {
  curIdx = i;
  const ctx = $('resCanvas').getContext('2d');
  drawFrame(ctx, resVideo, current.an, i, { lay });
  updatePanel(i);
  if (exportHook) exportHook(i);
  const dur = resVideo.duration || current.an.feat.ts[current.an.feat.ts.length - 1] || 1;
  $('pSeek').value = Math.round((current.an.feat.ts[i] / dur) * 1000);
}
function updatePanel(i) {
  const m = panelModel(current.an, i);
  $('lpTitle').textContent = m.title; $('lpSub').textContent = m.sub;
  $('lpScore').textContent = m.score == null ? '–' : m.score;
  $('lpPhases').innerHTML = m.phases.map((p) => `<span class="${p.on ? 'on' : ''}">${p.label}</span>`).join('');
  $('lpChips').innerHTML = m.chips.map((c) => `<span class="${c.active ? 'on' : ''}">${c.label}<b>${c.score == null ? '–' : c.score}</b></span>`).join('');
  $('lpSpeed').textContent = m.speed; $('lpDir').textContent = m.speedDir === 'up' ? '▲' : m.speedDir === 'down' ? '▼' : '';
  $('lpSpeedLabel').textContent = m.speedLabel; $('lpSpeedText').textContent = m.speedText;
  const bn = $('lpBanner'); bn.className = 'lp-banner ' + (m.banner ? m.banner.status : ''); bn.textContent = m.banner ? m.banner.cue : '';
  $('lpLive').innerHTML = m.live.map((l) => `<div class="lr"><span class="badge bg-${l.status}">${l.n}</span><span class="lbl">${l.label}</span><span class="val c-${l.status}">${l.text}</span></div>`).join('')
    + m.extras.map((x) => `<div class="lr"><span class="dot"></span><span class="lbl">${x.label}</span><span class="val ${x.status ? 'c-' + x.status : ''}">${x.text}</span></div>`).join('');
  $('lpNumsH').textContent = m.repN ? `Rep ${m.repN} numbers` : 'Rep numbers';
  $('lpNums').innerHTML = m.numbers.map((nm) => `<div class="nm"><small>${nm.label}</small><b>${nm.value}</b></div>`).join('');
  $('lpChecksH').textContent = m.repN ? `Rep ${m.repN} checks` : 'Checks';
  $('lpChecks').innerHTML = m.checks.map((c) => `<div class="lr"><span class="sq ${c.status === 'wait' ? 'na' : c.status}"></span><span class="lbl">${c.label}</span><span class="val c-${c.status}">${c.text}</span></div>`).join('');
  const cc = $('lpChart'), cx = cc.getContext('2d');
  cx.clearRect(0, 0, cc.width, cc.height);
  drawChart(cx, 0, 30, cc.width, cc.height - 34, current.an, i);
  cx.fillStyle = '#e9ebf5'; cx.font = '700 26px "Roboto Condensed","sans-serif-condensed",sans-serif'; cx.fillText(current.an.lift.chart.label, 0, 22);
}
function seekTo(t) {
  return new Promise((res) => {
    const done = () => { draw(frameAt(resVideo.currentTime)); res(); };
    resVideo.addEventListener('seeked', done, { once: true });
    resVideo.currentTime = Math.max(0, t);
  });
}
function playLoop() {
  if (!playing) return;
  resVideo.requestVideoFrameCallback((now, meta) => {
    if (!playing) return;
    draw(frameAt(meta.mediaTime));
    playLoop();
  });
}
function startPlayback() {
  if (resVideo.ended || resVideo.currentTime >= (resVideo.duration || 0) - 0.05) resVideo.currentTime = 0;
  playing = true; $('pPlay').textContent = '❚❚';
  resVideo.play().then(playLoop).catch((e) => { playing = false; toast(e.message); });
}
function stopPlayback() { playing = false; resVideo.pause(); $('pPlay').textContent = '▶'; }
resVideo.addEventListener('ended', () => { stopPlayback(); });

$('pPlay').onclick = () => (playing ? stopPlayback() : startPlayback());
$('pSeek').oninput = (e) => { stopPlayback(); seekTo(((+e.target.value) / 1000) * (resVideo.duration || 0)); };
const RATES = [1, 0.5, 0.25];
$('pRate').onclick = () => {
  const i = (RATES.indexOf(resVideo.playbackRate) + 1) % RATES.length;
  resVideo.playbackRate = RATES[i]; $('pRate').textContent = `${RATES[i]}×`;
};
function jumpRep(d) {
  const { reps, feat } = current.an;
  if (!reps.length) return;
  const t = feat.ts[curIdx];
  let k = reps.findIndex((r) => feat.ts[r.i0] - 0.35 > t + 0.05);
  if (d < 0) { k = -1; for (let j = reps.length - 1; j >= 0; j--) if (feat.ts[reps[j].i0] - 0.35 < t - 0.3) { k = j; break; } }
  if (k < 0) k = d > 0 ? reps.length - 1 : 0;
  stopPlayback();
  seekTo(feat.ts[reps[k].i0] - 0.35);
}
$('pPrev').onclick = () => jumpRep(-1);
$('pNext').onclick = () => jumpRep(1);
$('resBack').onclick = back;

document.querySelectorAll('.tabs button').forEach((b) => (b.onclick = () => {
  document.querySelectorAll('.tabs button').forEach((x) => x.classList.toggle('on', x === b));
  $('report').classList.toggle('hidden', b.dataset.tab !== 'report');
  $('repTable').classList.toggle('hidden', b.dataset.tab !== 'reps');
}));

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function renderReport() {
  const an = current.an, { reps, summary, feat, lift } = an;
  const col = (v) => (v == null ? 'var(--dim)' : v >= 90 ? 'var(--lime)' : v >= 75 ? 'var(--amber)' : 'var(--mag)');
  let h = '';
  if (feat.viewWarning) h += `<div class="warnbox">${esc(feat.viewWarning)}</div>`;
  if (!reps.length) {
    h += `<div class="card"><h3>No reps detected</h3><p class="dim">Make sure the right lift is selected (${esc(lift.name)}) and the camera is set up as described: ${esc(lift.setup)}</p><button class="secondary" id="noRepRelift">Change lift</button></div>`;
  } else {
    h += `<div class="card"><div class="scorebig"><b style="color:${col(an.overall)}">${an.overall}</b><span class="dim">/100 · ${reps.length} reps</span></div>
      <div class="reps-row">${reps.map((r) => `<span>Rep ${r.n}: <b style="color:${col(r.score)}">${r.score}</b></span>`).join('')}</div></div>`;
    if (summary.fixes.length) h += `<div class="card"><h3>What to fix</h3>${summary.fixes.map((f) => `<div class="item"><span class="sq fail"></span><div><b>${esc(f.label)}</b> <span class="dim">(${f.reps} of ${f.of} reps: ${esc(f.text)})</span><br>${esc(f.cue)}</div></div>`).join('')}</div>`;
    if (summary.strengths.length) h += `<div class="card"><h3>Strong points</h3>${summary.strengths.map((f) => `<div class="item"><span class="sq pass"></span><div><b>${esc(f.label)}</b> <span class="dim">${esc(f.text)}</span></div></div>`).join('')}</div>`;
    h += `<div class="card"><h3>Speed across the set</h3><table><tr><th>Rep</th><th>Peak</th><th>Avg</th><th>Lift</th><th>Lower</th></tr>${reps.map((r) => `<tr><td>${r.n}</td><td class="v">${r.peakV.toFixed(2)}</td><td class="v">${r.avgV.toFixed(2)}</td><td class="v">${r.tCon.toFixed(1)} s</td><td class="v">${r.tEcc.toFixed(1)} s</td></tr>`).join('')}</table>
      ${reps.length > 1 ? `<p class="dim small">Peak speed changed ${Math.round((reps[reps.length - 1].peakV / reps[0].peakV - 1) * 100)}% from rep 1 to rep ${reps.length}. Speeds in m/s, scaled from your height (${fmtHeight(settings.height)}).</p>` : ''}</div>`;
  }
  h += `<div class="card"><h3>How it's measured</h3><p class="dim small">${esc(lift.name)}, ${lift.viewLabel || lift.view} view. LiftCheck tracks 33 body points in every frame and estimates the bar from your hand position. Angles are measured in the camera's view, so a straight-on ${lift.viewLabel || lift.view} angle gives the most accurate numbers. Treat the scores as a coaching aid, not a judge.</p></div>`;
  $('report').innerHTML = h;
  const nb = $('noRepRelift'); if (nb) nb.onclick = openLiftSheet;

  let t = '';
  for (const r of reps) {
    t += `<div class="card"><h3>Rep ${r.n} · <span style="color:${col(r.score)}">${r.score}</span></h3><table>`;
    for (const c of r.checks) t += `<tr><td><span class="sq ${c.status}" style="display:inline-block;margin-right:8px"></span>${esc(c.label)}${c.status !== 'pass' && c.status !== 'na' ? `<br><span class="dim small">${esc(c.cue)}</span>` : ''}</td><td class="v t-${c.status}">${esc(c.text)}</td></tr>`;
    t += `</table><table style="margin-top:8px">${r.numbers.map((nm) => `<tr><td class="dim">${esc(nm.label)}</td><td class="v">${esc(nm.value)}</td></tr>`).join('')}</table></div>`;
  }
  $('repTable').innerHTML = t || '<div class="empty">No reps.</div>';
}

// menu
$('resMenu').onclick = () => $('menu').classList.remove('hidden');
function closeSheets() { $('menu').classList.add('hidden'); $('liftSheet').classList.add('hidden'); }
$('menu').onclick = async (e) => {
  const act = e.target.dataset && e.target.dataset.act;
  if (!act) return;
  closeSheets();
  if (act === 'relift') openLiftSheet();
  if (act === 'export') exportVideo();
  if (act === 'share') shareReport();
  if (act === 'delete') {
    if (!confirm('Delete this set and its video?')) return;
    await store.deleteSession(current.id);
    stopPlayback(); back(); toast('Deleted');
  }
};
function openLiftSheet() {
  const sh = $('liftSheet');
  sh.innerHTML = LIFT_ORDER.map((id) => `<button data-lift="${id}">${id === current.liftId ? '✓ ' : ''}${LIFTS[id].name}</button>`).join('') + '<button data-lift="">Cancel</button>';
  sh.classList.remove('hidden');
  sh.onclick = async (e) => {
    const id = e.target.dataset && e.target.dataset.lift;
    closeSheets();
    if (!id || id === current.liftId) return;
    current.liftId = id;
    current.an = analyze(current.raw, id, settings.height);
    const s = await store.getSession(current.id);
    if (s) { s.liftId = id; s.overall = current.an.overall; s.reps = current.an.reps.length; s.title = current.an.title; await store.saveSession(s); }
    stopPlayback();
    openResults();
  };
}

function reportText() {
  const an = current.an;
  const lines = [`LiftCheck: ${an.title}`, `Score ${an.overall ?? '–'}/100 over ${an.reps.length} reps (${an.reps.map((r) => r.score).join(', ')})`, ''];
  for (const r of an.reps) {
    lines.push(`Rep ${r.n}: ${r.score}`);
    for (const c of r.checks) lines.push(`  ${c.status === 'pass' ? '✓' : c.status === 'na' ? '·' : '✗'} ${c.label}: ${c.text}${c.status !== 'pass' && c.status !== 'na' ? ` (${c.cue})` : ''}`);
    lines.push(`  Peak ${r.peakV.toFixed(2)} m/s, lift ${r.tCon.toFixed(1)} s, lower ${r.tEcc.toFixed(1)} s`);
  }
  if (an.summary.fixes.length) { lines.push('', 'Fix first:'); an.summary.fixes.slice(0, 3).forEach((f) => lines.push(`- ${f.cue}`)); }
  return lines.join('\n');
}
async function shareReport() {
  const text = reportText();
  try {
    if (Plugins.Share) await Plugins.Share.share({ title: 'LiftCheck report', text, dialogTitle: 'Share report' });
    else if (navigator.share) await navigator.share({ title: 'LiftCheck report', text });
    else { await navigator.clipboard.writeText(text); toast('Report copied'); }
  } catch (e) { if (!/cancel/i.test(e.message || '')) toast(e.message); }
}

async function exportVideo() {
  stopPlayback();
  const canvas = document.createElement('canvas');
  if (!canvas.captureStream || !window.MediaRecorder) { toast('Video export is not supported on this device'); return; }
  const xlay = layout(current.an.feat.w, current.an.feat.h, true);
  canvas.width = xlay.W; canvas.height = xlay.H;
  const xctx = canvas.getContext('2d');
  exportHook = (i) => drawFrame(xctx, resVideo, current.an, i, { lay: xlay });
  const types = ['video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'];
  const mimeType = types.find((t) => MediaRecorder.isTypeSupported(t)) || '';
  const stream = canvas.captureStream(30);
  const rec = new MediaRecorder(stream, mimeType ? { mimeType, videoBitsPerSecond: 10_000_000 } : undefined);
  const chunks = [];
  rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  const stopped = new Promise((r) => (rec.onstop = r));
  resVideo.playbackRate = 1; $('pRate').textContent = '1×';
  await seekTo(0);
  toast('Rendering the overlay video… keep the app open', 60000);
  rec.start(500);
  playing = true;
  await resVideo.play();
  playLoop();
  await new Promise((r) => resVideo.addEventListener('ended', r, { once: true }));
  rec.stop(); await stopped; stopPlayback(); exportHook = null;
  const type = (rec.mimeType || mimeType || 'video/webm').split(';')[0];
  const blob = new Blob(chunks, { type });
  const name = `LiftCheck-${current.an.lift.id}-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.${type.includes('mp4') ? 'mp4' : 'webm'}`;
  try {
    if (isNative && Plugins.Filesystem && Plugins.Share) {
      const data = await blobToBase64(blob);
      const w = await Plugins.Filesystem.writeFile({ path: name, data, directory: 'CACHE' });
      toast('Choose where to save or send it', 3000);
      await Plugins.Share.share({ title: name, files: [w.uri], dialogTitle: 'Save or share video' });
    } else {
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click();
      toast('Video saved');
    }
  } catch (e) { if (!/cancel/i.test(e.message || '')) toast('Export failed: ' + e.message, 5000); }
}
function blobToBase64(blob) {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result).split(',')[1]);
    r.onerror = () => rej(r.error);
    r.readAsDataURL(blob);
  });
}

// ---------------- settings ----------------
function fillSettings() {
  fillHeight();
  $('sAModel').value = settings.analysisModel;
  $('sLModel').value = settings.liveModel;
  $('sBeep').checked = !!settings.beep;
  $('aboutText').textContent = `LiftCheck ${installedVersion}. Pose tracking by MediaPipe Pose Landmarker; everything runs on your phone.`;
}
// Height: stored in cm, entered in ft/in or cm.
const clampCm = (v) => Math.max(120, Math.min(230, Math.round(v)));
function cmToFtIn(cm) { const tot = Math.round(cm / 2.54); return { ft: Math.floor(tot / 12), inch: tot % 12 }; }
function fmtHeight(cm) { if (settings.heightUnit === 'cm') return `${Math.round(cm)} cm`; const { ft, inch } = cmToFtIn(cm); return `${ft}′${inch}″`; }
function fillHeight() {
  const unit = settings.heightUnit || 'ftin';
  document.querySelectorAll('#hUnit button').forEach((b) => b.classList.toggle('on', b.dataset.u === unit));
  $('hFtIn').classList.toggle('hidden', unit !== 'ftin');
  $('hCm').classList.toggle('hidden', unit !== 'cm');
  const { ft, inch } = cmToFtIn(settings.height);
  $('sFt').value = ft; $('sIn').value = inch;
  $('sHeight').value = Math.round(settings.height);
}
document.querySelectorAll('#hUnit button').forEach((b) => (b.onclick = () => { settings.heightUnit = b.dataset.u; store.saveSettings(settings); fillHeight(); }));
const onFtIn = () => {
  const ft = Math.max(0, +$('sFt').value || 0), inch = Math.max(0, Math.min(11.99, +$('sIn').value || 0));
  if (!ft) return;
  settings.height = clampCm((ft * 12 + inch) * 2.54); store.saveSettings(settings);
};
$('sFt').oninput = onFtIn; $('sIn').oninput = onFtIn;
$('sFt').onchange = fillHeight; $('sIn').onchange = fillHeight;
$('sHeight').onchange = (e) => { settings.height = clampCm(+e.target.value || 178); store.saveSettings(settings); fillHeight(); };
for (const [id, key, conv] of [['sAModel', 'analysisModel', String], ['sLModel', 'liveModel', String]]) {
  $(id).onchange = (e) => { settings[key] = conv(e.target.value); store.saveSettings(settings); };
}
$('sBeep').onchange = (e) => { settings.beep = e.target.checked; store.saveSettings(settings); };
$('setBack').onclick = back;
$('btnCheckUpdate').onclick = () => checkUpdate(true);

// ---------------- updates ----------------
// Checks GitHub Releases every time the app opens or comes back to the
// foreground, downloads the new APK in-app and opens Android's installer.
let installedVersion = APP_VERSION;
let lastCheck = 0, pendingRelease = null, dismissedVersion = null, awaitingPermission = false, updating = false;

async function getInstalledVersion() {
  try { if (Plugins.App && Plugins.App.getInfo) { const i = await Plugins.App.getInfo(); if (i && i.version) return i.version; } } catch (e) {}
  return APP_VERSION;
}

async function checkUpdate(manual = false) {
  if (installedVersion === 'dev' || installedVersion === '1.0') { if (manual) toast('Development build: updates are off'); return; }
  if (!manual && Date.now() - lastCheck < 20000) return;
  lastCheck = Date.now();
  try {
    const r = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, { headers: { Accept: 'application/vnd.github+json' }, cache: 'no-store' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const rel = await r.json();
    const latest = (rel.tag_name || '').replace(/^v/, '');
    const apk = (rel.assets || []).find((a) => a.name.endsWith('.apk'));
    if (latest && apk && cmpVer(latest, installedVersion) > 0) {
      pendingRelease = { version: latest, url: apk.browser_download_url, size: apk.size, notes: cleanNotes(rel.body || '') };
      if (manual) dismissedVersion = null;
      maybeShowUpdate();
    } else if (manual) toast(`You're up to date (v${installedVersion})`);
  } catch (e) { if (manual) toast('Could not check for updates: ' + e.message); }
}

function cleanNotes(body) {
  return body.split('---')[0].split('\n').filter((l) => !/^(Co-Authored-By|Claude-Session):/i.test(l.trim())).join('\n').trim();
}

// Don't interrupt a recording or an analysis; show it once back on a calm screen.
function maybeShowUpdate() {
  if (!pendingRelease || updating || pendingRelease.version === dismissedVersion) return;
  const top = stack[stack.length - 1];
  if (top === 'camera' || top === 'processing') return;
  const u = pendingRelease;
  $('updVer').textContent = `Version ${u.version} · you have ${installedVersion} · ${(u.size / 1e6).toFixed(0)} MB`;
  $('updNotes').textContent = u.notes;
  $('updMsg').textContent = '';
  $('updProg').classList.add('hidden');
  $('updNow').disabled = false; $('updNow').textContent = 'Update now';
  $('updLater').classList.remove('hidden');
  $('updModal').classList.remove('hidden');
}

$('updLater').onclick = () => { dismissedVersion = pendingRelease && pendingRelease.version; $('updModal').classList.add('hidden'); };
$('updNow').onclick = async () => {
  const u = pendingRelease; if (!u || updating) return;
  const Upd = Plugins.ApkUpdater;
  if (!isNative || !Upd) { window.location.href = u.url; return; }
  if (awaitingPermission) { await Upd.openInstallSettings(); return; }
  updating = true;
  $('updNow').disabled = true; $('updNow').textContent = 'Downloading…';
  $('updLater').classList.add('hidden');
  $('updProg').classList.remove('hidden');
  $('updMsg').textContent = '';
  let sub = null;
  try {
    sub = await Upd.addListener('progress', (p) => {
      const pct = p.percent >= 0 ? p.percent : 0;
      $('updBar').style.width = pct + '%';
      $('updProgText').textContent = `${(p.bytes / 1e6).toFixed(0)} of ${(p.total / 1e6).toFixed(0)} MB`;
    });
    const r = await Upd.downloadAndInstall({ url: u.url });
    if (r && r.needsPermission) {
      awaitingPermission = true;
      $('updMsg').innerHTML = '<b>One-time step:</b> allow LiftCheck to install updates. Tap <b>Open settings</b>, turn on <b>Allow from this source</b>, then come back. The install will start automatically.';
      $('updNow').disabled = false; $('updNow').textContent = 'Open settings';
    } else {
      $('updMsg').innerHTML = 'Tap <b>Update</b> on the next screen. LiftCheck will close while it installs; then open it again.';
      $('updNow').textContent = 'Installing…';
    }
  } catch (e) {
    $('updMsg').textContent = (e.message || 'Update failed') + '. Check your connection and try again.';
    $('updNow').disabled = false; $('updNow').textContent = 'Try again';
    $('updLater').classList.remove('hidden');
  } finally {
    updating = false;
    if (sub && sub.remove) sub.remove();
  }
};

async function onResume() {
  if (awaitingPermission && Plugins.ApkUpdater) {
    const ok = await Plugins.ApkUpdater.canInstall().catch(() => ({ allowed: false }));
    if (ok.allowed) {
      awaitingPermission = false;
      $('updMsg').innerHTML = 'Tap <b>Update</b> on the next screen. LiftCheck will close while it installs; then open it again.';
      $('updNow').textContent = 'Installing…'; $('updNow').disabled = true;
      try { await Plugins.ApkUpdater.installDownloaded(); } catch (e) { $('updMsg').textContent = e.message; $('updNow').disabled = false; $('updNow').textContent = 'Try again'; }
      return;
    }
  }
  checkUpdate(false);
}
if (Plugins.App) Plugins.App.addListener('appStateChange', (st) => { if (st.isActive) onResume(); });

function cmpVer(a, b) {
  const pa = a.split('.').map(Number), pb = b.split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) { const d = (pa[i] || 0) - (pb[i] || 0); if (d) return d; }
  return 0;
}

// ---------------- boot ----------------
renderLifts();
renderHistory();
getInstalledVersion().then((v) => { installedVersion = v; checkUpdate(false); });
window.__lc = { analyze, processVideo, openSession, get current() { return current; },
  composite(i) { const l = layout(current.an.feat.w, current.an.feat.h, true); const c = document.createElement('canvas'); c.width = l.W; c.height = l.H; drawFrame(c.getContext('2d'), resVideo, current.an, i, { lay: l }); return c.toDataURL('image/jpeg', 0.85); } }; // debug hook
