/** Existing authentication and board shared with the Christmas event. No private keys. */
export async function createBackend(config) {
  const {createClient} = await import('https://esm.sh/@supabase/supabase-js@2.120.1?bundle');
  const memory = new Map();
  const storage = {
    getItem(k) { try { return sessionStorage.getItem(k); } catch { return memory.get(k) ?? null; } },
    setItem(k,v) { try { sessionStorage.setItem(k,v); } catch { memory.set(k,v); } },
    removeItem(k) { try { sessionStorage.removeItem(k); } catch { memory.delete(k); } },
  };
  async function timedFetch(url, options={}) {
    const controller = new AbortController();
    const abort = () => controller.abort();
    if(options.signal?.aborted) abort();
    else options.signal?.addEventListener('abort',abort,{once:true});
    const timer=setTimeout(abort,12000);
    try{return await fetch(url,{...options,signal:controller.signal});}
    finally{clearTimeout(timer);options.signal?.removeEventListener('abort',abort);}
  }
  const client = createClient(config.supabaseUrl,config.supabasePublishableKey,{
    auth:{storage,persistSession:true,autoRefreshToken:true,detectSessionInUrl:false},
    global:{fetch:timedFetch},
  });
  const unwrap = ({data,error}) => {if(error) throw error;return data;};
  return {
    async session(){return unwrap(await client.auth.getSession()).session;},
    async signIn(email,password){return unwrap(await client.auth.signInWithPassword({email,password})).session;},
    async signOut(){unwrap(await client.auth.signOut({scope:'local'}));},
    onSession(fn){const {data}=client.auth.onAuthStateChange((_event,s)=>{setTimeout(()=>fn(s),0);});return ()=>data.subscription.unsubscribe();},
    async board(clientId){return unwrap(await client.rpc('get_board',{p_client:clientId}));},
    async reserve(cell,clientId){return unwrap(await client.rpc('reserve_ticket',{p_cell:cell,p_client:clientId}));},
    async reveal(cell,clientId,token){return unwrap(await client.rpc('reveal_ticket',{p_cell:cell,p_client:clientId,p_token:token}));},
    async release(cell,clientId,token){return unwrap(await client.rpc('release_ticket',{p_cell:cell,p_client:clientId,p_token:token}));},
    subscribe(onChange,onStatus){
      const channel=client.channel('board-'+crypto.randomUUID())
        .on('postgres_changes',{event:'*',schema:'public',table:'tickets'},onChange)
        .on('postgres_changes',{event:'UPDATE',schema:'public',table:'xmas_updates'},onChange)
        .subscribe(status=>onStatus(status==='SUBSCRIBED'));
      return ()=>{client.removeChannel(channel);};
    },
    async drawAccess(){return unwrap(await client.rpc('xmas_access'));},
    async drawState(){return unwrap(await client.rpc('xmas_state'));},
    async closeDraw(confirm,request){return unwrap(await client.rpc('xmas_close',{p_confirm:confirm,p_request:request}));},
    async spinDraw(step,request){return unwrap(await client.rpc('xmas_spin',{p_step:step,p_request:request}));},
    subscribeDraw(onChange,onStatus){
      const channel=client.channel('four-lokoz-'+crypto.randomUUID())
        .on('postgres_changes',{event:'UPDATE',schema:'public',table:'xmas_updates'},onChange)
        .on('postgres_changes',{event:'UPDATE',schema:'public',table:'tickets'},onChange)
        .subscribe(status=>onStatus(status==='SUBSCRIBED'));
      return ()=>{client.removeChannel(channel);};
    },
  };
}
