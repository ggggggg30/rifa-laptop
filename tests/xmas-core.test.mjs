import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const text=readFileSync(new URL('../public/xmas-core.js',import.meta.url),'utf8');
const core=await import('data:text/javascript;base64,'+Buffer.from(text).toString('base64'));
let pointers=0;
for(let n=1;n<=200;n++)for(let i=0;i<n;i++)for(const turns of [0,6,10]){assert.equal(core.selectedAtPointer(core.targetAngle(i,n,turns),n),i);pointers++;}
const s={status:'open',next_step:1,participants:Array.from({length:107},(_,i)=>i+1),results:[],server_time:new Date().toISOString()};
core.validateState(s);
assert.deepEqual(core.poolFor(s,1),s.participants);
s.status='closed';
for(let step=1;step<=23;step++){const pool=core.poolFor(s,step);assert.equal(pool.length,108-step);const number=pool[pool.length-1];s.results.push({step,number,selected_at:s.server_time,visible_at:s.server_time});s.next_step++;core.validateState(s);}
assert.equal(new Set(s.results.map(r=>r.number)).size,23);
assert.equal(core.poolFor(s,24).length,23);
s.results.push({step:24,number:s.results[11].number,selected_at:s.server_time,visible_at:s.server_time});s.next_step=25;s.status='complete';core.validateState(s);
const bad=structuredClone(s);bad.results[23].number=1;assert.throws(()=>core.validateState(bad));
const duplicate=structuredClone(s);duplicate.results[1].number=duplicate.results[0].number;assert.throws(()=>core.validateState(duplicate));
assert.equal(core.visibleResults(s,Date.now()+1000).length,24);
assert.equal(core.visibleResults(s,Date.parse(s.server_time)-1).length,0);
console.log(JSON.stringify({status:'PASS',exact_pointer_checks:pointers,scenario:'23 unique finalists, final pool, invalid winner, duplicate protection, visibility gates',network:false}));
