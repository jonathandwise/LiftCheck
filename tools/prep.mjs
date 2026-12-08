// Copies the MediaPipe runtime into www/vendor. Models are downloaded by CI (see .github/workflows/build.yml).
import fs from 'fs';
fs.mkdirSync('www/vendor', { recursive: true });
fs.copyFileSync('node_modules/@mediapipe/tasks-vision/vision_bundle.mjs', 'www/vendor/vision_bundle.mjs');
fs.mkdirSync('www/vendor/wasm', { recursive: true });
// Only the classic (non-module) runtime is used by FilesetResolver.forVisionTasks().
for (const f of ['vision_wasm_internal.js', 'vision_wasm_internal.wasm']) fs.copyFileSync(`node_modules/@mediapipe/tasks-vision/wasm/${f}`, `www/vendor/wasm/${f}`);
console.log('MediaPipe runtime copied to www/vendor');
