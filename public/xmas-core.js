/** Presentation math only. Official randomness and immutable results live in PostgreSQL. */
export function validateState(s){
 if(!s||!['open','closed','complete'].includes(s.status)||!Array.isArray(s.participants)||!Array.isArray(s.results)||!Number.isInteger(s.next_step)||s.next_step<1||s.next_step>25||!Number.isFinite(Date.parse(s.server_time)))throw new Error('INVALID_DRAW_STATE');
 const values=new Set(s.participants);
 if(values.size!==s.participants.length||s.participants.some(n=>!Number.isInteger(n)||n<1||n>200)||s.participants.length>200)throw new Error('INVALID_PARTICIPANTS');
 const seen=new Set();
 s.results.forEach((r,i)=>{
  if(r.step!==i+1||!values.has(r.number)||!Number.isFinite(Date.parse(r.selected_at))||!Number.isFinite(Date.parse(r.visible_at)))throw new Error('INVALID_RESULTS');
  if(r.step<=23){if(seen.has(r.number))throw new Error('DUPLICATE_FINALIST');seen.add(r.number);}
  else if(r.step!==24||!seen.has(r.number))throw new Error('INVALID_WINNER');
 });
 if(s.results.length!==s.next_step-1||(s.status==='open'&&s.results.length)||(s.status==='complete'&&s.results.length!==24))throw new Error('INVALID_PROGRESS');
 return s;
}
export function poolFor(s,step){
 if(!Number.isInteger(step)||step<1||step>24)throw new Error('INVALID_STEP');
 if(step===24)return s.results.filter(r=>r.step<=23).map(r=>r.number).sort((a,b)=>a-b);
 const used=new Set(s.results.filter(r=>r.step<step).map(r=>r.number));
 return s.participants.filter(n=>!used.has(n)).sort((a,b)=>a-b);
}
export function visibleResults(s,now){return s.results.filter(r=>Date.parse(r.visible_at)<=now);}
export function tierFor(step){return step===24?5:Math.min(4,Math.ceil(step/6));}
export function targetAngle(index,length,turns=7){
 if(index<0||index>=length||length<1)throw new Error('WINNER_NOT_IN_POOL');
 return (turns+1)*360-(index+.5)*360/length;
}
export function easeOut(p){return 1-Math.pow(1-Math.max(0,Math.min(1,p)),5);}
export function selectedAtPointer(angle,length){return Math.floor((((-angle)%360)+360)%360/(360/length));}
export function safeRequest(step){
 const key='four-lokoz-request-'+step;
 let value;try{value=sessionStorage.getItem(key);}catch{}
 if(!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value||'')){
  value=crypto.randomUUID();try{sessionStorage.setItem(key,value);}catch{}
 }
 return value;
}
