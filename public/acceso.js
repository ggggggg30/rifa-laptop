import {config} from './config.js';
import {createBackend} from './backend.js';
const $=id=>document.getElementById(id);
let token=location.hash.slice(1),mode='loading',api,busy=false;
if(token)history.replaceState(null,'',location.pathname);
const errors={
 SETUP_UNAVAILABLE:'El enlace de configuración ya fue utilizado, venció o no es válido.',
 ORGANIZER_REQUIRED:'Esta cuenta puede vender, pero no administra accesos. Usa «Ir al tablero».',
 LOGIN_REQUIRED:'Inicia sesión con tu cuenta de organizador.',
 VALID_EMAIL_AND_12_CHAR_PASSWORD_REQUIRED:'Usa un correo válido y una contraseña de al menos 12 caracteres.',
 ACCOUNT_NOT_CREATED:'No se pudo crear la cuenta. Revisa el correo; puede estar registrado. Ningún boleto se modificó.',
};
function showMode(next){
 mode=next;$('access-form').hidden=false;$('access-message').textContent='';
 $('confirmation').hidden=next==='login';$('access-confirm').required=next!=='login';
 $('access-password').minLength=next==='login'?8:12;
 $('access-password').autocomplete=next==='login'?'current-password':'new-password';
 $('access-password').placeholder=next==='login'?'Tu contraseña':'Al menos 12 caracteres';
 if(next==='bootstrap'){
  $('mode-label').textContent='SOLO PARA EL ORGANIZADOR';
  $('access-title').textContent='Crea tu acceso';
  $('access-description').textContent='Elige tu correo y contraseña. Este enlace privado se utiliza una sola vez y no cambia el tablero.';
  $('access-submit').textContent='Crear mi acceso ↗';
 }else if(next==='login'){
  $('mode-label').textContent='ORGANIZADOR';
  $('access-title').textContent='Gestionar accesos';
  $('access-description').textContent='Inicia sesión para habilitar a otros integrantes del equipo.';
  $('access-submit').textContent='Iniciar sesión ↗';
 }else{
  $('mode-label').textContent='EQUIPO AUTORIZADO';
  $('access-title').textContent='Agregar un acceso';
  $('access-description').textContent='Crea una cuenta distinta para cada integrante. Comparte su contraseña por un canal privado.';
  $('access-submit').textContent='Habilitar cuenta ↗';
  $('access-board').hidden=false;$('access-logout').hidden=false;
 }
}
async function accountRequest(action,email,password){
 const session=action==='bootstrap'?null:await api.session();
 const headers={'Content-Type':'application/json','apikey':config.supabasePublishableKey};
 if(session?.access_token)headers.Authorization='Bearer '+session.access_token;
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),20000);
 try{
  const response=await fetch(config.supabaseUrl+'/functions/v1/rifa-accounts',{
   method:'POST',headers,body:JSON.stringify({action,email,password,...(action==='bootstrap'?{token}:{})}),signal:controller.signal
  });
  const data=await response.json();
  if(!response.ok)throw new Error(data.error||'REQUEST_FAILED');
  return data;
 }finally{clearTimeout(timer);}
}
async function authorize(){
 await accountRequest('status');
 showMode('create-seller');
}
$('access-form').addEventListener('submit',async event=>{
 event.preventDefault();if(busy)return;
 const email=$('access-email').value.trim(),password=$('access-password').value;
 $('access-message').textContent='';$('access-success').hidden=true;
 if(mode!=='login'&&password!==$('access-confirm').value){$('access-message').textContent='Las contraseñas no coinciden.';return;}
 busy=true;$('access-submit').disabled=true;
 try{
  if(mode==='login'){
   await api.signIn(email,password);
   await authorize();
  }else if(mode==='bootstrap'){
   await accountRequest('bootstrap',email,password);
   token='';$('access-form').reset();
   $('access-success').textContent='Tu acceso está creado. El tablero conserva los boletos originales.';
   $('access-success').hidden=false;
   try{await api.signIn(email,password);await authorize();}
   catch{showMode('login');$('access-message').textContent='El acceso ya está creado. Inicia sesión con el correo y contraseña que elegiste.';}
  }else{
   await accountRequest('create-seller',email,password);
   $('access-form').reset();$('access-success').textContent='Acceso habilitado para '+email+'. Ya puede entrar al mismo tablero.';$('access-success').hidden=false;
  }
  $('access-password').value='';$('access-confirm').value='';
 }catch(error){
  const key=String(error.message||error);
  $('access-message').textContent=errors[key]||(/invalid.*credentials/i.test(key)?'Revisa tu correo y contraseña.':'No pudimos confirmar la operación. Revisa la conexión; si creaste tu acceso, prueba entrar al tablero antes de repetir.');
  if(key==='ORGANIZER_REQUIRED'){$('access-board').hidden=false;$('access-logout').hidden=false;}
 }finally{busy=false;$('access-submit').disabled=false;}
});
$('access-logout').addEventListener('click',async()=>{
 try{await api.signOut();$('access-board').hidden=true;$('access-logout').hidden=true;$('access-success').hidden=true;showMode('login');}
 catch{$('access-message').textContent='No pudimos cerrar sesión. Revisa la conexión.';}
});
(async()=>{
 try{
  api=await createBackend(config);
  if(token){showMode('bootstrap');return;}
  const session=await api.session();
  if(session){try{await authorize();return;}catch(error){showMode('login');$('access-message').textContent=errors[error.message]||'Usa la cuenta del organizador.';$('access-board').hidden=false;$('access-logout').hidden=false;return;}}
  showMode('login');
 }catch{$('access-title').textContent='Revisa tu conexión';$('access-description').textContent='No pudimos conectar con el sistema de accesos. Recarga esta página cuando tengas internet.';}
})();
