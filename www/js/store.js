// IndexedDB storage for sessions (metadata + landmarks) and video blobs.
const DB = 'liftcheck', VER = 1;
let dbp = null;
function db() {
  if (!dbp) dbp = new Promise((res, rej) => {
    const r = indexedDB.open(DB, VER);
    r.onupgradeneeded = () => {
      const d = r.result;
      if (!d.objectStoreNames.contains('sessions')) d.createObjectStore('sessions', { keyPath: 'id' });
      if (!d.objectStoreNames.contains('videos')) d.createObjectStore('videos', { keyPath: 'id' });
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  return dbp;
}
function tx(store, mode, fn) {
  return db().then((d) => new Promise((res, rej) => {
    const t = d.transaction(store, mode);
    const s = t.objectStore(store);
    const out = fn(s);
    t.oncomplete = () => res(out && out.result !== undefined ? out.result : out);
    t.onerror = () => rej(t.error);
  }));
}

export function packFrames(raw) {
  const n = raw.frames.length;
  const t = new Float32Array(n), lm = new Float32Array(n * 99).fill(NaN);
  raw.frames.forEach((f, i) => { t[i] = f.t; if (f.lm) lm.set(f.lm, i * 99); });
  return { w: raw.w, h: raw.h, fps: raw.fps, duration: raw.duration, t, lm };
}
export function unpackFrames(p) {
  const frames = [];
  for (let i = 0; i < p.t.length; i++) {
    const lm = p.lm.subarray(i * 99, i * 99 + 99);
    frames.push({ t: p.t[i], lm: Number.isNaN(lm[0]) ? null : lm });
  }
  return { w: p.w, h: p.h, fps: p.fps, duration: p.duration, frames };
}

export const saveSession = (s) => tx('sessions', 'readwrite', (st) => st.put(s));
export const saveVideo = (id, blob) => tx('videos', 'readwrite', (st) => st.put({ id, blob }));
export const getSession = (id) => tx('sessions', 'readonly', (st) => st.get(id));
export const getVideo = (id) => tx('videos', 'readonly', (st) => st.get(id)).then((r) => r && r.blob);
export async function listSessions() {
  const all = await tx('sessions', 'readonly', (st) => st.getAll());
  return (all || []).sort((a, b) => b.created - a.created);
}
export async function deleteSession(id) {
  await tx('sessions', 'readwrite', (st) => st.delete(id));
  await tx('videos', 'readwrite', (st) => st.delete(id));
}

const SETTINGS_KEY = 'liftcheck.settings';
export const DEFAULTS = { height: 178, heightUnit: 'ftin', analysisModel: 'heavy', liveModel: 'full', countdown: 5, lift: 'bench', beep: true };
export function loadSettings() {
  try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}') }; } catch (e) { return { ...DEFAULTS }; }
}
export function saveSettings(s) { try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(s)); } catch (e) {} }
