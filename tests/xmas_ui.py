"""Synthetic local-only UI regression. No official Supabase credentials or writes.
Run: pip install playwright==1.57.0; playwright install chromium; python tests/xmas_ui.py
The actual application modules are served unchanged except backend.js, replaced here.
"""
import datetime, http.server, json, pathlib, secrets, threading, time
from playwright.sync_api import sync_playwright
ROOT=pathlib.Path(__file__).resolve().parents[1]
LOCK=threading.RLock()
def stamp(t=None): return datetime.datetime.fromtimestamp(t or time.time(),datetime.timezone.utc).isoformat()
class Fixture:
 def reset(self,n=107):
  self.state=dict(status='open',sales_open=True,participants=list(range(1,n+1)),counts=dict(revealed=n,available=200-n,reserved=0),results=[],next_step=1,closed_at=None,frozen_hash=None,busy_until=None,completed_at=None,revision=0,algorithm='ISOLATED_FIXTURE',event='ISOLATED_UI_TEST')
  self.actions=[]; self.drop=False; self.duration=.2
 def result(self): return dict(self.state,server_time=stamp())
 def call(self,body,who):
  with LOCK:
   s=self.state;a=body['action']
   if who!='organizer': return 403,dict(message='DRAW_FORBIDDEN')
   if a=='state': return 200,self.result()
   if a=='close':
    if not body.get('confirm'):return 400,dict(message='CONFIRMATION_REQUIRED')
    if len(s['participants'])<23:return 400,dict(message='AT_LEAST_23_REQUIRED')
    if s['status']=='open':s.update(status='closed',sales_open=False,closed_at=stamp(),frozen_hash='isolated-fixture',revision=s['revision']+1);self.actions.append(('close',0))
    return 200,self.result()
   if a=='spin':
    step=body['step']
    if s['status']=='open':return 400,dict(message='REGISTRATION_STILL_OPEN')
    if any(r['step']==step for r in s['results']):return 200,self.result()
    if step!=s['next_step']:return 400,dict(message='STEP_LOCKED')
    if s['busy_until'] and datetime.datetime.fromisoformat(s['busy_until']).timestamp()>time.time():return 400,dict(message='ANIMATION_ACTIVE')
    pool=sorted(r['number'] for r in s['results'][:23]) if step==24 else sorted(set(s['participants'])-{r['number'] for r in s['results']})
    number=secrets.choice(pool)
    s['results'].append(dict(step=step,number=number,selected_at=stamp(),visible_at=stamp(time.time()+self.duration),pool_size=len(pool),selection_index=pool.index(number),random_word=0,pool_hash='fixture',previous_hash='fixture',record_hash=f'fixture-{step}'))
    s.update(next_step=step+1,status='complete' if step==24 else 'closed',busy_until=s['results'][-1]['visible_at'],revision=s['revision']+1)
    if step==24:s['completed_at']=stamp()
    self.actions.append(('spin',step))
    if self.drop:self.drop=False;return 503,dict(message='SIMULATED_RESPONSE_LOSS_AFTER_COMMIT')
    return 200,self.result()
   return 400,dict(message='INVALID')
