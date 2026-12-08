import time, subprocess, os
from playwright.sync_api import sync_playwright
os.chdir('/home/claude/LiftCheck')
srv = subprocess.Popen(['python3','-m','http.server','8765'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
time.sleep(1)
try:
  with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--autoplay-policy=no-user-gesture-required','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist'])
    pg = b.new_page()
    pg.on('console', lambda m: print('console:', m.type, m.text[:300], flush=True))
    pg.goto('http://localhost:8765/tools/extract.html')
    pg.wait_for_function('window.ready', timeout=30000)
    print(pg.evaluate('''async () => { const v=document.getElementById('v'); v.src='../testdata/pushpress.mp4'; await new Promise(r=>v.onloadedmetadata=r); 
      const out={canH264: v.canPlayType('video/mp4; codecs="avc1.42E01E"'), w:v.videoWidth, d:v.duration};
      try { await v.play(); out.played=true; } catch(e){ out.err=String(e);} 
      await new Promise(r=>setTimeout(r,500)); out.t=v.currentTime; v.pause(); return out; }'''), flush=True)
    t0=time.time()
    print(pg.evaluate('''async () => { const {Pose}=await import('../www/js/pose.js'); const p=await Pose.create('lite'); const v=document.getElementById('v'); v.currentTime=2; await new Promise(r=>v.onseeked=r);
      const t=performance.now(); const r=p.detect(v,v.videoWidth,v.videoHeight,1000); return {deleg:p.delegate, ms:performance.now()-t, ok:!!r}; }'''), time.time()-t0, flush=True)
    b.close()
finally:
  srv.kill()
