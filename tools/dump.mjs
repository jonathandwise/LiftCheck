import fs from 'fs';
import { analyze } from '../www/js/analysis.js';
const [file, lift, step] = process.argv.slice(2);
const raw = JSON.parse(fs.readFileSync(file));
raw.frames = raw.frames.map(f => ({ t: f.t, lm: f.lm ? Float32Array.from(f.lm) : null }));
const an = analyze(raw, lift, 178);
const F = an.feat.F;
const k = +(step||8);
for (let i = 0; i < F.length; i += k) { const f = F[i]; console.log([f.t.toFixed(2), 'ph'+f.phase, 'rep'+f.rep, 's', f.s?.toFixed(1), 'barY', f.bar?.y.toFixed(1), 'SY', f.S?.y.toFixed(1), 'elb', f.elbow?.toFixed(0), 'knee', f.knee?.toFixed(0), 'v', f.v?.toFixed(2), 'torso', f.torso?.toFixed(0), 'fore', f.forearmV?.toFixed(0)].join(' ')); }
