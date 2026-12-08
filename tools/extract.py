import sys, json, subprocess, time, os
from playwright.sync_api import sync_playwright
os.chdir('/home/claude/LiftCheck')
srv = subprocess.Popen(['python3','-m','http.server','8765'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
time.sleep(1)
try:
  with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--autoplay-policy=no-user-gesture-required','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist'])
    pg = b.new_page()
    pg.on('console', lambda m: print('console:', m.text[:200]) if m.type in ('error','warning') else None)
    pg.goto('http://localhost:8765/tools/extract.html')
    pg.wait_for_function('window.ready', timeout=30000)
    for src, model, out in [a.split(',') for a in sys.argv[1:]]:
      pg.evaluate(f'window.res=null; run("{src}","{model}").then(r=>window.res=r)')
      while not pg.evaluate('!!window.res'):
        time.sleep(10); print('progress', pg.evaluate('window.prog'), flush=True)
      r = pg.evaluate('window.res')
      n = sum(1 for f in r['frames'] if f['lm'])
      print(out, 'frames', len(r['frames']), 'detected', n, 'fps', round(r['fps'],2), 'ms', round(r['ms']), r['delegate'], r['w'], r['h'])
      json.dump(r, open(out,'w'))
    b.close()
finally:
  srv.kill()
