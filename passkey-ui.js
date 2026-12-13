/* Browser WebAuthn UI. No camera, face images, biometric templates or local secrets. */
(()=>{
'use strict';
const ORIGIN='https://customer.firstmilkventure.com';
const $=id=>document.getElementById(id);
const unpack=s=>Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/').padEnd(Math.ceil(s.length/4)*4,'=')),c=>c.charCodeAt(0));
const pack=b=>{if(b===null||b===undefined)return null;return btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');};
function options(o,registration){
 const p={...o,challenge:unpack(o.challenge)};
 if(registration)p.user={...o.user,id:unpack(o.user.id)};
 for(const key of ['allowCredentials','excludeCredentials'])if(Array.isArray(o[key]))p[key]=o[key].map(c=>({...c,id:unpack(c.id)}));
 return p;
}
function serialize(credential){
 if(!credential)throw new Error('No device credential returned.');
 const response={clientDataJSON:pack(credential.response.clientDataJSON)};
 for(const key of ['attestationObject','authenticatorData','signature','userHandle'])if(key in credential.response)response[key]=pack(credential.response[key]);
 return {id:credential.id,rawId:pack(credential.rawId),type:credential.type,response,clientExtensionResults:credential.getClientExtensionResults()};
}
let busy=false;
const face='<svg viewBox="0 0 64 64" fill="none" aria-hidden="true"><path d="M21 7H13a6 6 0 0 0-6 6v8m36-14h8a6 6 0 0 1 6 6v8M7 43v8a6 6 0 0 0 6 6h8m36-14v8a6 6 0 0 1-6 6h-8" stroke="currentColor" stroke-width="3.5" stroke-linecap="round"/><path d="M22 23v4m20-4v4m-10-4v12h-4m-5 6c5 6 13 6 18 0" stroke="currentColor" stroke-width="3" stroke-linecap="round"/></svg>';
const scanner='<span class="fmv-scanner" aria-hidden="true">'+face+'<i></i></span>';
let available=false,supported=false,active=null,canEnroll=false,epoch=0,loading=false;
let stateMessage='',probe=null;

async function ceremony(mode,button){
 const registration=mode==='register';
 const session=FMV.sessionId;
 const prefix='/auth/passkey/'+mode;
 const label=button.querySelector('[data-face-copy]');
 const original=label.textContent;
 button.dataset.stage='scanning';
 label.textContent='Verifying…';
 try{
  const start=await FMV.request(prefix+'/options',{method:'POST'});
  if(session!==FMV.sessionId)throw new Error('Your session changed. Try again.');
  const publicKey=options(start.options,registration);
  const credential=registration?await navigator.credentials.create({publicKey}):await navigator.credentials.get({publicKey});
  if(session!==FMV.sessionId)throw new Error('Your session changed. Try again.');
  return await FMV.request(prefix+'/finish',{method:'POST',body:{
   challenge_id:start.challenge_id,credential:serialize(credential),direct_session:!registration
  }});
 }catch(e){
  if(e.name==='InvalidStateError')throw new Error('A passkey already exists on this device. Check your saved passkeys.');
  if(e.status===404)throw new Error('Device verification is unavailable. Try again later or use your password.');
  throw e;
 }finally{
  label.textContent=original;
  delete button.dataset.stage;
 }
}

function mountLogin(){
 const fields=$('fmv-auth-credentials');
 if(!fields)return;
 const previous=$('fmv-passkey-login');
 if(previous){
  previous.hidden=previous.nextElementSibling.hidden=$('fmv-tab-signin')?.getAttribute('aria-selected')!=='true';
  return;
 }
 const login=document.createElement('button');
 login.type='button';login.id='fmv-passkey-login';login.className='fmv-passkey-button';
 login.innerHTML=scanner+'<span><span data-face-copy>Sign in with Face ID</span><small>Use your saved passkey</small></span><span aria-hidden="true">→</span>';
 const divider=document.createElement('span');
 divider.className='fmv-password-divider';divider.textContent='or use your password';
 fields.prepend(login,divider);
 function sync(){
  login.hidden=divider.hidden=!supported||!available||$('fmv-tab-signin')?.getAttribute('aria-selected')!=='true';
 }
 new MutationObserver(sync).observe($('fmv-tab-signin'),{attributes:true,attributeFilter:['aria-selected']});sync();
 login.addEventListener('click',async()=>{
  if(busy)return;
  busy=true;login.disabled=true;
  try{await FMV.passkeySignIn(()=>ceremony('login',login));}
  finally{busy=false;login.disabled=false;}
 });
}

async function discover(){
 if(location.origin!==ORIGIN)return;
 if(probe)return probe;
 probe=(async()=>{
  const capability=window.PublicKeyCredential;
  const device=capability&&navigator.credentials
    ? Promise.resolve().then(()=>capability.isUserVerifyingPlatformAuthenticatorAvailable()).catch(()=>false)
    : false;
  const [status,ready]=await Promise.all([FMV.request('/auth/passkey/status'),device]);
  supported=Boolean(ready);
  available=status.enabled===true && status.direct_session===true;
  if(supported&&available)mountLogin();
 })().finally(()=>{probe=null;});
 return probe;
}

function paint(){
 const toggle=$('fmv-face-toggle');if(!toggle)return;
 const expired=active===false&&supported&&!canEnroll;
 toggle.disabled=busy||loading||!available||active===null||!FMV.user||(!supported&&!active)||expired;
 toggle.setAttribute('aria-checked',String(active===true));
 toggle.querySelector('.fmv-toggle-state').textContent=active===null?'':active?'On':'Off';
 toggle.dataset.pending=String(active===null);
 let note;
 if(loading)note='Checking your sign-in settings…';
 else if(stateMessage)note=stateMessage;
 else if(active)note='Sign in without an email code. Switching off Face ID removes all passkeys for this account.';
 else if(!supported)note='This browser can’t set up a passkey. You can still sign in with your password and email code.';
 else if(expired)note='Sign in with your password and email code, then return here within five minutes to enable Face ID.';
 else note='Skip the email code with a passkey. Your device may use Face ID, Touch ID or its passcode.';
 $('fmv-security-device-note').textContent=note;
 $('fmv-security-retry').hidden=loading||!stateMessage||location.origin!==ORIGIN;
 $('fmv-security-signin').hidden=!expired||loading;
 $('fmv-security-area').querySelector('[type=submit]').disabled=busy;
}
async function refresh(){
 const current=++epoch,owner=FMV.user?.id;
 const stillHere=()=>current===epoch&&owner===FMV.user?.id;
 active=null;loading=true;stateMessage='';paint();
 try{
  if(!owner)return;
  if(location.origin!==ORIGIN){
   stateMessage='Open the First Milk customer website in your browser to manage device sign-in.';return;
  }
  if(!available)await discover();
  if(!stillHere())return;
  if(!available){stateMessage='Device sign-in is temporarily unavailable. Your password and email code still work.';return;}
  const account=await FMV.request('/auth/passkey/account',{signal:AbortSignal.timeout(12000)});
  if(!stillHere())return;
  if(typeof account?.active!=='boolean')throw new Error();
  active=account.active;canEnroll=account.can_enroll===true;
 }catch(error){
  if(!stillHere())return;
  if(error.status===401){FMV.lock();return;}
  if(error.status===404){available=false;if($('fmv-passkey-login')){const login=$('fmv-passkey-login');login.hidden=login.nextElementSibling.hidden=true;}}
  stateMessage='Couldn’t load device sign-in. Check your connection and try again.';
 }finally{if(stillHere()){loading=false;paint();}}
}
function resetForm(){
 const form=$('fmv-change-password');
 if(!form)return;
 form.reset();
 for(const field of form.querySelectorAll('input'))field.dispatchEvent(new Event('fmv:hide-password'));
 for(const id of ['fmv-security-error','fmv-password-change-error'])$(id).textContent='';
}
async function toggleFace(){
 const toggle=$('fmv-face-toggle');
 if(busy||toggle.disabled||!FMV.user||active===null||!available)return;
 const owner=FMV.user.id,removing=active;
 if(removing&&!confirm('Turn off Face ID and remove all passkeys for this account? You can still sign in with your password and email code.'))return;
 busy=true;paint();$('fmv-security-error').textContent='';
 try{
  if(removing)await FMV.request('/auth/passkey/all',{method:'DELETE'});
  else await ceremony('register',toggle);
  if(FMV.user?.id!==owner)return;
  active=!removing;
  if(!removing){
   toggle.dataset.stage='verified';
   setTimeout(()=>{if(toggle.dataset.stage==='verified')delete toggle.dataset.stage;},950);
  }
  // The live status paragraph and switch announce success without covering the password form.
 }catch(e){
  if(FMV.user?.id!==owner)return;
  $('fmv-security-error').textContent=e.name==='NotAllowedError'?'Verification cancelled. Face ID is still off.':e.message;
  await refresh();
 }finally{busy=false;paint();}
}
async function changePassword(event){
 event.preventDefault();if(busy||!FMV.user)return;
 const form=event.currentTarget,error=$('fmv-password-change-error'),owner=FMV.user.id;
 error.textContent='';
 const current=form.elements.current_password.value,next=form.elements.new_password.value;
 const warning=FMV.signupPasswordMessage(next);
 if(warning){error.textContent=warning;return;}
 if(next===current){error.textContent='Choose a password different from your current one.';return;}
 if(next!==form.elements.confirm_password.value){error.textContent='The new passwords do not match.';return;}
 if(!confirm('Change your password and sign out on all devices? This also removes your passkeys.'))return;
 busy=true;paint();
 try{
  const result=await FMV.request('/auth/password/change',{method:'POST',body:{current_password:current,new_password:next}});
  if(FMV.user?.id===owner){
   // The server already revoked every session, including this one.
   FMV.lock();$('fmv-auth-message').textContent=result.message;
  }
 }catch(e){
  if(FMV.user?.id===owner)error.textContent=e.status===404?'Password changes are temporarily unavailable. Try again shortly.':e.message;
 }finally{busy=false;paint();}
}
function mountSecurity(){
 const panel=$('fmv-security-area');if(!panel||$('fmv-face-toggle'))return;
 panel.innerHTML=`
 <section class="fmv-work-card fmv-security-card">
  <button type="button" id="fmv-face-toggle" class="fmv-motion-toggle fmv-face-toggle" role="switch" aria-label="Face ID and passkey sign-in" aria-describedby="fmv-security-device-note" aria-checked="false" disabled>
   <span class="fmv-face-label">${scanner}<span><span data-face-copy>Face ID</span><small>Passkey sign-in</small></span></span>
   <span class="fmv-toggle-track" aria-hidden="true"><span class="fmv-toggle-state"></span><span class="fmv-toggle-knob"></span></span>
  </button>
  <p id="fmv-security-device-note" class="fmv-small" role="status"></p>
  <button id="fmv-security-retry" type="button" class="fmv-security-link" hidden>Try again</button>
  <button id="fmv-security-signin" type="button" class="fmv-security-link" hidden>Sign out to verify again</button>
  <p id="fmv-security-error" class="fmv-security-error" role="alert"></p>
 </section>
 <section class="fmv-work-card fmv-security-card">
  <h3>Change password</h3>
  <form id="fmv-change-password">
   <label>Current password<input name="current_password" type="password" autocomplete="current-password" maxlength="128" required></label>
   <label>New password<input name="new_password" type="password" autocomplete="new-password" minlength="10" maxlength="128" aria-describedby="fmv-new-password-rules" required></label>
   <p id="fmv-new-password-rules" class="fmv-small">Use 10–128 characters with uppercase and lowercase letters, a number and a symbol.</p>
   <label>Confirm new password<input name="confirm_password" type="password" autocomplete="new-password" minlength="10" maxlength="128" required></label>
   <p class="fmv-small">Changing your password signs you out on all devices and removes your passkeys.</p>
   <p id="fmv-password-change-error" class="fmv-security-error" role="alert"></p>
   <button type="submit" class="fmv-security-save">Update password</button>
  </form>
 </section>`;
 $('fmv-security-retry').addEventListener('click',refresh);
 $('fmv-security-signin').addEventListener('click',()=>FMV.logout());
 $('fmv-face-toggle').addEventListener('click',toggleFace);
 $('fmv-change-password').addEventListener('submit',changePassword);
 for(const field of $('fmv-change-password').querySelectorAll('input'))FMV.attachPasswordVisibility(field);
 new MutationObserver(()=>{if(panel.hidden)resetForm();}).observe(panel,{attributes:true,attributeFilter:['hidden']});
}
document.addEventListener('fmv:security-open',()=>{mountSecurity();if(!busy)refresh();});
document.addEventListener('fmv:locked',()=>{
 epoch++;active=null;loading=false;resetForm();paint();
 if(!available)discover().catch(()=>{});
});
document.addEventListener('DOMContentLoaded',()=>{mountSecurity();discover().catch(()=>{});});
window.addEventListener('online',()=>{if(!available)discover().catch(()=>{});});
})();
