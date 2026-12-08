import time, subprocess, os, base64
from playwright.sync_api import sync_playwright
os.chdir('/home/claude/LiftCheck')
srv = subprocess.Popen(['python3','-m','http.server','8767','-d','www'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
time.sleep(1)
try:
  with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--autoplay-policy=no-user-gesture-required','--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream','--use-file-for-fake-video-capture=/tmp/pp.y4m'])
    ctx = b.new_context(viewport={'width':412,'height':915}, device_scale_factor=2.6, is_mobile=True, has_touch=True, permissions=['camera'])
    pg = ctx.new_page()
    pg.on('console', lambda m: print('console:', m.type, m.text[:300], flush=True) if m.type=='error' and 'odml' not in m.text and 'ERR_FAILED' not in m.text and 'XNNPACK' not in m.text else None)
    pg.on('pageerror', lambda e: print('PAGEERROR', e, flush=True))
    pg.add_init_script("localStorage.setItem('liftcheck.settings', JSON.stringify({lift:'press', analysisModel:'lite', liveModel:'lite', delegate:'CPU', height:178, countdown:0, beep:false}))")
    pg.goto('http://localhost:8767/index.html'); time.sleep(1.5)
    pg.click('#btnRecord'); time.sleep(6)
    pg.screenshot(path='/tmp/live1.png')
    pg.click('#recBtn'); time.sleep(16)
    pg.screenshot(path='/tmp/live2.png')
    print('reps shown', pg.inner_text('#camReps'))
    pg.click('#recBtn')
    for i in range(60):
      if pg.evaluate("document.getElementById('results').classList.contains('active')"): break
      time.sleep(3)
    time.sleep(2)
    print('results', pg.inner_text('#resSub'), pg.evaluate("window.__lc.current && window.__lc.current.blob.type"))
    pg.screenshot(path='/tmp/live3.png')
    pg.click('#resBack'); time.sleep(1); pg.screenshot(path='/tmp/live4.png')
    b.close()
finally:
  srv.kill()
