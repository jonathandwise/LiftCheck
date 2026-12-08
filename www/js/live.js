// Live camera preview with pose overlay, rep counter and recording.
import { Pose } from './pose.js';
import { buildFeatures, detectReps } from './analysis.js';
import { drawOverlay } from './render.js';
import { LIFTS } from './lifts.js';

export class LiveCam {
  constructor(video, canvas, opts) {
    this.video = video; this.canvas = canvas; this.ctx = canvas.getContext('2d');
    this.opts = opts; // { liftId, model, height, onStats(list), onReps(n), facing }
    this.facing = opts.facing || 'environment';
    this.raw = { w: 0, h: 0, fps: 30, frames: [] };
    this.recStart = -1; this.running = false; this.repCount = 0; this.frameNo = 0;
  }

  async start() {
    await this.openStream();
    if (!this.pose) {
      try { this.pose = await Pose.create(this.opts.model || 'full', { delegate: this.opts.delegate || 'GPU' }); }
      catch (e) { console.error(e); this.opts.onError && this.opts.onError('Could not load the pose model: ' + e.message); }
    }
    this.running = true;
    this.loop();
  }

  async openStream() {
    if (this.stream) this.stream.getTracks().forEach((t) => t.stop());
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: { ideal: this.facing }, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } },
    });
    this.video.srcObject = this.stream;
    await this.video.play().catch(() => {});
    await new Promise((r) => (this.video.videoWidth ? r() : this.video.addEventListener('loadedmetadata', r, { once: true })));
    this.raw.w = this.video.videoWidth; this.raw.h = this.video.videoHeight;
    this.canvas.width = this.raw.w; this.canvas.height = this.raw.h;
    this.raw.frames = [];
  }

  async flip() {
    this.facing = this.facing === 'environment' ? 'user' : 'environment';
    await this.openStream();
  }

  setLift(id) { this.opts.liftId = id; this.raw.frames = []; this.repCount = 0; }

  loop() {
    if (!this.running) return;
    const step = (now, meta) => {
      if (!this.running) return;
      try { this.process(meta ? meta.mediaTime : now / 1000); } catch (e) { console.warn(e); }
      this.video.requestVideoFrameCallback(step);
    };
    this.video.requestVideoFrameCallback(step);
  }

  process(t) {
    const { w, h } = this.raw;
    if (!w || !this.pose) return;
    if (this.video.videoWidth !== w) { this.raw.w = this.video.videoWidth; this.raw.h = this.video.videoHeight; this.canvas.width = this.raw.w; this.canvas.height = this.raw.h; }
    const lm = this.pose.detect(this.video, this.raw.w, this.raw.h, performance.now());
    const frames = this.raw.frames;
    frames.push({ t: performance.now() / 1000, lm });
    // keep 20 s when idle; whole set while recording
    const keepFrom = this.recStart >= 0 ? this.recStart : performance.now() / 1000 - 20;
    while (frames.length && frames[0].t < keepFrom - 2) frames.shift();
    this.frameNo++;

    const lift = LIFTS[this.opts.liftId];
    const ctx = this.ctx;
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    const win = frames.slice(-75);
    if (!lm || win.filter((f) => f.lm).length < 5) { this.opts.onStats && this.opts.onStats(null); return; }
    const feat = buildFeatures({ ...this.raw, frames: win }, lift, this.opts.height);
    const i = feat.F.length - 1;
    const lay = { scale: 1, vx: 0, vy: 0, vidW: this.raw.w, vidH: this.raw.h };
    drawOverlay(ctx, lay, feat, lift, i, {});
    const f = feat.F[i];
    if (this.opts.onStats && f && f.S) {
      this.opts.onStats(lift.joints.map((j) => ({ label: j.label, value: j.fmt(j.value(f)) })));
    }
    // rep count every ~0.5 s on the recorded (or recent) window
    if (this.frameNo % 15 === 0) {
      const from = this.recStart >= 0 ? this.recStart : performance.now() / 1000 - 20;
      const seg = frames.filter((fr) => fr.t >= from);
      if (seg.length > 20) {
        const fe = buildFeatures({ ...this.raw, frames: seg }, lift, this.opts.height);
        const reps = detectReps(fe.F, lift, fe.fps);
        if (reps.length !== this.repCount) {
          if (reps.length > this.repCount && this.opts.onNewRep) this.opts.onNewRep(reps.length);
          this.repCount = reps.length;
          this.opts.onReps && this.opts.onReps(this.repCount);
        }
      }
    }
  }

  startRecording() {
    const types = ['video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
    const mimeType = types.find((t) => window.MediaRecorder && MediaRecorder.isTypeSupported(t)) || '';
    this.chunks = [];
    this.rec = new MediaRecorder(this.stream, mimeType ? { mimeType, videoBitsPerSecond: 8_000_000 } : undefined);
    this.mime = this.rec.mimeType || mimeType || 'video/webm';
    this.rec.ondataavailable = (e) => e.data && e.data.size && this.chunks.push(e.data);
    this.rec.start(1000);
    this.recStart = performance.now() / 1000;
    this.repCount = 0; this.opts.onReps && this.opts.onReps(0);
  }

  stopRecording() {
    return new Promise((res) => {
      if (!this.rec) return res(null);
      this.rec.onstop = () => { res(new Blob(this.chunks, { type: this.mime.split(';')[0] })); this.rec = null; };
      this.rec.stop();
      this.recStart = -1;
    });
  }

  stop() {
    this.running = false;
    if (this.rec && this.rec.state !== 'inactive') this.rec.stop();
    if (this.stream) this.stream.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.video.srcObject = null;
  }

  dispose() { this.stop(); if (this.pose) this.pose.close(); this.pose = null; }
}
