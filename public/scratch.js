/** No se borra la cubierta antes de la confirmación irreversible del servidor. */
export class ScratchExperience {
  constructor({reveal,onClose}) {
    this.reveal=reveal;this.onClose=onClose;
    this.dialog=document.querySelector('#scratch-dialog');this.canvas=document.querySelector('#scratch-canvas');
    this.particlesCanvas=document.querySelector('#particles');this.window=document.querySelector('#scratch-window');
    this.hint=document.querySelector('#scratch-hint');this.error=document.querySelector('#scratch-error');
    this.prize=document.querySelector('#prize');this.amount=document.querySelector('#prize-amount');
    this.skip=document.querySelector('#accessible-reveal');this.back=document.querySelector('#return-board');
    this.closeButton=document.querySelector('#close-scratch');
    this.reduce=matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.canvas.addEventListener('pointerdown',e=>this.pointerDown(e));
    this.canvas.addEventListener('pointermove',e=>this.pointerMove(e));
    for(const name of ['pointerup','pointercancel','lostpointercapture'])this.canvas.addEventListener(name,()=>{this.pointer=null;});
    this.dialog.addEventListener('cancel',e=>{e.preventDefault();this.close();});
    this.closeButton.addEventListener('click',()=>this.close());this.back.addEventListener('click',()=>this.close());
    this.skip.addEventListener('click',async()=>{const generation=this.generation;try{await this.ensureRevealed();if(this.generation===generation)this.finish();}catch{}});
    this.observer=new ResizeObserver(()=>{if(this.dialog.open)this.resize();});this.observer.observe(this.window);
    this.particles=[];this.frame=0;
  }
  open(ticket) {
    this.generation=(this.generation||0)+1;this.ticket=ticket;this.started=false;this.committed=false;this.pending=null;this.done=false;
    this.coverage=new Set();this.pointer=null;this.lastHaptic=0;this.particles=[];
    this.canvas.width=1;this.canvas.height=1;this.ctx=null;
    this.canvas.classList.remove('finished');this.dialog.classList.remove('celebrate');
    this.prize.className='prize';this.amount.textContent='';this.error.textContent='';
    this.hint.textContent='Desliza de lado a lado y descubre tu aportación';
    this.skip.hidden=false;this.skip.disabled=false;this.back.hidden=true;this.closeButton.disabled=false;
    document.querySelector('#ticket-cell').textContent='BOLETO '+ticket.cell;
    document.querySelector('#ticket-number').textContent=ticket.cell;
    this.dialog.showModal();document.body.style.overflow='hidden';this.resize();
    if(Number.isInteger(ticket.amount)){this.committed=true;this.setAmount(ticket.amount);this.finish(false);}
    this.closeButton.focus({preventScroll:true});
  }
  resize(){
    const rect=this.window.getBoundingClientRect();if(rect.width<1||rect.height<1)return;
    const dpr=Math.min(window.devicePixelRatio||1,2),w=Math.round(rect.width*dpr),h=Math.round(rect.height*dpr);
    if(this.canvas.width===w&&this.canvas.height===h&&this.ctx)return;
    let saved=null;
    if(this.ctx&&this.canvas.width>1){saved=document.createElement('canvas');saved.width=this.canvas.width;saved.height=this.canvas.height;saved.getContext('2d').drawImage(this.canvas,0,0);}
    this.width=rect.width;this.height=rect.height;this.dpr=dpr;
    this.canvas.width=w;this.canvas.height=h;this.particlesCanvas.width=w;this.particlesCanvas.height=h;
    this.ctx=this.canvas.getContext('2d');this.ctx.scale(dpr,dpr);
    if(saved)this.ctx.drawImage(saved,0,0,this.width,this.height);else this.drawFoil();
  }
  drawFoil(){
    const c=this.ctx,w=this.width,h=this.height;c.globalCompositeOperation='source-over';
    const gold=c.createLinearGradient(0,0,w,h);
    gold.addColorStop(0,'#b68c49');gold.addColorStop(.23,'#e8c985');gold.addColorStop(.45,'#f3dea1');gold.addColorStop(.7,'#c7a15f');gold.addColorStop(1,'#e2c17e');
    c.fillStyle=gold;c.fillRect(0,0,w,h);c.lineWidth=.5;
    for(let x=-h;x<w+h;x+=3){c.strokeStyle=x%2?'#704d191a':'#fff9df2e';c.beginPath();c.moveTo(x,0);c.lineTo(x+h,h);c.stroke();}
    c.strokeStyle='#86602e55';c.strokeRect(10,10,w-20,h-20);
    c.fillStyle='#65451e';c.textAlign='center';c.textBaseline='middle';
    c.font='27px Georgia, serif';c.fillText('✦',w/2,h*.30);
    c.font='600 '+(w<400?13:17)+'px Arial, sans-serif';c.fillText('RASPA Y DESCUBRE',w/2,h*.53);
    c.font='12px Arial, sans-serif';c.fillText('←    TU PRÓXIMO DESTINO    →',w/2,h*.72);
  }
  point(e){const r=this.canvas.getBoundingClientRect();return {x:e.clientX-r.left,y:e.clientY-r.top};}
  pointerDown(e){
    if(this.done||this.pointer||e.button!==0||e.isPrimary===false)return;
    e.preventDefault();
    this.pointer={id:e.pointerId,start:this.point(e),last:this.point(e),current:this.point(e)};
    try{this.canvas.setPointerCapture(e.pointerId);}catch{}
  }
  async pointerMove(e){
    const p=this.pointer;
    if(!p||p.id!==e.pointerId||this.done)return;
    e.preventDefault();p.current=this.point(e);
    const dx=p.current.x-p.last.x,dy=p.current.y-p.last.y;
    if(Math.hypot(dx,dy)<3)return;
    if(Math.abs(dx)<Math.abs(dy)*.8){this.hint.textContent='Desliza horizontalmente ← →';p.last=p.current;p.start=p.current;return;}
    const generation=this.generation;
    try{
      if(!this.committed)await this.ensureRevealed();
      if(this.generation!==generation||this.pointer!==p||this.done)return;
      const point=p.current;
      this.erase(p.last,point);
      if(this.pointer===p)p.last=point;
    }catch{}
  }
  async ensureRevealed(){
    if(this.committed)return;if(this.pending)return this.pending;
    const generation=this.generation,ticket=this.ticket;
    this.started=true;this.closeButton.disabled=true;this.skip.disabled=true;
    this.error.textContent='';this.hint.textContent='Tu momento está por comenzar…';
    this.pending=(async()=>{
      try{
        const result=await this.reveal(ticket);
        if(generation!==this.generation||!this.dialog.open)return;
        if(result.cell!==ticket.cell||!Number.isInteger(result.amount)||result.amount<1||result.amount>200)throw new Error('INVALID_RESPONSE');
        this.committed=true;this.setAmount(result.amount);this.hint.textContent='Sigue deslizando de lado a lado';
      }catch(error){
        if(generation!==this.generation)return;
        this.error.textContent=error.friendly||'No pudimos confirmar la conexión. Reintenta o vuelve al tablero para comprobar tu boleto.';
        this.hint.textContent='Tu boleto permanece protegido';throw error;
      }finally{if(generation===this.generation){this.closeButton.disabled=false;this.skip.disabled=false;this.pending=null;}}
    })();
    return this.pending;
  }
  setAmount(amount){this.amount.textContent='$'+amount;this.prize.classList.add('ready');}
  erase(a,b){
    if(!this.committed||this.done)return;
    const c=this.ctx,r=Math.min(31,this.width*.085);
    c.globalCompositeOperation='destination-out';c.lineWidth=r*2;c.lineCap='round';c.lineJoin='round';
    c.beginPath();c.moveTo(a.x,a.y);c.lineTo(b.x,b.y);c.stroke();
    c.beginPath();c.arc(b.x,b.y,r,0,Math.PI*2);c.fill();
    const dx=b.x-a.x,dy=b.y-a.y,l2=dx*dx+dy*dy;
    for(let y=0;y<24;y++)for(let x=0;x<48;x++){
      const px=(x+.5)*this.width/48,py=(y+.5)*this.height/24;
      const t=l2?Math.max(0,Math.min(1,((px-a.x)*dx+(py-a.y)*dy)/l2)):0;
      if((px-a.x-t*dx)**2+(py-a.y-t*dy)**2<r*r)this.coverage.add(y*48+x);
    }
    this.emit(b);
    if(!this.reduce&&performance.now()-this.lastHaptic>120){navigator.vibrate?.(8);this.lastHaptic=performance.now();}
    if(this.coverage.size/(48*24)>.56)this.finish();
  }
  emit(point){
    if(this.reduce)return;
    for(let i=0;i<5;i++)this.particles.push({x:point.x,y:point.y,vx:(Math.random()-.5)*2.8,vy:-Math.random()*3,life:1,size:Math.random()*2+1});
    this.particles=this.particles.slice(-100);if(!this.frame)this.animateParticles();
  }
  animateParticles(){
    const c=this.particlesCanvas.getContext('2d');c.setTransform(this.dpr,0,0,this.dpr,0,0);c.clearRect(0,0,this.width,this.height);
    for(const p of this.particles){p.x+=p.vx;p.y+=p.vy;p.vy+=.12;p.life-=.035;c.globalAlpha=Math.max(0,p.life);c.fillStyle='#ffe3a0';c.fillRect(p.x,p.y,p.size,p.size*.6);}
    c.globalAlpha=1;this.particles=this.particles.filter(p=>p.life>0);
    if(this.particles.length&&this.dialog.open)this.frame=requestAnimationFrame(()=>this.animateParticles());else this.frame=0;
  }
  finish(animate=true){
    if(!this.committed||this.done)return;
    this.done=true;this.pointer=null;this.canvas.classList.add('finished');
    if(animate&&!this.reduce){this.prize.classList.add('celebrate');this.dialog.classList.add('celebrate');navigator.vibrate?.([15,35,20]);}
    this.skip.hidden=true;this.back.hidden=false;this.hint.textContent='Gracias. Este viaje también lleva un poquito de ti.';this.error.textContent='';
  }
  close(force=false){
    if(!this.dialog.open||this.pending&&!force)return;
    const ticket=this.ticket,started=this.started,committed=this.committed;
    this.generation++;this.dialog.close();document.body.style.overflow='';this.pointer=null;
    cancelAnimationFrame(this.frame);this.frame=0;this.onClose({ticket,started,committed});
  }
}
