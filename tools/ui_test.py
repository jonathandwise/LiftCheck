import time, subprocess, os, sys
from playwright.sync_api import sync_playwright
os.chdir('/home/claude/LiftCheck')
srv = subprocess.Popen(['python3','-m','http.server','8766','-d','www'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
time.sleep(1)
video = sys.argv[1]; lift = sys.argv[2]; out = sys.argv[3]
try:
  with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--autoplay-policy=no-user-gesture-required','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'])
    ctx = b.new_context(viewport={'width':412,'height':915}, device_scale_factor=2.6, is_mobile=True, has_touch=True)
    pg = ctx.new_page()
    pg.on('console', lambda m: print('console:', m.type, m.text[:300], flush=True) if m.type in ('error',) and 'odml' not in m.text and 'ERR_FAILED' not in m.text else None)
    pg.on('pageerror', lambda e: print('PAGEERROR', e, flush=True))
    pg.add_init_script(f"localStorage.setItem('liftcheck.settings', JSON.stringify({{lift:'{lift}', analysisModel:'full', delegate:'CPU', height:178}}))")
    pg.goto('http://localhost:8766/index.html')
    time.sleep(2)
    pg.screenshot(path=out+'_home.png')
    pg.set_input_files('#fileInput', video)
    time.sleep(5); pg.screenshot(path=out+'_proc.png')
    for i in range(60):
      if pg.evaluate("document.getElementById('results').classList.contains('active')"): break
      time.sleep(5)
    time.sleep(2)
    pg.screenshot(path=out+'_results.png')
    pg.evaluate("document.querySelector('#livePanel').scrollIntoView()"); time.sleep(0.3)
    pg.screenshot(path=out+'_panel.png')
    import base64
    pg.click('#pPlay'); time.sleep(2.5); pg.click('#pPlay'); time.sleep(0.5)
    pg.screenshot(path=out+'_panel2.png')
    i = pg.evaluate('(()=>{const a=window.__lc.current.an; return a.reps.length? a.reps[a.reps.length-1].iL : 10})()')
    open(out+'_comp.jpg','wb').write(base64.b64decode(pg.evaluate(f'window.__lc.composite({i})').split(',')[1]))
    pg.click('[data-tab=reps]'); time.sleep(0.3); pg.evaluate("document.querySelector('#repTable').scrollIntoView()"); time.sleep(0.3); pg.screenshot(path=out+'_reps.png')
    b.close()
finally:
  srv.kill()
