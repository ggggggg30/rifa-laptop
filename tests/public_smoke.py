"""Read-only post-deployment verification. Never logs in or calls draw mutations.
Requires playwright==1.57.0. It compares every deployed JS/CSS/HTML asset with
this commit and opens the existing board and Christmas gate in clean browsers.
"""
import hashlib, json, pathlib, time, urllib.request, urllib.error
from playwright.sync_api import sync_playwright
ROOT=pathlib.Path(__file__).resolve().parents[1]
BASE='https://rifa-laptop.onrender.com'
FILES=['index.html','app.js','backend.js','scratch.js','styles.css','config.js','sorteo.html','xmas.css','xmas.js','xmas-core.js','xmas-media.js']
checks=[]
def check(name,truth):
 if not truth:raise AssertionError(name)
 checks.append(name);print('PASS '+name,flush=True)
# Deployment might still be propagating when this read-only job starts.
deadline=time.monotonic()+150
while True:
 try:
  for name in FILES:
   request=urllib.request.Request(BASE+'/'+name,headers={'Cache-Control':'no-cache','User-Agent':'FourLokozReadOnlyReleaseCheck/1.0'})
   with urllib.request.urlopen(request,timeout=15) as response:
    data=response.read();assert response.status==200
   assert hashlib.sha256(data).digest()==hashlib.sha256((ROOT/'public'/name).read_bytes()).digest(),name+' differs from release'
  break
 except (AssertionError,urllib.error.URLError,TimeoutError):
  if time.monotonic()>=deadline:raise
  time.sleep(5)
check('All eleven deployed assets match release source byte-for-byte',True)
errors=[]
with sync_playwright() as p:
 browser=p.chromium.launch(headless=True)
 for width,height,mobile in [(1440,1080,False),(390,844,True)]:
  context=browser.new_context(viewport={'width':width,'height':height},is_mobile=mobile,has_touch=mobile,reduced_motion='reduce')
  # No mutations are permitted even if a future frontend regression tries them.
  rejected=[]
  def read_only(route):
   if route.request.method not in ('GET','HEAD','OPTIONS'):
    rejected.append(route.request.method+' '+route.request.url.split('?')[0]);route.abort()
   else:route.continue_()
  context.route('**/*',read_only)
  page=context.new_page();page.set_default_timeout(20000)
  page.on('pageerror',lambda e:errors.append(str(e)))
  r=page.goto(BASE+'/',wait_until='networkidle');check(str(width)+' board HTTP 200',r.status==200)
  page.wait_for_selector('#login:not([hidden])');check(str(width)+' existing login loads',page.locator('#email').is_visible() and page.locator('#password').is_visible())
  check(str(width)+' original board keeps 200 cells',page.locator('.ticket-cell').count()==200)
  check(str(width)+' no organizer link without login',not page.locator('#christmas-draw-link').is_visible())
  r=page.goto(BASE+'/sorteo.html',wait_until='networkidle');check(str(width)+' draw HTTP 200',r.status==200)
  page.wait_for_selector('#gate-link:not([hidden])');check(str(width)+' draw requires authenticated organizer',not page.locator('#event-content').is_visible())
  check(str(width)+' no horizontal overflow',page.evaluate('document.documentElement.scrollWidth<=innerWidth'))
  check(str(width)+' no production write attempted',not rejected)
  context.close()
 browser.close()
check('No public-browser JavaScript errors',not errors)
print(json.dumps({'status':'PASS','checks':len(checks),'details':checks,'errors':errors,'scope':'Real public deployment, anonymous desktop/mobile Chromium sessions, GET-only; organizer account and authenticated event not exercised'},ensure_ascii=False))
