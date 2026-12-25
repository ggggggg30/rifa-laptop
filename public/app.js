import {config} from './config.js';
import {createBackend} from './backend.js';
import {ScratchExperience} from './scratch.js';

const $=id=>document.getElementById(id);
const CELLS=Array.from({length:20},(_,r)=>Array.from({length:10},(_,c)=>String.fromCharCode(65+r)+(c+1))).flat();
const money=n=>new Intl.NumberFormat('es-MX',{style:'currency',currency:'MXN',maximumFractionDigits:0}).format(n);
const messages={
  RESERVED:'Alguien más acaba de elegir ese boleto. Elige otro para continuar.',
  ALREADY_REVEALED:'Ese boleto ya fue descubierto. El tablero se está actualizando.',
  ACTIVE_RESERVATION:'Ya tienes un boleto abierto. Retómalo o espera a que se libere antes de elegir otro.',
  RESERVATION_EXPIRED:'Este boleto se liberó antes de comenzar. Vuelve al tablero y selecciónalo otra vez.',
  INVALID_RESERVATION:'La reserva ya no está disponible para esta sesión. Vuelve al tablero.',
  MAPPING_PENDING:'El organizador está conservando la distribución original. Las ventas aún no están abiertas.',
  RAFFLE_CLOSED:'Las inscripciones ya se cerraron para el sorteo. No se pueden descubrir más boletos.',
  FORBIDDEN:'Esta cuenta no tiene acceso al tablero. Consulta al organizador.',
  RATE_LIMIT:'Hiciste varios intentos seguidos. Espera un momento y vuelve a intentarlo.',
};
function friendly(error){const found=Object.keys(messages).find(k=>String(error.message||error).includes(k));return found?messages[found]:'No pudimos confirmar la conexión. Comprueba tu internet y vuelve a intentarlo.';}
let clientId;
try{clientId=sessionStorage.getItem('rifa-client-id');if(!/^[0-9a-f-]{36}$/.test(clientId||'')){clientId=crypto.randomUUID();sessionStorage.setItem('rifa-client-id',clientId);}}
catch{clientId=crypto.randomUUID();}
let api,user=null,stopRealtime=null,authGeneration=0,realtimeGeneration=0,rtReady=false,lastSync=0,snapshot=null,busy=false;
let refreshing=false,refreshAgain=false,refreshTimer=0,toastTimer=0,lastCan=null;
const buttons=new Map();
// Authorization comes from xmas_access/get_board, never from a browser email comparison.
const drawLink=document.createElement('a');drawLink.id='christmas-draw-link';drawLink.href='/sorteo.html';drawLink.className='gold-button';drawLink.textContent='Gran sorteo navideño ✦';drawLink.hidden=true;drawLink.style.margin='0 auto 24px';
const closedNotice=document.createElement('p');closedNotice.id='registration-closed';closedNotice.className='notice';closedNotice.textContent='Inscripciones cerradas para el gran sorteo navideño. Puedes consultar los boletos ya descubiertos.';closedNotice.hidden=true;
$('raffle').before(drawLink);$('raffle').prepend(closedNotice);

