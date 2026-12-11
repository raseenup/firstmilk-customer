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
async function ceremony(mode,button){
 const prefix='/auth/passkey/'+mode;
 button.dataset.stage='scanning';
 try{
  const start=await FMV.request(prefix+'/options',{method:'POST'});
  const registration=mode==='register';
  const publicKey=options(start.options,registration);
  const credential=registration?await navigator.credentials.create({publicKey}):await navigator.credentials.get({publicKey});
  const result=await FMV.request(prefix+'/finish',{method:'POST',body:{challenge_id:start.challenge_id,credential:serialize(credential),direct_session:!registration}});
  button.dataset.stage='verified';return result;
 }finally{setTimeout(()=>{delete button.dataset.stage;},800);}
}
let supported=false,available=false,active=null,epoch=0;
function mountLogin(){
 const fields=$('fmv-auth-credentials');if(!fields||$('fmv-passkey-login'))return;
 const login=document.createElement('button');login.type='button';login.id='fmv-passkey-login';login.className='fmv-passkey-button';login.innerHTML=face+'<span>Sign in with Face ID / passkey<small>Secure device verification</small></span>';fields.append(login);
 function sync(){login.hidden=!supported||!available||$('fmv-tab-signin')?.getAttribute('aria-selected')!=='true';}
 new MutationObserver(sync).observe($('fmv-tab-signin'),{attributes:true,attributeFilter:['aria-selected']});sync();
 login.addEventListener('click',async()=>{if(busy)return;busy=true;login.disabled=true;try{await FMV.passkeySignIn(()=>ceremony('login',login));}finally{busy=false;login.disabled=false;}});
}
function paint(){
 const toggle=$('fmv-face-toggle');if(!toggle)return;
 toggle.disabled=busy||!available||active===null||!FMV.user||(!supported&&!active);
 toggle.setAttribute('aria-pressed',String(active===true));
 toggle.querySelector('.fmv-toggle-state').textContent=active===null?'—':active?'On':'Off';
 $('fmv-security-device-note').textContent=!available?'Device sign-in is currently unavailable.':active===null?'Checking account security…':active?'Enabled for this account. Switching off removes all registered device passkeys.':!supported?'This browser cannot enroll a device passkey. Password and email OTP remain available.':'Enable after a recent password and email OTP sign-in. Your device may use Face ID, Touch ID or its passcode.';
}
async function refresh(){
 const current=++epoch,owner=FMV.user?.id;active=null;paint();if(!owner||!available)return;
 try{const r=await FMV.request('/auth/passkey/account');if(current===epoch&&FMV.user?.id===owner)active=r.active===true;}
 catch(e){if(current===epoch&&FMV.user?.id===owner&&$('fmv-security-error'))$('fmv-security-error').textContent=e.message;}
 finally{if(current===epoch)paint();}
}
function mountSecurity(){
 const panel=$('fmv-security-area');if(!panel||$('fmv-face-toggle'))return;
 panel.innerHTML='<section class="fmv-work-card fmv-security-card"><h3>Face ID &amp; device sign-in</h3><button type="button" id="fmv-face-toggle" class="fmv-motion-toggle fmv-motion-theme fmv-face-toggle" aria-label="Face ID / device passkey" aria-pressed="false" disabled><span class="fmv-face-label">'+face+'<span>Face ID</span></span><span class="fmv-toggle-track" aria-hidden="true"><span class="fmv-toggle-state">—</span><span class="fmv-toggle-knob"></span></span></button><p id="fmv-security-device-note" class="fmv-small"></p><p id="fmv-security-error" class="fmv-security-error" role="status"></p></section><section class="fmv-work-card fmv-security-card"><h3>Change password</h3><form id="fmv-change-password"><label>Current password<input name="current_password" type="password" autocomplete="current-password" maxlength="128" required></label><label>New password<input name="new_password" type="password" autocomplete="new-password" minlength="10" maxlength="128" required></label><label>Confirm new password<input name="confirm_password" type="password" autocomplete="new-password" minlength="10" maxlength="128" required></label><p class="fmv-small">Use 10–128 characters, including uppercase, lowercase, number and special character. Changing your password signs out all devices and removes existing passkeys.</p><p id="fmv-password-change-error" class="fmv-security-error" role="alert"></p><button type="submit" class="fmv-security-save">Update password</button></form></section>';
 const toggle=$('fmv-face-toggle'),form=$('fmv-change-password');
 toggle.addEventListener('click',async()=>{
  if(busy||!FMV.user||active===null||!available||(!supported&&!active))return;
  const owner=FMV.user.id;
  if(active&&!confirm('Turn off Face ID for this account and remove all registered passkeys? Password and email OTP will still work.'))return;
  busy=true;paint();$('fmv-security-error').textContent='';
  try{const r=active?await FMV.request('/auth/passkey/all',{method:'DELETE'}):await ceremony('register',toggle);if(FMV.user?.id===owner)FMV.notice(r.message);}
  catch(e){if(FMV.user?.id===owner)$('fmv-security-error').textContent=e.name==='NotAllowedError'?'Device verification cancelled.':e.message;}
  finally{busy=false;if(FMV.user?.id===owner)await refresh();}
 });
 form.addEventListener('submit',async event=>{
  event.preventDefault();if(busy||!FMV.user)return;
  const error=$('fmv-password-change-error'),button=form.querySelector('[type=submit]'),owner=FMV.user.id;
  error.textContent='';const current=form.elements.current_password.value,next=form.elements.new_password.value;
  if(next!==form.elements.confirm_password.value){error.textContent='The new passwords do not match.';return;}
  if(!confirm('Change password and sign out all devices? Existing passkeys will be removed.'))return;
  busy=true;button.disabled=true;paint();
  try{const result=await FMV.request('/auth/password/change',{method:'POST',body:{current_password:current,new_password:next}});form.reset();if(FMV.user?.id===owner){await FMV.logout();FMV.notice(result.message);}}
  catch(e){if(FMV.user?.id===owner)error.textContent=e.message;}
  finally{busy=false;button.disabled=false;paint();}
 });
 paint();
}
document.addEventListener('fmv:security-open',()=>{mountSecurity();refresh();});
document.addEventListener('fmv:locked',()=>{epoch++;active=null;$('fmv-change-password')?.reset();for(const id of ['fmv-security-error','fmv-password-change-error'])if($(id))$(id).textContent='';paint();});
document.addEventListener('DOMContentLoaded',async()=>{
 mountSecurity();if(location.origin!==ORIGIN)return;
 try{supported=!!(window.PublicKeyCredential&&navigator.credentials&&await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable());const status=await FMV.request('/auth/passkey/status');available=status.enabled===true;if(available&&supported)mountLogin();if(FMV.user)await refresh();else paint();}catch{paint();}
});
})();