f=Fixture();f.reset()
MOCK="""export async function createBackend(){
const identity=()=>sessionStorage.getItem('qa-identity')||'organizer';
const call=async body=>{const r=await fetch('/__qa__',{method:'POST',headers:{'Content-Type':'application/json','x-qa-identity':identity()},body:JSON.stringify(body)});const data=await r.json();if(!r.ok)throw new Error(data.message);return data;};
return {session:async()=>({user:{id:identity()}}),onSession:()=>()=>{},drawState:()=>call({action:'state'}),closeDraw:(confirm,request)=>call({action:'close',confirm,request}),spinDraw:(step,request)=>call({action:'spin',step,request}),subscribeDraw:(change,status)=>{status(true);const timer=setInterval(change,250);return()=>clearInterval(timer)}};
}"""
class Handler(http.server.SimpleHTTPRequestHandler):
 def __init__(self,*a,**kw):super().__init__(*a,directory=str(ROOT/'public'),**kw)
 def log_message(self,*a):pass
 def do_GET(self):
  if self.path.startswith('/backend.js'):
   self.send_response(200);self.send_header('Content-Type','application/javascript');self.end_headers();self.wfile.write(MOCK.encode());return
  super().do_GET()
 def do_POST(self):
  if self.path!='/__qa__':self.send_error(404);return
  body=json.loads(self.rfile.read(int(self.headers['Content-Length'])))
  code,data=f.call(body,self.headers.get('x-qa-identity'))
  self.send_response(code);self.send_header('Content-Type','application/json');self.end_headers();self.wfile.write(json.dumps(data).encode())
server=http.server.ThreadingHTTPServer(('127.0.0.1',8787),Handler)
threading.Thread(target=server.serve_forever,daemon=True).start()
checks=[];errors=[]
def ok(name,test):
 assert test,name
 checks.append(name);print('PASS '+name,flush=True)
def prepare(context):
 context.route('**/*',lambda route:route.continue_() if route.request.url.startswith('http://127.0.0.1:8787/') else route.abort())
 page=context.new_page();page.set_default_timeout(10000);page.on('pageerror',lambda e:errors.append(str(e)));page.goto('http://127.0.0.1:8787/sorteo.html');return page
def stage(page,step):
 page.wait_for_selector(f'[data-step="{step}"].active');page.locator(f'[data-step="{step}"]').click();page.locator('#skip-scratch').click();page.wait_for_selector('#machine-scene:not([hidden])')