const scratch=new ScratchExperience({
  async reveal(ticket){
    if(snapshot?.sales_open===false)throw {friendly:messages.RAFFLE_CLOSED};
    if(!canAct())throw {friendly:'Necesitamos conexión con el tablero antes de descubrir el importe.'};
    try{const result=await api.reveal(ticket.cell,clientId,ticket.token);scheduleRefresh();return result;}
    catch(error){error.friendly=friendly(error);throw error;}
  },
  async onClose({ticket,started}){
    if(!started&&!Number.isInteger(ticket.amount)&&ticket.token){
      try{await api.release(ticket.cell,clientId,ticket.token);}catch{toast('La reserva se liberará automáticamente si no comenzó el raspado.');}
    }
    await refresh();buttons.get(ticket.cell)?.focus({preventScroll:true});
  },
});
function toast(text){$('toast').textContent=text;$('toast').hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>{$('toast').hidden=true;},6500);}
function canAct(){return !!(user&&snapshot?.initialized&&snapshot?.sales_open!==false&&navigator.onLine&&rtReady&&Date.now()-lastSync<30000&&!busy);}
function updateConnection(){
  const synced=!!(user&&navigator.onLine&&rtReady&&Date.now()-lastSync<30000);
  $('connection').textContent=!user?'Acceso privado':synced?'En vivo':'Reconectando';
  $('connection').classList.toggle('live',synced);
  $('offline-notice').hidden=!user||!snapshot||synced;
  const can=canAct();if(lastCan===can)return;lastCan=can;
  for(const [id,button] of buttons){
    const ticket=snapshot?.tickets.find(t=>t.id===id);
    button.disabled=!ticket||(ticket.status!=='revealed'&&(!can||(ticket.status==='reserved'&&snapshot.my_reservation?.cell!==id)));
  }
}
function buildGrid(){
  const board=$('board');board.replaceChildren();buttons.clear();
  const corner=document.createElement('span');corner.className='corner';board.append(corner);
  for(let c=1;c<=10;c++){const label=document.createElement('span');label.className='column-label';label.textContent=c;board.append(label);}
  for(let r=0;r<20;r++){
    const row=document.createElement('span');row.className='row-label';row.textContent=String.fromCharCode(65+r);board.append(row);
    for(let c=1;c<=10;c++){
      const id=String.fromCharCode(65+r)+c,button=document.createElement('button');
      button.type='button';button.className='ticket-cell';button.dataset.cell=id;button.disabled=true;
      button.addEventListener('click',()=>selectTicket(id));buttons.set(id,button);board.append(button);
    }
  }
}
function validateBoard(data){
  if(!data||!Array.isArray(data.tickets)||data.tickets.length!==200)throw new Error('INVALID_BOARD');
  const ids=new Set(),values=new Set();
  for(const t of data.tickets){
    if(!CELLS.includes(t.id)||ids.has(t.id)||!['available','reserved','revealed'].includes(t.status))throw new Error('INVALID_BOARD');
    ids.add(t.id);
    if(t.status==='revealed'){
      if(!Number.isInteger(t.amount)||t.amount<1||t.amount>200||values.has(t.amount))throw new Error('INVALID_BOARD');
      values.add(t.amount);
    }else if(t.amount!==null)throw new Error('HIDDEN_AMOUNT_EXPOSED');
  }
}
function render(){
  const data=snapshot;let count=0,sum=0,available=0;
  $('staging-banner').hidden=data.environment!=='staging';
  drawLink.hidden=data.draw_organizer!==true;closedNotice.hidden=data.sales_open!==false;
  for(const ticket of data.tickets){
    const button=buttons.get(ticket.id);button.className='ticket-cell '+ticket.status;
    const label=document.createElement('span'),mini=document.createElement('span');mini.className='mini';
    if(ticket.status==='revealed'){label.textContent='$'+ticket.amount;mini.textContent=ticket.id;count++;sum+=ticket.amount;button.setAttribute('aria-label',ticket.id+', descubierto, '+ticket.amount+' pesos');}
    else{label.textContent=ticket.id;mini.textContent=ticket.status==='reserved'?'◷':'✧';button.setAttribute('aria-label',ticket.id+', '+(ticket.status==='reserved'?(data.my_reservation?.cell===ticket.id?'retomar tu boleto':'reservado'):'disponible'));if(ticket.status==='available')available++;}
    mini.setAttribute('aria-hidden','true');button.replaceChildren(label,mini);
  }
  $('available').textContent=available;$('revealed').textContent=count;$('total').textContent=money(sum);
  $('pending-mapping').hidden=data.initialized;$('raffle').hidden=false;$('login').hidden=true;
  lastCan=null;updateConnection();
}
function scheduleRefresh(){clearTimeout(refreshTimer);refreshTimer=setTimeout(()=>refresh(),80);}
async function refresh(){
  if(!api||!user||!navigator.onLine){lastSync=0;updateConnection();return;}
  if(refreshing){refreshAgain=true;return;}
  refreshing=true;const generation=authGeneration;
  try{
    const data=await api.board(clientId);
    if(generation!==authGeneration)return;
    validateBoard(data);snapshot=data;lastSync=Date.now();render();
  }catch(error){
    lastSync=0;updateConnection();
    if(String(error.message).includes('FORBIDDEN')){
      let access=null;try{access=await api.drawAccess();}catch{}
      if(generation!==authGeneration)return;
      if(access?.draw_organizer===true){drawLink.hidden=false;toast('Tu acceso al sorteo está autorizado. El acceso de venta se administra por separado.');}
      else{drawLink.hidden=true;toast(messages.FORBIDDEN);await api.signOut();await changeSession(null);}
    }
  }finally{refreshing=false;if(refreshAgain){refreshAgain=false;scheduleRefresh();}}
}
function startRealtime(){
  realtimeGeneration++;const channelGeneration=realtimeGeneration;
  stopRealtime?.();rtReady=false;lastCan=null;
  const generation=authGeneration;
  stopRealtime=api.subscribe(scheduleRefresh,connected=>{
    if(generation!==authGeneration||channelGeneration!==realtimeGeneration)return;
    rtReady=connected;updateConnection();if(connected)refresh();
  });
}
async function changeSession(session){
  const uid=session?.user?.id||null;if(uid===user)return;
  authGeneration++;stopRealtime?.();stopRealtime=null;rtReady=false;lastSync=0;snapshot=null;user=uid;
  $('logout').hidden=!user;$('raffle').hidden=true;$('login').hidden=!!user;$('staging-banner').hidden=true;drawLink.hidden=true;closedNotice.hidden=true;
  if(!user){scratch.close(true);updateConnection();return;}
  startRealtime();await refresh();
}
async function selectTicket(cell){
  const ticket=snapshot?.tickets.find(t=>t.id===cell);if(!ticket)return;
  if(ticket.status==='revealed'){scratch.open({cell,amount:ticket.amount});return;}
  if(snapshot?.sales_open===false){toast(messages.RAFFLE_CLOSED);return;}
  if(!canAct()){toast('Espera a que el tablero indique «En vivo» para elegir tu boleto.');return;}
  busy=true;updateConnection();
  try{
    const reservation=await api.reserve(cell,clientId);
    if(!reservation?.token||reservation.cell!==cell)throw new Error('INVALID_RESPONSE');
    scratch.open(reservation);
  }catch(error){toast(friendly(error));}
  finally{busy=false;lastCan=null;await refresh();updateConnection();}
}
$('login-form').addEventListener('submit',async event=>{
  event.preventDefault();$('login-submit').disabled=true;$('login-error').textContent='';
  try{const session=await api.signIn($('email').value.trim(),$('password').value);$('password').value='';await changeSession(session);}
  catch(error){$('login-error').textContent=/invalid|credentials/i.test(error.message)?'Revisa tu correo y contraseña.':'No pudimos iniciar sesión. Revisa tu conexión o consulta al organizador.';}
  finally{$('login-submit').disabled=false;}
});
$('logout').addEventListener('click',async()=>{try{await api.signOut();await changeSession(null);}catch{toast('No pudimos cerrar la sesión. Reintenta con conexión.');}});
window.addEventListener('offline',()=>{lastSync=0;rtReady=false;updateConnection();});
window.addEventListener('online',()=>{if(user){startRealtime();refresh();}});
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&user)refresh();});
setInterval(()=>{if(!document.hidden&&user)refresh();},20000);
setInterval(updateConnection,1000);

buildGrid();
function validConfig(){
  const key=config.supabasePublishableKey||'';
  if(!/^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/.test(config.supabaseUrl||''))return false;
  if(key.startsWith('sb_secret_'))return false;
  if(key.startsWith('sb_publishable_'))return key.length>25;
  try{const payload=JSON.parse(atob(key.split('.')[1].replace(/-/g,'+').replace(/_/g,'/')));return payload.role==='anon';}catch{return false;}
}
(async()=>{
  if(!validConfig()){$('configuration').hidden=false;updateConnection();return;}
  try{
    api=await createBackend(config);api.onSession(session=>changeSession(session));
    const session=await api.session();
    if(session)await changeSession(session);else{$('login').hidden=false;updateConnection();}
  }catch{
    $('configuration').hidden=false;$('configuration').querySelector('p').textContent='No pudimos conectar con la rifa. Comprueba tu conexión y vuelve a abrir la página.';
  }
})();
