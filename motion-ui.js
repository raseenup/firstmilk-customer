/* Keep native inputs, buttons and focus. Motion reflects the server-confirmed state. */
(()=>{
'use strict';
const $=id=>document.getElementById(id);
const reduced=window.matchMedia('(prefers-reduced-motion: reduce)');
let activeRating=null,authTimer;
const rated=new Set();

function initOTP(input=$('fmv-auth-otp'),fields=$('fmv-auth-otp-fields')){
 if(!input||!fields||fields.querySelector('.fmv-otp-tiles'))return;
 const tiles=document.createElement('div');
 tiles.className='fmv-otp-tiles';tiles.setAttribute('aria-hidden','true');
 const ring=[[0,-31],[28,-16],[28,16],[0,31],[-28,16],[-28,-16]];
 for(const [x,y] of ring){
  const tile=document.createElement('span');
  tile.style.setProperty('--x',x+'px');tile.style.setProperty('--y',y+'px');
  tiles.append(tile);
 }
 input.after(tiles);input.classList.add('fmv-otp-input');
 function sync(){
  const code=input.value.replace(/[^0-9]/g,'').slice(0,6);
  [...tiles.children].forEach((tile,i)=>{
   const value=code[i]||'';
   if(tile.textContent!==value){
    tile.textContent=value;
    if(value&&!reduced.matches&&tile.animate)tile.animate([{scale:'.8',opacity:.5,rotate:'-6deg'},{scale:'1.06',opacity:1},{scale:'1'}],{duration:260});
   }
   tile.classList.toggle('is-current',i===Math.min(input.selectionStart??code.length,5));
  });
 }
 for(const name of ['input','focus','keyup','click','select'])input.addEventListener(name,sync);
 input.form.addEventListener('reset',()=>queueMicrotask(sync));
 new MutationObserver(()=>{delete fields.dataset.motion;sync();}).observe(fields,{attributes:true,attributeFilter:['hidden']});
 sync();
}
function otpMotion(state){
 const fields=$('fmv-auth-otp-fields');
 if(fields){
  fields.dataset.motion=state;
  if(!fields.hidden)$('fmv-auth-submit').textContent=state==='verifying'?'Verifying…':'Verify code';
 }
 if(state!=='verified'&&state!=='unlocked')return;
 $('fmv-verification-motion')?.remove();
 const node=document.createElement('div');node.id='fmv-verification-motion';
 node.setAttribute('role','status');
 node.innerHTML='<svg viewBox="0 0 32 32" fill="none" aria-hidden="true"><path d="m8 16 5 5 11-11" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="3"/></svg>';
 node.append(state==='unlocked'?'Passkey verified':'Email verified');
 document.body.append(node);
 clearTimeout(authTimer);authTimer=setTimeout(()=>node.remove(),1650);
}

// Animate a continuous outline with separate leading and trailing edges. The
// central neck narrows as it stretches and closes into a single rounded tab.
function initNav(){
 const nav=document.querySelector('.customer-bottom-nav > div');
 if(!nav||nav.querySelector('.fmv-mercury'))return;
 const marker=document.createElementNS('http://www.w3.org/2000/svg','svg');
 marker.classList.add('fmv-mercury');marker.setAttribute('aria-hidden','true');
 marker.innerHTML=`<defs>
   <linearGradient id="fmv-alloy" x2="0" y2="1">
    <stop stop-color="#fff"/><stop offset=".09" stop-color="#f2f0e9"/>
    <stop offset=".39" stop-color="#cfdbd4"/><stop offset=".52" stop-color="#a6bdbe"/>
    <stop offset=".7" stop-color="#e0f3ba"/><stop offset=".95" stop-color="#b9f12f"/>
    <stop offset="1" stop-color="#789c32"/>
   </linearGradient>
   <linearGradient id="fmv-alloy-edge">
    <stop stop-color="#ffffff" stop-opacity=".9"/><stop offset=".08" stop-color="#fff" stop-opacity="0"/>
    <stop offset=".88" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#0b3048" stop-opacity=".3"/>
   </linearGradient>
  </defs>
  <path fill="url(#fmv-alloy)" stroke="#f2f0e9" stroke-opacity=".7"/>
  <path fill="url(#fmv-alloy-edge)"/>`;
 nav.prepend(marker);
 const buttons=[...nav.querySelectorAll('[data-customer-tab]')];
 let frame=0,position=null,target=null;
 function draw(left,right,height,tension){
  const w=right-left,r=Math.min(21,w/2,height/2),a=left+r,b=right-r;
  const neck=Math.min(height*.41,tension*height*.42),mid=(a+b)/2,p=(b-a)*.23;
  const d=`M${a} 1 C${a+p} 1 ${a+p} ${1+neck} ${mid} ${1+neck} S${b-p} 1 ${b} 1
    Q${right} 1 ${right} ${r} V${height-r} Q${right} ${height-1} ${b} ${height-1}
    C${b-p} ${height-1} ${b-p} ${height-1-neck} ${mid} ${height-1-neck} S${a+p} ${height-1} ${a} ${height-1}
    Q${left} ${height-1} ${left} ${height-r} V${r} Q${left} 1 ${a} 1 Z`;
  for(const path of marker.querySelectorAll('path'))path.setAttribute('d',d);
  position={left,right};

 }
 function sync(snap=false){
  const active=nav.querySelector('button[aria-current="page"]');
  if(!active||!nav.offsetWidth){cancelAnimationFrame(frame);target=position=null;marker.style.display='none';return;}
  marker.style.display='block';
  for(const button of buttons)button.classList.toggle('fmv-on-mercury',button===active);
  const x=active.offsetLeft+1,right=x+active.offsetWidth-2,height=nav.clientHeight;
  if(!snap&&target===x)return;
  target=x;cancelAnimationFrame(frame);
  if(snap||!position||reduced.matches){nav.classList.remove('fmv-flowing');draw(x,right,height,0);return;}
  nav.classList.add('fmv-flowing');
  const start=position,forward=x>start.left,now=performance.now();
  function move(time){
   const t=Math.max(0,Math.min(1,(time-now)/475));
   const ease=v=>v*v*(3-2*v);
   const lead=ease(Math.min(1,t*1.52)),tail=ease(Math.max(0,(t-.31)/.69));
   draw(start.left+(x-start.left)*(forward?tail:lead),start.right+(right-start.right)*(forward?lead:tail),height,Math.sin(Math.PI*t)**2);
   if(t<1)frame=requestAnimationFrame(move);
   else nav.classList.remove('fmv-flowing');
  }
  frame=requestAnimationFrame(move);
 }
 new MutationObserver(()=>sync()).observe(nav,{subtree:true,attributes:true,attributeFilter:['aria-current']});
 if('ResizeObserver' in window)new ResizeObserver(()=>sync(true)).observe(nav);
 window.addEventListener('resize',()=>sync(true),{passive:true});
 document.addEventListener('fmv:authenticated',()=>requestAnimationFrame(()=>sync(true)));
 sync(true);
}

function offerRating(order){
 if(!order?.id||!FMV.user||rated.has(String(order.id))||activeRating?.open)return;
 const id=String(order.id),owner=FMV.user.id;
 const dialog=document.createElement('dialog');
 dialog.className='fmv-rating-dialog';dialog.id='fmv-checkout-rating';dialog.setAttribute('aria-labelledby','fmv-rating-title');
 dialog.innerHTML=`<form class="fmv-rating-form">
   <p class="fmv-rating-kicker"><span aria-hidden="true">✓</span> Order placed</p>
   <h2 id="fmv-rating-title">How was checkout?</h2>
   <p>Rate your ordering experience with First Milk.</p>
   <fieldset><legend class="sr-only">Rate checkout from one to five stars</legend>
     <div class="fmv-liquid-stars"></div>
     <p class="fmv-rating-value" aria-live="polite">Choose a star</p>
   </fieldset>
   <label>Comments <span>(optional)</span><textarea name="comments" maxlength="1000" rows="2" placeholder="What stood out?"></textarea></label>
   <p class="fmv-rating-error" role="alert"></p>
   <div class="fmv-rating-actions"><button type="button" data-skip>Not now</button><button type="submit" disabled>Send rating</button></div>
  </form>`;
 const form=dialog.querySelector('form'),stars=dialog.querySelector('.fmv-liquid-stars');
 const submit=form.querySelector('[type=submit]'),skip=form.querySelector('[data-skip]'),error=form.querySelector('.fmv-rating-error');
 let score=0,busy=false;
 const captions=['Choose a star','Very poor','Poor','Okay','Good','Excellent'];
 function choose(value){
  if(busy)return;
  score=value;
  stars.style.setProperty('--focus',((value-.5)*20)+'%');
  [...stars.children].forEach((item,n)=>{
   item.classList.toggle('is-rated',n<value);
   item.querySelector('input').checked=n+1===value;
  });
  dialog.querySelector('.fmv-rating-value').textContent=value+' / 5  ·  '+captions[value];
  submit.disabled=false;
 }
 for(let i=1;i<=5;i++){
  const label=document.createElement('label');label.className='fmv-star';
  label.innerHTML=`<input type="radio" name="stars" value="${i}" aria-label="${i} out of 5 stars">
    <svg viewBox="0 0 32 32" aria-hidden="true"><path d="m16 3 4.3 8.4 9.2 1.4-6.6 6.6 1.5 9.1-8.4-4.3-8.4 4.3 1.5-9.1-6.6-6.6 9.2-1.4Z" stroke-linejoin="round" stroke-width="1.6"/></svg>`;
  stars.append(label);label.querySelector('input').addEventListener('change',()=>choose(i));
 }
 // Drag a finger across the rail or use native radio buttons with the keyboard.
 let drag=null;
 stars.addEventListener('pointerdown',e=>{if(!busy&&e.isPrimary&&e.button===0)drag={id:e.pointerId,x:e.clientX};});
 stars.addEventListener('pointermove',e=>{
  if(e.pointerId!==drag?.id||!e.buttons||Math.abs(e.clientX-drag.x)<5)return;
  if(!stars.hasPointerCapture(e.pointerId))stars.setPointerCapture(e.pointerId);
  const box=stars.getBoundingClientRect();
  choose(Math.max(1,Math.min(5,1+Math.floor(5*(e.clientX-box.left)/box.width))));
 });
 for(const name of ['pointerup','pointercancel','lostpointercapture'])stars.addEventListener(name,()=>{drag=null;});
 skip.addEventListener('click',()=>dialog.close());
 dialog.addEventListener('cancel',event=>{if(busy)event.preventDefault();});
 dialog.addEventListener('close',()=>{if(activeRating===dialog)activeRating=null;dialog.remove();});
 form.addEventListener('submit',async event=>{
  event.preventDefault();if(busy||!score||FMV.user?.id!==owner)return;
  busy=true;submit.disabled=skip.disabled=form.querySelector('fieldset').disabled=true;
  submit.textContent='Sending…';error.textContent='';
  try{
   const result=await FMV.request('/portal/surveys',{method:'POST',body:{
    checkout_rating:true,ticket_or_order_id:id,csat_score:score,comments:form.elements.comments.value.trim()
   }});
   if(!dialog.isConnected||FMV.user?.id!==owner)return;
   const saved=result?.survey;
   if(saved?.ticket_or_order_id!==id||!saved.checkout_rating)throw new Error('Unable to confirm this rating. Please try again.');
   rated.add(id);
   form.innerHTML='<p class="fmv-rated-success" role="status"></p><h2 id="fmv-rating-title">Thank you!</h2><p>Your rating has been saved.</p><button type="button">Done</button>';
   form.querySelector('[role=status]').textContent='★ '+saved.csat_score+' / 5';
   const done=form.querySelector('button');done.addEventListener('click',()=>dialog.close());done.focus();
  }catch(e){
   if(dialog.isConnected){
    error.textContent=e.message||'Unable to save feedback. Try again.';
    submit.disabled=skip.disabled=form.querySelector('fieldset').disabled=false;submit.textContent='Send rating';
   }
  }finally{busy=false;}
 });
 document.body.append(dialog);activeRating=dialog;dialog.showModal();
}
document.addEventListener('DOMContentLoaded',()=>{initOTP();initNav();});
document.addEventListener('fmv:otp-motion',e=>otpMotion(e.detail));
document.addEventListener('fmv:payment-verified',e=>offerRating(e.detail));
document.addEventListener('fmv:locked',()=>{
 clearTimeout(authTimer);$('fmv-verification-motion')?.remove();
 if(activeRating){activeRating.remove();activeRating=null;}
 rated.clear();
});
window.FMVMotion={offerRating,initOTP};
})();
