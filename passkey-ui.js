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
  const result=await FMV.request(prefix+'/finish',{method:'POST',body:{challenge_id:start.challenge_id,credential:serialize(credential)}});
  button.dataset.stage='verified';return result;
 }finally{setTimeout(()=>{delete button.dataset.stage;},800);}
}
function mount(){
 const fields=$('fmv-auth-credentials'),tabs=$('fmv-auth-fields');
 if(!fields||!tabs||$('fmv-passkey-login'))return;
 const login=document.createElement('button');login.type='button';login.id='fmv-passkey-login';login.className='fmv-passkey-button';login.innerHTML=face+'<span>Sign in with device passkey<small>Face ID, Touch ID or device verification · email OTP follows</small></span>';
 fields.append(login);
 function sync(){login.hidden=$('fmv-tab-signin')?.getAttribute('aria-selected')!=='true';}
 new MutationObserver(sync).observe($('fmv-tab-signin'),{attributes:true,attributeFilter:['aria-selected']});sync();
 login.addEventListener('click',async()=>{if(busy)return;busy=true;login.disabled=true;try{await FMV.passkeySignIn(()=>ceremony('login',login));}finally{busy=false;login.disabled=false;}});
 const attach=()=>{
  const menu=document.querySelector('[data-profile-area="menu"]');if(!menu||$('fmv-passkey-settings'))return;
  const panel=document.createElement('section');panel.id='fmv-passkey-settings';panel.className='fmv-work-card';
  panel.innerHTML='<h3>Device sign-in</h3><p class="fmv-small">Register a passkey after a fresh email-verified sign-in. Device verification does not replace email OTP.</p><button type="button" class="fmv-passkey-button" data-add>'+face+'<span>Set up device passkey</span></button><button type="button" class="fmv-btn secondary" data-revoke>Remove all passkeys</button>';
  menu.querySelector('.fmv-profile-logout')?.before(panel);
  panel.querySelector('[data-add]').addEventListener('click',async e=>{if(busy||!FMV.user)return;const b=e.currentTarget;busy=true;b.disabled=true;try{const r=await ceremony('register',b);FMV.notice(r.message);}catch(error){FMV.notice(error.name==='NotAllowedError'?'Device verification cancelled.':error.message,true);}finally{busy=false;b.disabled=false;}});
  panel.querySelector('[data-revoke]').addEventListener('click',async e=>{if(busy||!FMV.user||!confirm('Remove all device passkeys for this account? Password and email OTP will still work.'))return;const b=e.currentTarget;busy=true;b.disabled=true;try{const r=await FMV.request('/auth/passkey/all',{method:'DELETE'});FMV.notice(r.message);}catch(error){FMV.notice(error.message,true);}finally{busy=false;b.disabled=false;}});
 };
 attach();document.addEventListener('fmv:authenticated',attach);
}
document.addEventListener('DOMContentLoaded',async()=>{
 if(location.origin!==ORIGIN||!window.PublicKeyCredential||!navigator.credentials)return;
 try{if(!await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable())return;const status=await FMV.request('/auth/passkey/status');if(status.enabled===true)mount();}catch{/* Password/OTP remains available. */}
});
})();
