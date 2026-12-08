import fs from 'fs';
import { analyze } from '../www/js/analysis.js';
const [file, lift, height] = process.argv.slice(2);
const raw = JSON.parse(fs.readFileSync(file));
raw.frames = raw.frames.map(f => ({ t: f.t, lm: f.lm ? Float32Array.from(f.lm) : null }));
const an = analyze(raw, lift, +(height || 178));
const f = an.feat;
console.log(an.title, 'ppc', f.ppc.toFixed(2), 'near', f.near, 'dir', f.dir, 'warn', f.viewWarning, 'overall', an.overall);
for (const r of an.reps) {
  console.log(`rep ${r.n} t=${f.F[r.i0].t.toFixed(2)}-${f.F[r.i1].t.toFixed(2)} peak@${f.F[r.iP].t.toFixed(2)} score ${r.score} peakV ${r.peakV.toFixed(2)} avgV ${r.avgV.toFixed(2)} tCon ${r.tCon.toFixed(2)} tEcc ${r.tEcc.toFixed(2)} rom ${r.romCm.toFixed(0)}cm`);
  for (const c of r.checks) console.log(`   [${c.status}] ${c.label}: ${c.text}  ${c.status!=='pass'?'-> '+c.cue:''}`);
}
console.log('fixes', an.summary.fixes.map(x=>x.label));
