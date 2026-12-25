import {config} from './config.js';
import {createBackend} from './backend.js';
import {validateState,poolFor,visibleResults,tierFor,safeRequest} from './xmas-core.js';
import {EventSound,GoldenParticles,Foil,Roulette} from './xmas-media.js';
const $=id=>document.getElementById(id);
const errors={DRAW_FORBIDDEN:'Esta sesión no tiene permiso para administrar el sorteo. Usa la cuenta del organizador autorizado.',AT_LEAST_23_REQUIRED:'Se necesitan al menos 23 boletos raspados. Las inscripciones siguen abiertas.',REGISTRATION_STILL_OPEN:'Primero debes cerrar y confirmar las inscripciones.',STEP_LOCKED:'Esa puerta aún está bloqueada. Se actualizará el estado compartido.',ANIMATION_ACTIVE:'Hay una selección en curso. Espera a que termine su presentación.',REQUEST_ALREADY_USED:'Esta solicitud ya se utilizó. Estamos recuperando su resultado.',CONFIRMATION_REQUIRED:'El cierre necesita tu confirmación expresa.',INVALID_DRAW_STATE:'No pudimos validar el estado recibido. No se habilitarán acciones.'};
const friendly=e=>Object.entries(errors).find(([key])=>String(e?.message||e).includes(key))?.[1]||'No pudimos confirmar la operación. Revisa la conexión; recuperaremos el estado antes de permitir otro intento.';
const sound=new EventSound();
let reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
try{const prefs=JSON.parse(sessionStorage.getItem('four-lokoz-preferences')||'null');if(prefs){reduced=reduced||!!prefs.reduced;sound.volume=Math.max(0,Math.min(1,Number.isFinite(prefs.volume)?prefs.volume:.35));}}catch{}
let api,state=null,sessionId=null,authEpoch=0,stopSubscription=null,rtReady=false,lastSync=0,offset=0,busy=false,refreshing=false,refreshAgain=false,refreshTimer=0,activeStep=0,animatingStep=0,handledStep=0,winnerDismissed=false,renderKey='',toastTimer=0;
const now=()=>Date.now()+offset;
const particles=new GoldenParticles($('celebration-canvas'),()=>reduced);
const wheel=new Roulette($('wheel'),{sound,reduced:()=>reduced,now,onFinish:finishResult,onCountdown:n=>{$('countdown').hidden=n===null;$('countdown').textContent=n===null?'':String(n);}});
const foil=new Foil($('draw-scratch'),$('scratch-dust'),{sound,reduced:()=>reduced,onDone:showMachine});
const doors=new Map();
function prefs(){try{sessionStorage.setItem('four-lokoz-preferences',JSON.stringify({reduced,volume:sound.volume}));}catch{}}
function updatePreferences(){document.body.classList.toggle('reduced-motion',reduced);$('motion-toggle').setAttribute('aria-pressed',String(reduced));$('volume').value=Math.round(sound.volume*100);for(const id of ['sound-toggle','stage-sound']){$(id).textContent=sound.enabled?'Silenciar sonido':'Activar sonido';$(id).setAttribute('aria-pressed',String(sound.enabled));}prefs();}
for(const id of ['sound-toggle','stage-sound'])$(id).addEventListener('click',async()=>{sound.setEnabled(!sound.enabled);await sound.unlock();updatePreferences();});
$('volume').addEventListener('input',e=>{sound.setVolume(Number(e.target.value)/100);prefs();});
$('motion-toggle').addEventListener('click',()=>{reduced=!reduced;if(reduced)particles.stop();updatePreferences();});
$('live-toggle').addEventListener('click',async()=>{const on=!document.body.classList.contains('broadcast');document.body.classList.toggle('broadcast',on);$('live-toggle').setAttribute('aria-pressed',String(on));$('live-toggle').textContent=on?'Salir de transmisión ⛶':'Modo transmisión ⛶';try{if(on&&!document.fullscreenElement&&document.documentElement.requestFullscreen)await document.documentElement.requestFullscreen();else if(!on&&document.fullscreenElement)await document.exitFullscreen();}catch{toast('Modo transmisión activo. Este navegador no permite pantalla completa automática.');}});
function toast(text){$('toast').textContent=text;$('toast').hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>{$('toast').hidden=true;},7500);}
function canAct(){return !!(state&&sessionId&&navigator.onLine&&Date.now()-lastSync<15000&&!busy&&!animatingStep);}
function gate(title,text){$('gate-title').textContent=title;$('gate-text').textContent=text;$('auth-gate').hidden=false;$('gate-link').hidden=false;$('event-content').hidden=true;}
function build(){
 for(const [tier,start,end] of [[1,1,6],[2,7,12],[3,13,18],[4,19,23],[5,24,24]]){
  const group=document.createElement('div');group.className='calendar-group tier-'+tier;
  for(let i=start;i<=end;i++){
   const b=document.createElement('button');b.type='button';b.className='calendar-door';b.style.setProperty('--step',i);b.dataset.step=i;b.disabled=true;
   const star=document.createElement('span');star.className='door-star';star.textContent='✦';star.setAttribute('aria-hidden','true');
   const ordinal=document.createElement('span');ordinal.className='ordinal';ordinal.textContent=String(i).padStart(2,'0');
   const result=document.createElement('span');result.className='door-result';result.hidden=true;
   const label=document.createElement('span');label.className='door-status';label.textContent=i===24?'LA GRAN FINAL':'POR DESCUBRIR';
   b.append(star,ordinal,result,label);b.addEventListener('click',()=>openDoor(i));doors.set(i,b);group.append(b);
  }$('calendar').append(group);
 }
 for(const id of ['finalist-grid','stage-finalist-grid'])for(let i=1;i<=23;i++){const slot=document.createElement('div');slot.className='finalist-slot';slot.dataset.slot=i;slot.textContent=String(i).padStart(2,'0');slot.setAttribute('aria-label','Finalista '+i+', pendiente');$(id).append(slot);}
 for(let i=0;i<32;i++){const bulb=document.createElement('i');bulb.className='bulb';bulb.style.left=(50+48*Math.cos(i*Math.PI/16))+'%';bulb.style.top=(50+48*Math.sin(i*Math.PI/16))+'%';bulb.style.setProperty('--i',i);$('wheel-bulbs').append(bulb);}
}
function render(){
 const connected=!!(state&&sessionId&&navigator.onLine&&Date.now()-lastSync<15000);
 $('sync-status').textContent=!sessionId?'Acceso privado':connected?(rtReady?'En vivo':'Conectado'):'Reconectando';$('sync-status').classList.toggle('live',connected);
 if(!state)return;
 $('network-notice').hidden=connected;
 const visible=visibleResults(state,now()),finalists=visible.filter(r=>r.step<=23),cooldown=Date.parse(state.busy_until||'')>now();
 $('close-entries').disabled=!canAct()||state.status!=='open'||state.participants.length<23;
 $('spin-button').disabled=!canAct()||cooldown||state.status!=='closed'||state.next_step!==activeStep;
 $('lever').disabled=$('spin-button').disabled;
 $('stage-exit').disabled=busy||!!animatingStep;
 const key=[state.revision,state.status,visible.length,canAct(),cooldown,state.participants.join(','),state.counts?.available,state.counts?.reserved].join('|');
 if(key===renderKey)return;renderKey=key;
 const open=state.status==='open';$('registration-text').textContent=open?'Inscripciones abiertas':'Inscripciones cerradas definitivamente';$('registration-dot').classList.toggle('closed',!open);
 $('close-entries').hidden=!open;$('revealed-count').textContent=state.counts?.revealed??'—';$('available-count').textContent=state.counts?.available??'—';$('reserved-count').textContent=state.counts?.reserved??'—';
 $('minimum-note').textContent=open?(state.participants.length<23?'Faltan '+(23-state.participants.length)+' boletos raspados para habilitar el inicio.':'Todo listo para cerrar cuando el organizador decida. Las ventas continúan abiertas.'):'Lista congelada: '+state.participants.length+' participantes. No se permiten nuevos raspados.';
 $('calendar-status').textContent=open?'ESPERANDO EL INICIO':state.status==='complete'&&!cooldown?'NOCHE COMPLETADA':cooldown?'LA RULETA ESTÁ GIRANDO':'PUERTA '+String(state.next_step).padStart(2,'0');
 for(const [step,b] of doors){
  const r=visible.find(v=>v.step===step),inFlight=state.results.some(v=>v.step===step)&&!r,available=!open&&state.next_step===step&&!cooldown;
  b.className='calendar-door'+(r?' done':available?' active':'');b.disabled=!(r||inFlight||available&&canAct());
  b.querySelector('.door-result').hidden=!r;b.querySelector('.door-result').textContent=r?String(r.number):'';
  b.querySelector('.door-status').textContent=r?(step===24?'BOLETO GANADOR':'FINALISTA'):inFlight?'GIRANDO':step===24?'LA GRAN FINAL':available?'RASPA Y DESCUBRE':'BLOQUEADA';
  b.setAttribute('aria-label','Puerta '+step+(r?', '+(step===24?'ganador ':'finalista ')+r.number:inFlight?', selección en curso':available?', disponible':', bloqueada'));
 }
 for(const id of ['finalist-grid','stage-finalist-grid'])for(const slot of $(id).children){const n=Number(slot.dataset.slot),r=finalists.find(r=>r.step===n),value=r?String(r.number):'';if(slot.dataset.number===value)continue;slot.dataset.number=value;slot.className='finalist-slot'+(r?' filled':'');slot.replaceChildren(document.createTextNode(r?value:String(n).padStart(2,'0')));if(r){const mini=document.createElement('small');mini.textContent=String(n).padStart(2,'0');slot.append(mini);}slot.setAttribute('aria-label','Finalista '+n+(r?', boleto '+value:', pendiente'));}
 $('finalists-count').textContent=finalists.length;$('stage-finalists-count').textContent=finalists.length;$('event-progress').style.width=(visible.length/24*100)+'%';
 $('remaining-count').textContent=state.participants.length-finalists.length;$('next-step').textContent=open?'En espera':state.status==='complete'&&!cooldown?'Ganador elegido':cooldown?'En curso':String(state.next_step).padStart(2,'0');
 $('stage-remaining').textContent=finalists.length===23?'Los 23 finalistas están listos.':(state.participants.length-finalists.length)+' participantes por clasificar · '+(23-finalists.length)+' lugares en la final.';
 $('participant-count').textContent=state.participants.length;$('participant-description').textContent=open?'Lista provisional: todos los boletos raspados, independientemente de su pago.':'Lista oficial congelada al cierre. Incluye todos los raspados, sin consultar su pago.';
 if($('participant-list').dataset.key!==state.participants.join(',')){$('participant-list').dataset.key=state.participants.join(',');$('participant-list').replaceChildren(...state.participants.map(n=>{const e=document.createElement('span');e.textContent=n;return e;}));}
 $('snapshot-hash').textContent=state.frozen_hash?'Huella SHA-256 de participantes: '+state.frozen_hash:'';
 $('audit-status').textContent=open?'El evento oficial todavía no ha comenzado.':visible.length+' selecciones presentadas de 24. Algoritmo: '+state.algorithm+'.';
}
function applyState(data){
 const s=validateState(data);if(state&&(s.revision<state.revision||(s.revision===state.revision&&Date.parse(s.server_time)<Date.parse(state.server_time))))return;
 const first=!state,oldCount=state?.results.length||0;state=s;offset=Date.parse(s.server_time)-Date.now();lastSync=Date.now();$('auth-gate').hidden=true;$('event-content').hidden=false;render();
 const latest=s.results.at(-1);if(!latest)return;
 const ongoing=Date.parse(latest.visible_at)>now();
 if(ongoing&&animatingStep!==latest.step&&handledStep<latest.step){presentResult(latest);return;}
 if(!ongoing&&latest.step===24&&!winnerDismissed&&animatingStep!==24){if(first||handledStep<24){handledStep=24;showWinner(latest,false);}return;}
 if(!first&&latest.step>oldCount&&animatingStep!==latest.step&&handledStep<latest.step)presentResult(latest);
}
function queueRefresh(){clearTimeout(refreshTimer);refreshTimer=setTimeout(()=>refresh(),100);}
async function refresh(){
 if(!api||!sessionId||!navigator.onLine){lastSync=0;render();return false;}
 if(refreshing){refreshAgain=true;return false;}
 refreshing=true;const epoch=authEpoch;
 try{const data=await api.drawState();if(epoch!==authEpoch)return false;applyState(data);return true;}
 catch(e){lastSync=0;if(String(e.message).includes('DRAW_FORBIDDEN')){gate('Esta noche tiene un anfitrión','Solo la cuenta del organizador autorizado puede abrir esta sección. Los vendedores conservan su acceso habitual al tablero.');closeStage(true);state=null;}else if(!state)gate('No pudimos conectar','Comprueba tu conexión y vuelve a abrir esta sección. No se cerró ninguna inscripción.');render();return false;}
 finally{refreshing=false;if(refreshAgain){refreshAgain=false;queueRefresh();}}
}
async function sessionChanged(session){
 const uid=session?.user?.id||null;if(uid===sessionId&&sessionId)return;
 authEpoch++;stopSubscription?.();stopSubscription=null;rtReady=false;sessionId=uid;lastSync=0;state=null;renderKey='';handledStep=0;winnerDismissed=false;closeStage(true);
 if(!uid){gate('El escenario está listo','Inicia sesión en el tablero con el acceso del organizador. Abrir esta página no cierra las inscripciones.');render();return;}
 const epoch=authEpoch;
 stopSubscription=api.subscribeDraw(()=>queueRefresh(),ready=>{if(epoch!==authEpoch)return;rtReady=ready;render();if(ready)queueRefresh();});
 await refresh();
}
$('close-entries').addEventListener('click',()=>{if(!canAct()||state.status!=='open'||state.participants.length<23)return;$('confirm-count').textContent=state.participants.length;$('close-dialog').showModal();});
$('confirm-close').addEventListener('click',async()=>{
 if(!canAct()||state.status!=='open')return;busy=true;$('confirm-close').disabled=true;render();
 try{const s=await api.closeDraw(true,safeRequest('close'));applyState(s);$('close-dialog').close();toast('Inscripciones cerradas. La lista oficial está congelada. Abre la puerta 01.');}
 catch(e){$('close-dialog').close();await refresh();toast(state?.status!=='open'&&state?'El cierre quedó registrado. Se recuperó la lista oficial.':friendly(e));}
 finally{busy=false;$('confirm-close').disabled=false;render();}
});
function setupStage(step){
 activeStep=step;foil.stop();wheel.stop();particles.stop();$('stage').classList.remove('is-winner','spinning');$('stage').dataset.tier=tierFor(step);$('stage-error').textContent='';$('winner-scene').hidden=true;$('countdown').hidden=true;$('next-button').hidden=true;$('spin-button').hidden=false;
 $('stage-eyebrow').textContent='PUERTA '+String(step).padStart(2,'0')+' / 24';
 $('stage-title').replaceChildren();const text=document.createTextNode(step===24?'Ha llegado ':'La suerte está'),br=document.createElement('br'),em=document.createElement('em');em.textContent=step===24?'el gran momento.':'al otro lado.';$('stage-title').append(text,br,em);
 $('machine-label').textContent=step===24?'LA GRAN FINAL':'EL PRÓXIMO FINALISTA';$('machine-result').textContent='✦';$('machine-hint').textContent=step===24?'Solo 23 boletos. Una última palanca. Un ganador.':'Jala la palanca. Deja que la suerte hable.';
 if(!$('stage').open){$('stage').showModal();document.body.style.overflow='hidden';}
 render();
}
function openDoor(step){
 if(!state||busy||animatingStep)return;
 const result=state.results.find(r=>r.step===step);
 if(result){if(Date.parse(result.visible_at)>now())presentResult(result);else{setupStage(step);$('scratch-scene').hidden=true;$('machine-scene').hidden=step===24;if(step===24)showWinner(result,false);else{wheel.show(result,poolFor(state,step));finishResult(result,false);}}return;}
 if(!canAct()||state.status==='open'||state.next_step!==step||Date.parse(state.busy_until||'')>now())return;
 setupStage(step);$('scratch-scene').hidden=false;$('machine-scene').hidden=true;foil.reset();$('skip-scratch').focus({preventScroll:true});sound.unlock();
}
function showMachine(){
 if(!state||!$('stage').open)return;$('scratch-scene').hidden=true;$('machine-scene').hidden=false;wheel.paint(poolFor(state,activeStep));$('spin-button').focus({preventScroll:true});render();
}
$('skip-scratch').addEventListener('click',()=>{sound.unlock();foil.finish();});
async function spin(){
 if(!canAct()||!$('stage').open||state.status!=='closed'||state.next_step!==activeStep||Date.parse(state.busy_until||'')>now())return;
 const step=activeStep;busy=true;$('stage-error').textContent='';$('machine-hint').textContent='La suerte está por hablar…';render();await sound.unlock();
 try{const s=await api.spinDraw(step,safeRequest(step));applyState(s);const r=state.results.find(r=>r.step===step);if(r&&animatingStep!==step&&handledStep<step)presentResult(r);}
 catch(e){await refresh();const r=state?.results.find(r=>r.step===step);if(r){if(animatingStep!==step&&handledStep<step)presentResult(r);}else{$('stage-error').textContent=friendly(e);$('machine-hint').textContent='Reintenta la misma selección cuando regrese la conexión.';}}
 finally{busy=false;render();}
}
$('spin-button').addEventListener('click',spin);
let leverPointer=null,suppressLeverClick=false;
$('lever').addEventListener('pointerdown',e=>{if($('lever').disabled||e.button!==0||e.isPrimary===false)return;e.preventDefault();sound.unlock();leverPointer={id:e.pointerId,y:e.clientY,pull:0};try{$('lever').setPointerCapture(e.pointerId);}catch{}});
$('lever').addEventListener('pointermove',e=>{if(!leverPointer||e.pointerId!==leverPointer.id)return;e.preventDefault();leverPointer.pull=Math.max(0,Math.min(1,(e.clientY-leverPointer.y)/65));$('lever').style.setProperty('--pull',leverPointer.pull);});
function releaseLever(e){if(!leverPointer||e.pointerId!==leverPointer.id)return;const pull=leverPointer.pull;leverPointer=null;$('lever').style.setProperty('--pull',0);suppressLeverClick=true;setTimeout(()=>{suppressLeverClick=false;},350);if(e.type==='pointerup'&&pull>=.65)spin();}
for(const t of ['pointerup','pointercancel','lostpointercapture'])$('lever').addEventListener(t,releaseLever);
$('lever').addEventListener('click',e=>{if(e.detail===0&&!suppressLeverClick)spin();});
function presentResult(result){
 if(animatingStep===result.step)return;setupStage(result.step);animatingStep=result.step;$('scratch-scene').hidden=true;$('machine-scene').hidden=false;$('stage').classList.add('spinning');$('spin-button').hidden=true;$('machine-label').textContent=result.step===24?'LA GRAN FINAL · EL DESTINO ESTÁ SELLADO':'UN NUEVO NOMBRE EN LA SUERTE';$('machine-hint').textContent=result.step>=19?'El gran momento está cada vez más cerca…':'La suerte ya está en camino…';render();
 if(!reduced)navigator.vibrate?.([12,30,18]);
 wheel.animate(result,poolFor(state,result.step)).catch(()=>{$('stage-error').textContent='No se pudo reproducir la animación. El resultado está guardado; vuelve al calendario para consultarlo.';animatingStep=0;handledStep=Math.max(handledStep,result.step);$('next-button').hidden=false;render();});
}
function finishResult(result,celebrate=true){
 animatingStep=0;handledStep=Math.max(handledStep,result.step);$('stage').classList.remove('spinning');$('machine-result').textContent=result.number;$('spin-button').hidden=true;$('next-button').hidden=false;
 if(result.step===24){showWinner(result,celebrate);return;}
 $('machine-label').textContent='¡NUEVO FINALISTA!';$('machine-hint').textContent=result.step===23?'Los 23 están elegidos. La puerta 24 te espera.':result.step>=19?(23-result.step)+' lugares para llegar a la gran final.':'Boleto '+result.number+' · Tu lugar en la final está asegurado.';
 if(celebrate){sound.celebration(false);particles.start(false,tierFor(result.step));if(!reduced)navigator.vibrate?.([15,40,20]);}
 renderKey='';render();$('next-button').focus({preventScroll:true});
}
function showWinner(result,celebrate=true){
 if(!$('stage').open)setupStage(24);activeStep=24;animatingStep=0;handledStep=24;winnerDismissed=false;foil.stop();wheel.stop();$('stage').classList.remove('spinning');$('stage').classList.add('is-winner');$('scratch-scene').hidden=true;$('machine-scene').hidden=true;$('winner-scene').hidden=false;$('winner-number').textContent=String(result.number);$('stage-exit').disabled=false;
 if(celebrate){sound.celebration(true);particles.start(true,5);if(!reduced)navigator.vibrate?.([20,50,25,50,30]);}
 renderKey='';render();$('winner-exit').focus({preventScroll:true});
}
function closeStage(force=false){
 if((busy||animatingStep)&&!force)return;if(!$('stage').open)return;
 if(activeStep===24&&state?.status==='complete')winnerDismissed=true;
 foil.stop();wheel.stop();particles.stop();$('stage').close();document.body.style.overflow='';animatingStep=0;const previous=activeStep;activeStep=0;doors.get(previous)?.focus({preventScroll:true});render();
}
for(const id of ['stage-exit','next-button','winner-exit'])$(id).addEventListener('click',()=>closeStage());
$('stage').addEventListener('cancel',e=>{e.preventDefault();closeStage();});
$('audit-download').addEventListener('click',()=>{if(!state)return;const visible=visibleResults(state,now()),doc={event:state.event,status:state.status,exported_at:new Date(now()).toISOString(),registration_closed_at:state.closed_at,participants:state.participants,participants_sha256:state.frozen_hash,algorithm:state.algorithm,results:visible,probability_per_ticket:state.participants.length?'1/'+state.participants.length:null,note:'Los resultados se confirman antes de animarse. Este archivo no contiene correos, claves ni datos personales.'},url=URL.createObjectURL(new Blob([JSON.stringify(doc,null,2)],{type:'application/json'})),a=document.createElement('a');a.href=url;a.download='four-lokoz-acta-sorteo.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);});
window.addEventListener('offline',()=>{lastSync=0;rtReady=false;render();});window.addEventListener('online',()=>refresh());document.addEventListener('visibilitychange',()=>{if(document.hidden)particles.stop();else refresh();});
setInterval(()=>{if(!document.hidden&&sessionId)refresh();},4000);setInterval(()=>{if(!document.hidden)render();},300);
build();updatePreferences();
(async()=>{try{api=await createBackend(config);api.onSession(sessionChanged);await sessionChanged(await api.session());}catch{gate('Revisa tu conexión','No pudimos conectar con el sistema. El evento no se ha iniciado desde esta página.');}})();