try:
 with sync_playwright() as p:
  browser=p.chromium.launch(headless=True)
  desktop=browser.new_context(viewport=dict(width=1440,height=1080),reduced_motion='reduce')
  page=prepare(desktop);page.wait_for_selector('#event-content:not([hidden])')
  ok('24 ordered doors',page.locator('.calendar-door').count()==24)
  ok('Load never closes registration',f.state['status']=='open' and not f.actions)
  ok('Future doors locked',page.locator('.calendar-door:disabled').count()==24)
  ok('Desktop no horizontal overflow',page.evaluate('document.documentElement.scrollWidth<=innerWidth'))
  page.locator('#close-entries').click();page.locator('#close-dialog button[value=cancel]').click();ok('Cancel keeps entries open',f.state['status']=='open')
  page.locator('#close-entries').click();page.locator('#confirm-close').click();page.wait_for_selector('[data-step="1"].active');ok('Only confirmed closure closes',f.state['status']=='closed')
  page.locator('[data-step="1"]').click();r=page.locator('#draw-scratch').bounding_box()
  for k in range(1,7):
   y=r['y']+r['height']*k/7;page.mouse.move(r['x']+10,y);page.mouse.down();page.mouse.move(r['x']+r['width']-10,y,steps=15);page.mouse.up()
   if page.locator('#machine-scene').is_visible():break
  page.wait_for_selector('#machine-scene:not([hidden])');ok('Horizontal scratch opens machine without draw',not f.state['results'])
  r=page.locator('#lever').bounding_box();page.mouse.move(r['x']+r['width']/2,r['y']+30);page.mouse.down();page.mouse.move(r['x']+r['width']/2,r['y']+110,steps=8);page.mouse.up();page.wait_for_selector('#next-button:not([hidden])');ok('Draggable lever selects once',len(f.state['results'])==1)
  expected=f.state['results'][0]['selection_index'];ok('Pointer stops on server result',page.evaluate("async()=>{const c=await import('/xmas-core.js');const a=Number(document.querySelector('#wheel').style.transform.match(/rotate\\(([-.\\d]+)deg/)[1]);return c.selectedAtPointer(a,107)}")==expected)
  page.locator('#next-button').click();page.reload();page.wait_for_selector('[data-step="1"].done');ok('Reload keeps finalist',page.locator('[data-step="1"] .door-result').inner_text()==str(f.state['results'][0]['number']))
  f.drop=True;stage(page,2);page.locator('#spin-button').click();page.wait_for_selector('#next-button:not([hidden])');ok('Lost response recovers committed selection',len(f.state['results'])==2 and f.actions.count(('spin',2))==1);page.locator('#next-button').click()
  mobile=browser.new_context(viewport=dict(width=390,height=844),is_mobile=True,has_touch=True,reduced_motion='reduce');phone=prepare(mobile);phone.wait_for_selector('[data-step="3"].active')
  for v in [page,phone]:stage(v,3)
  results=page.evaluate("async()=>await Promise.all([1,2].map(()=>fetch('/__qa__',{method:'POST',headers:{'Content-Type':'application/json','x-qa-identity':'organizer'},body:JSON.stringify({action:'spin',step:3,request:crypto.randomUUID()})}).then(r=>r.json())))")
  ok('Two contexts get one shared result',results[0]['results'][2]['number']==results[1]['results'][2]['number'] and len(f.state['results'])==3)
  for v in [page,phone]:v.wait_for_selector('#next-button:not([hidden])');v.locator('#next-button').click()
  ok('Mobile no horizontal overflow',phone.evaluate('document.documentElement.scrollWidth<=innerWidth'))
  desktop.set_offline(True);page.wait_for_timeout(400);ok('Offline next action disabled',page.locator('[data-step="4"]').is_disabled());desktop.set_offline(False);page.wait_for_selector('[data-step="4"].active');mobile.close()
  for step in range(4,24):
   stage(page,step);page.locator('#spin-button').click();page.wait_for_selector('#next-button:not([hidden])');page.locator('#next-button').click()
  ok('Full 23-step UI cycle without duplicates',len(f.state['results'])==23 and len({r['number'] for r in f.state['results']})==23)
  stage(page,24);page.locator('#spin-button').click();page.wait_for_selector('#winner-scene:not([hidden])');winner=f.state['results'][23]['number']
  ok('Final is a finalist',winner in {r['number'] for r in f.state['results'][:23]})
  ok('Saved winner displayed',page.locator('#winner-number').inner_text()==str(winner));page.wait_for_timeout(600);ok('Celebration persists',page.locator('#winner-scene').is_visible())
  page.locator('#winner-exit').click();page.wait_for_timeout(500);ok('Exit does not reset or reopen',not page.locator('#stage').is_visible() and len(f.state['results'])==24)
  page.reload();page.wait_for_selector('#winner-scene:not([hidden])');ok('Reload same final winner',page.locator('#winner-number').inner_text()==str(winner))
  page.locator('#stage-sound').click();ok('Audio activation control',page.locator('#stage-sound').get_attribute('aria-pressed')=='true');page.locator('#stage-sound').click();page.locator('#winner-exit').click()
  page.locator('#live-toggle').click();ok('Broadcast hides admin',not page.locator('.registration').is_visible());ok('No emails in presentation','@gmail.com' not in page.locator('body').inner_text())
  desktop.close()
  seller=browser.new_context();seller.add_init_script("sessionStorage.setItem('qa-identity','seller')");sp=prepare(seller);sp.wait_for_selector('#gate-link:not([hidden])');ok('Seller blocked',not sp.locator('#event-content').is_visible());seller.close()
  f.reset(22);limited=browser.new_context();lp=prepare(limited);lp.wait_for_selector('#event-content:not([hidden])');ok('Under 23 closure disabled',lp.locator('#close-entries').is_disabled());limited.close()
  ok('No JavaScript exceptions',not errors);browser.close()
finally:server.shutdown()
print(json.dumps(dict(status='PASS',checks=len(checks),scope='Actual frontend modules, isolated HTTP fixture and Chromium desktop/mobile emulation. No official database access.',details=checks,errors=errors),ensure_ascii=False))
