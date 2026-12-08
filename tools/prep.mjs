// Copies the MediaPipe runtime into www/vendor. Models are downloaded by CI (see .github/workflows/build.yml).
import fs from 'fs';
fs.mkdirSync('www/vendor', { recursive: true });
fs.copyFileSync('node_modules/@mediapipe/tasks-vision/vision_bundle.mjs', 'www/vendor/vision_bundle.mjs');
fs.cpSync('node_modules/@mediapipe/tasks-vision/wasm', 'www/vendor/wasm', { recursive: true });
console.log('MediaPipe runtime copied to www/vendor');
