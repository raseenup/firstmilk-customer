/* FMV reference-inspired motion. All authentication and payment decisions remain server-owned. */
(()=>{
'use strict';
const $=id=>document.getElementById(id);
let activeRating=null, rated=new Set(), authTimer;
function initOTP(){
 const input=$('fmv-auth-otp'), fields=$('fmv-auth-otp-fields');
 if(!input||!fields||$('fmv-otp-tiles'))return;
 const tiles=document.createElement('div');tiles.id='fmv-otp-tiles';tiles.setAttribute('aria-hidden','true');
 for(let i=0;i<6;i++){const tile=document.createElement('span');tile.textContent='·';tiles.append(tile);}
 input.after(tiles); input.classList.add('fmv-otp-input');
 function sync(){const code=input.value.replace(/[^0-9]/g,'').slice(0,6);[...tiles.children].forEach((tile,i)=>{const value=code[i]||'·';if(tile.textContent!==value){tile.textContent=value;tile.classList.remove('fmv-digit-enter');void tile.offsetWidth;tile.classList.add('fmv-digit-enter');}tile.classList.toggle('is-filled',i<code.length);});}
 input.addEventListener('input',sync);
 input.addEventListener('focus',sync);input.form?.addEventListener('reset',()=>queueMicrotask(sync));
 new MutationObserver(()=>{if(fields.hidden)fields.removeAttribute('data-motion');sync();}).observe(fields,{attributes:true,attributeFilter:['hidden']});
 tiles.addEventListener('click',()=>input.focus());sync();
}
function otpMotion(state){
 const fields=$('fmv-auth-otp-fields');if(fields)fields.dataset.motion=state;
 if(state!=='verified')return;
 $('fmv-verification-motion')?.remove();
 const node=document.createElement('div');node.id='fmv-verification-motion';node.setAttribute('role','status');node.innerHTML='<span aria-hidden="true">✓</span><strong>Verified successfully</strong>';document.body.append(node);
 clearTimeout(authTimer);authTimer=setTimeout(()=>node.remove(),1800);
}
function initNav(){
 const nav=document.querySelector('.customer-bottom-nav > div');if(!nav||nav.querySelector('.fmv-mercury'))return;
 const marker=document.createElement('span');marker.className='fmv-mercury';marker.setAttribute('aria-hidden','true');nav.prepend(marker);
 function sync(){const active=nav.querySelector('button[aria-current="page"]');if(!active){marker.hidden=true;return;}marker.hidden=false;const x=active.offsetLeft, w=active.offsetWidth;marker.style.width=w+'px';marker.style.transform='translateX('+x+'px)';}
 new MutationObserver(sync).observe(nav,{subtree:true,attributes:true,attributeFilter:['aria-current']});
 if('ResizeObserver' in window)new ResizeObserver(sync).observe(nav);
 window.addEventListener('resize',sync,{passive:true});document.addEventListener('fmv:authenticated',()=>requestAnimationFrame(sync));sync();
}
function offerRating(order){
 if(!order?.id||!FMV.user||rated.has(order.id)||activeRating?.open)return;
 const id=String(order.id),owner=FMV.user.id;
 const dialog=document.createElement('dialog');dialog.className='fmv-rating-dialog';dialog.setAttribute('aria-labelledby','fmv-rating-title');dialog.innerHTML='<form class="fmv-rating-form"><p class="fmv-rating-kicker">FIRST MILK VENTURE</p><h2 id="fmv-rating-title">How was ordering?</h2><p>Rate your shopping experience, not the delivery or product quality.</p><fieldset><legend>Overall experience</legend><div class="fmv-liquid-stars"></div><p class="fmv-rating-value" aria-live="polite">Choose 1–5 stars</p></fieldset><label>How likely are you to recommend us? <select name="nps" required><option value="">Choose 0–10</option></select></label><label>Comments (optional)<textarea name="comments" maxlength="1000" rows="2"></textarea></label><p class="fmv-rating-error" role="alert"></p><div class="fmv-rating-actions"><button type="button" data-skip>Not now</button><button type="submit" disabled>Submit rating</button></div></form>';
 const form=dialog.querySelector('form'), stars=dialog.querySelector('.fmv-liquid-stars'), submit=form.querySelector('[type="submit"]'), error=dialog.querySelector('.fmv-rating-error');let score=0,busy=false;
 for(let i=0;i<=10;i++){const opt=document.createElement('option');opt.value=String(i);opt.textContent=i===0?'0 – Not likely':i===10?'10 – Very likely':String(i);form.elements.nps.append(opt);}
 for(let i=1;i<=5;i++){const label=document.createElement('label');label.className='fmv-star';const radio=document.createElement('input');radio.type='radio';radio.name='stars';radio.value=String(i);radio.setAttribute('aria-label',i+' out of 5 stars');const art=document.createElement('span');art.setAttribute('aria-hidden','true');art.textContent='★';label.append(radio,art);stars.append(label);radio.addEventListener('change',()=>{score=i;[...stars.children].forEach((item,n)=>item.classList.toggle('is-rated',n<i));dialog.querySelector('.fmv-rating-value').textContent=i+' / 5';submit.disabled=false;});}
 dialog.querySelector('[data-skip]').addEventListener('click',()=>dialog.close());
 dialog.addEventListener('cancel',event=>{if(busy)event.preventDefault();});
 dialog.addEventListener('close',()=>{if(activeRating===dialog)activeRating=null;dialog.remove();});
 form.addEventListener('submit',async event=>{
  event.preventDefault();if(busy||!score||form.elements.nps.value===''||FMV.user?.id!==owner)return;
  busy=true;submit.disabled=true;dialog.querySelector('[data-skip]').disabled=true;error.textContent='';
  try{await FMV.request('/portal/surveys',{method:'POST',body:{ticket_or_order_id:id,csat_score:score,nps_score:Number(form.elements.nps.value),comments:form.elements.comments.value.trim()}});
   if(!dialog.isConnected||FMV.user?.id!==owner)return;rated.add(id);
   form.replaceChildren();const message=document.createElement('p');message.className='fmv-rated-success';message.setAttribute('role','status');message.textContent='★ '+score+'.0 · Rating saved';form.append(message);const done=document.createElement('button');done.type='button';done.textContent='Done';done.addEventListener('click',()=>dialog.close());form.append(done);done.focus();
  }catch(e){if(dialog.isConnected)error.textContent=e.message||'Unable to save feedback. Try again.';submit.disabled=false;dialog.querySelector('[data-skip]').disabled=false;}finally{busy=false;}
 });
 document.body.append(dialog);activeRating=dialog;dialog.showModal();
}
document.addEventListener('DOMContentLoaded',()=>{initOTP();initNav();});
document.addEventListener('fmv:otp-motion',e=>otpMotion(e.detail));
document.addEventListener('fmv:locked',()=>{clearTimeout(authTimer);$('fmv-verification-motion')?.remove();if(activeRating){activeRating.remove();activeRating=null;}rated.clear();});
window.FMVMotion={offerRating};
})();
