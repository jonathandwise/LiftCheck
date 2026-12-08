# LiftCheck

An Android app that films your lifts and checks every rep. It tracks 33 body points per frame with MediaPipe Pose, estimates the bar from your hands, scales the video to centimetres using your height, then scores each rep against form checks for the lift.

Everything runs on the phone. No account, no uploads.

## Lifts

| Lift | Film from | Checks |
|---|---|---|
| Bench press | side, at bench height | bar to chest, touch point, forearm vertical, hips on bench, lockout, bar over shoulders, lowering time |
| Incline bench press (barbell) | side | bar to upper chest, touch point below the collarbone, forearm vertical, hips on seat, lockout, bar over shoulders, lowering time |
| Overhead / push press | side | dip torso + depth (push press detected automatically), lockout, arm vertical, bar over midfoot, lean-back, rack position, lowering time |
| Seated shoulder press | front (or behind) | full depth, lockout, even press, forearms vertical, no side lean, lowering time |
| Lateral raise (dumbbell) | front (or behind) | raise to shoulder height, even arms, arms long, no shrugging, no body swing, lowering time |
| Standing EZ-bar curl | side | full extension, full curl, elbows pinned, body swing, knee kick, lowering time |
| Bent-over barbell row | side | hinge angle, torso steady, bar to body, full stretch, soft knees, lowering time |
| Seated cable row | side | handle to stomach, elbows drive back, torso upright at the finish, rocking, leg drive, full stretch, return time |
| Lat pulldown | side | pull to upper chest, full stretch, lean-back, rocking, return time |
| Pull-up | behind (or front) | chin over bar, dead hang, even pull, kipping, lowering time |
| Squat (barbell) | side | depth to parallel, chest up, heels down, bar over midfoot, chest and hips rise together, lockout, lowering time |
| Deadlift (barbell) | side | bar over midfoot at the start, shoulders over the bar, hips and shoulders rise together, bar close to the legs, lockout, no lean-back, lowering |
| Romanian deadlift | side | lowering time, hinge depth, knees soft and fixed, bar close to legs, bar over midfoot, hip lockout, lean-back |

Each rep starts at 100, and every check that misses costs points. Amber means close, magenta means a clear miss. Every rep also gets numbers: peak and average bar speed (m/s), lift and lowering time, bar travel, and the speed drop from rep 1.

## Using it

1. Pick the lift and set your height in Settings (ft/in or cm; it's used for distances and bar speed).
2. Put the phone on a stand at the angle shown on the home screen, with your whole body in frame.
3. Tap **Record a set**. The live preview shows the skeleton, joint angles and a rep counter. Pick a 3/5/10 s delay so you can get set up first.
4. Tap stop when you're done. LiftCheck runs the heavy (most accurate) pose model over every frame, which takes about a minute for a 30-second clip.
5. Play back the video with the overlay. The panel underneath updates live: phase, score, bar speed, joint angles and each check as it's scored. Use ⏮ ⏭ to jump between reps and 0.5× / 0.25× for slow motion.
6. From ⋮ you can re-check the same clip as a different lift, share the report, or render the overlay video (a side-panel version like the one in the original X post) and save or share it.

You can also analyze any video already on the phone with **Analyze a video**.

## Install

Every push to `main` builds a signed APK with GitHub Actions and publishes it under **Releases**. On the phone:

1. Open the latest release and download `LiftCheck-1.0.N.apk`.
2. Open it, and allow your browser or Files app to install unknown apps when Android asks.
3. Later updates install over the top. The app checks this repo for a newer release on launch, and you can also check from Settings.

## Building

```
npm ci
npm run prep            # copies the MediaPipe runtime into www/vendor
# put pose_landmarker_{lite,full,heavy}.task in www/models (CI downloads them from Google)
npx cap sync android
cd android && ./gradlew assembleRelease
```

The app is a Capacitor 8 wrapper around a plain-JS web app in `www/`:

- `js/pose.js` runs MediaPipe Pose Landmarker (GPU with CPU fallback) and walks a video frame by frame
- `js/analysis.js` handles smoothing, glitch rejection, scaling, facing direction, rep detection and scoring
- `js/lifts.js` holds the per-lift camera view, rep signal, live metrics, checks and thresholds (tune them here)
- `js/render.js` draws the overlay and the exported composite
- `js/live.js` handles the camera preview, live overlay, rep counter and recording
- `js/app.js` contains the screens, history (IndexedDB), export and update check

The signing key (`android/app/liftcheck.jks`, password `liftcheck`) is committed so that every CI build installs over the previous one. It's fine for a personal sideloaded app. Don't reuse it for anything you publish.

## Limits

Angles come from a single 2D camera, so they're only accurate when the camera is square to the lift. A 20° off-axis camera will skew them. The bar position is estimated from your hands, and the cm/m/s values are scaled from your height (roughly ±10%). Treat the scores as coaching cues.
