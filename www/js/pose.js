// Pose detection wrapper around MediaPipe Tasks Vision (Pose Landmarker).
import { FilesetResolver, PoseLandmarker } from '../vendor/vision_bundle.mjs';

let filesetPromise = null;
function fileset() {
  if (!filesetPromise) filesetPromise = FilesetResolver.forVisionTasks(new URL('../vendor/wasm', import.meta.url).href);
  return filesetPromise;
}

export const MODELS = {
  lite: '../models/pose_landmarker_lite.task',
  full: '../models/pose_landmarker_full.task',
  heavy: '../models/pose_landmarker_heavy.task',
};

export class Pose {
  constructor(landmarker, delegate) {
    this.lm = landmarker;
    this.delegate = delegate;
    this.lastTs = 0;
  }

  static async create(model = 'heavy', { minConf = 0.5, delegate = 'GPU' } = {}) {
    const fs = await fileset();
    const modelAssetPath = new URL(MODELS[model], import.meta.url).href;
    const opts = (delegate) => ({
      baseOptions: { modelAssetPath, delegate },
      runningMode: 'VIDEO',
      numPoses: 1,
      minPoseDetectionConfidence: minConf,
      minPosePresenceConfidence: minConf,
      minTrackingConfidence: minConf,
      outputSegmentationMasks: false,
    });
    if (delegate === 'CPU') return new Pose(await PoseLandmarker.createFromOptions(fs, opts('CPU')), 'CPU');
    try {
      return new Pose(await PoseLandmarker.createFromOptions(fs, opts('GPU')), 'GPU');
    } catch (e) {
      console.warn('GPU delegate failed, falling back to CPU', e);
      return new Pose(await PoseLandmarker.createFromOptions(fs, opts('CPU')), 'CPU');
    }
  }

  // Returns Float32Array(33*3) of [x_px, y_px, visibility] or null.
  detect(source, w, h, tsMs) {
    let ts = Math.round(tsMs);
    if (ts <= this.lastTs) ts = this.lastTs + 1;
    this.lastTs = ts;
    const res = this.lm.detectForVideo(source, ts);
    const p = res && res.landmarks && res.landmarks[0];
    if (!p) return null;
    const out = new Float32Array(33 * 3);
    for (let i = 0; i < 33; i++) {
      out[i * 3] = p[i].x * w;
      out[i * 3 + 1] = p[i].y * h;
      out[i * 3 + 2] = p[i].visibility ?? 1;
    }
    return out;
  }

  close() { try { this.lm.close(); } catch (e) {} }
}

// Run pose detection over every frame of a <video> element.
// Returns { w, h, fps, frames: [{ t, lm|null }] }.
export async function analyzeVideo(video, pose, onProgress, abort = {}) {
  await new Promise((res) => {
    if (video.readyState >= 1) return res();
    video.addEventListener('loadedmetadata', res, { once: true });
  });
  const w = video.videoWidth, h = video.videoHeight;
  const frames = [];
  const duration = await fixDuration(video);
  video.muted = true;
  video.playbackRate = 1;
  video.currentTime = 0;
  const base = pose.lastTs + 1000;

  await new Promise((resolve, reject) => {
    let done = false;
    let lastT = -1;
    const finish = () => { if (!done) { done = true; resolve(); } };
    const onFrame = (_now, meta) => {
      if (done) return;
      video.pause();
      if (abort.cancelled) return finish();
      const t = meta.mediaTime;
      if (t > lastT + 1e-4) {
        lastT = t;
        let lm = null;
        try { lm = pose.detect(video, w, h, base + t * 1000); } catch (e) { console.warn(e); }
        frames.push({ t, lm });
        if (onProgress && duration) onProgress(Math.min(1, t / duration));
      }
      if (video.ended || (duration && t >= duration - 0.01)) return finish();
      video.requestVideoFrameCallback(onFrame);
      video.play().catch(reject);
    };
    video.addEventListener('ended', () => setTimeout(finish, 200), { once: true });
    video.requestVideoFrameCallback(onFrame);
    video.play().catch(reject);
  });
  video.pause();

  let fps = 30;
  if (frames.length > 2) {
    const dts = [];
    for (let i = 1; i < frames.length; i++) dts.push(frames[i].t - frames[i - 1].t);
    dts.sort((a, b) => a - b);
    const md = dts[Math.floor(dts.length / 2)];
    if (md > 0) fps = 1 / md;
  }
  return { w, h, fps, duration: duration || (frames.length ? frames[frames.length - 1].t : 0), frames };
}

// MediaRecorder WebM files report duration=Infinity until seeked to the end.
export async function fixDuration(video) {
  if (Number.isFinite(video.duration) && video.duration > 0) return video.duration;
  await new Promise((res) => {
    const onUpd = () => {
      if (Number.isFinite(video.duration)) {
        video.removeEventListener('durationchange', onUpd);
        video.currentTime = 0;
        res();
      }
    };
    video.addEventListener('durationchange', onUpd);
    video.currentTime = 1e101;
    setTimeout(res, 3000);
  });
  await new Promise((r) => setTimeout(r, 50));
  return Number.isFinite(video.duration) ? video.duration : 0;
}
