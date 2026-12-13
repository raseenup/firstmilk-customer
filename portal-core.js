/* Shared security, API access, entry gate and revision polling for all three portals. */
(() => {
  'use strict';
  const configured = window.FMV_CONFIG?.apiBase;
  const apiBase = (configured || (location.protocol === 'file:' ? 'http://localhost:8000' : location.origin)).replace(/\/$/, '');
  if (location.protocol === 'https:' && !apiBase.startsWith('https://')) throw new Error('The API must use HTTPS.');
  const nativeFetch = window.fetch.bind(window);
  const portal = () => document.body?.dataset.portal || 'customer';
  let user = null, revision = null, syncTimer = null, challenge = null, authMode = 'signin', lastActivity = Date.now(), authBusy = false;
  const apiOrigin = new URL(apiBase).origin;
  // The production portals and API share an HTTPS site. Standalone native
  // and cross-site development builds keep their bearer in process memory.
  const cookieSession = location.origin === apiOrigin ||
    (location.protocol === 'https:' && location.hostname.endsWith('.firstmilkventure.com') &&
      apiOrigin === 'https://backend.firstmilkventure.com') || window.FMV_CONFIG?.browserCookies === true;
  const sessionKey = () => 'fmv_session_id_' + portal();
  let memoryBearer = '', memoryId = '';
  const sessionId = () => cookieSession ? (sessionStorage.getItem(sessionKey()) || '') : memoryId;

  // Remove credentials written by earlier releases, including pre-OTP shared keys.
  for (const role of ['customer', 'driver', 'admin']) sessionStorage.removeItem('fmv_session_' + role);
  try {
    for (const key of ['customer_token','customer_email','customer_phone','customer_name','customer_address',
                       'driver_key','driver_profile','shift_id','driver_manifest_cache','admin_key','admin_role']) {
      localStorage.removeItem(key);
    }
  } catch { /* Some browsers disable local storage entirely. */ }

  function acceptSession(result) {
    if (!/^SES-[0-9a-f]{20}$/.test(result.session_id || '') || result.user?.portal !== portal()) return false;
    if (cookieSession) {
      if (result.access_token) return false;
      sessionStorage.setItem(sessionKey(), result.session_id);
    } else {
      if (!result.access_token) return false;
      memoryBearer = result.access_token;
      memoryId = result.session_id;
    }
    return true;
  }

  function sessionFetch(input, options = {}) {
    const url = new URL(typeof input === 'string' ? input : (input.url || String(input)), location.href);
    if (url.origin !== apiOrigin) throw new Error('Invalid API destination.');
    const source = typeof Request !== 'undefined' && input instanceof Request ? input.headers : undefined;
    const headers = new Headers(options.headers || source);
    for (const name of ['Authorization','X-Admin-Key','X-Admin-Role','X-Driver-Key','X-FMV-Portal','X-FMV-Session']) {
      headers.delete(name);
    }
    if (cookieSession) {
      headers.set('X-FMV-Portal', portal());
      const id = sessionId();
      if (id) headers.set('X-FMV-Session', id);
    } else if (memoryBearer) {
      headers.set('Authorization', 'Bearer ' + memoryBearer);
    }
    return nativeFetch(input, {...options, headers, credentials:cookieSession ? 'include' : 'omit', redirect:'error'});
  }
  // Optional identification convenience only. No passwords, OTPs or tokens in
  // localStorage, and no implicit sign-in after a deliberate sign-out.
  const REMEMBER_IDENTIFIER_KEY='fmv_remember_identifier_customer_v1';
  function rememberedIdentifier(){
    if(portal()!=='customer')return '';
    try{
      const identifier=localStorage.getItem(REMEMBER_IDENTIFIER_KEY) || '';
      return identifier.length<=254?identifier:'';
    }catch(error){return '';}
  }
  function fillRememberedIdentifier(){
    if(portal()!=='customer')return;
    const input=document.getElementById('fmv-auth-identifier');
    const checkbox=document.getElementById('fmv-remember-identifier');
    if(!input || !checkbox)return;
    const saved=rememberedIdentifier();
    checkbox.checked=!!saved;
    const help=document.querySelector('.fmv-remember-identifier-help');
    if(help)help.hidden=!saved||authMode!=='signin'||!!challenge;
    if(authMode==='signin' && !challenge && saved)input.value=saved;
  }
  function persistRememberedIdentifier(){
    if(portal()!=='customer')return;
    const checkbox=document.getElementById('fmv-remember-identifier');
    if(!checkbox)return;
    try{
      if(checkbox.checked){
        const identifier=val('fmv-auth-identifier');
        if(identifier && identifier.length<=254)localStorage.setItem(REMEMBER_IDENTIFIER_KEY,identifier);
      }else{
        localStorage.removeItem(REMEMBER_IDENTIFIER_KEY);
      }
    }catch(error){/* Storage may be blocked: sign-in still works. */}
  }
  const pendingKey = () => 'fmv_pending_auth_' + portal();
  let pending = null, challengeClock = null, challengeTimer = null, resendBusy = false, expiredNotice = false;
  let authGeneration = 0, restoreBusy = false, hiddenAt = null;
  const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const val = id => document.getElementById(id)?.value?.trim() || '';
  const moneyFormat = new Intl.NumberFormat('en-IN', {style:'currency',currency:'INR'});
  const money = amount => moneyFormat.format(Number(amount || 0));
  let rendered = new WeakMap();
  function setHTML(id,html,force=false){
    const el=document.getElementById(id);if(!el)return;
    const previous=rendered.get(el);
    // Preserve focus, quantity choices, open details and media on unchanged data.
    if(!force && previous && previous.html===html && previous.first===el.firstChild && previous.last===el.lastChild && previous.count===el.childNodes.length)return;
    el.innerHTML=html;
    rendered.set(el,{html,first:el.firstChild,last:el.lastChild,count:el.childNodes.length});
  }
  function dismissNotice(){
    for(const id of ['fmv-notice','fmv-cart-status']){
      const el=document.getElementById(id);
      if(el){clearTimeout(el.dismissTimer);el.hidden=true;el.textContent='';}
    }
  }
  function notice(message, error=false) {
    // Keep cart feedback in the checkout flow, never over the delivery controls.
    const cartStatus=document.querySelector('#cart-drawer:not(.hidden) #fmv-cart-status');
    let el=cartStatus || document.getElementById('fmv-notice');
    if(!el){el=document.createElement('div');el.id='fmv-notice';el.setAttribute('role','status');document.body.append(el);}
    el.className=(cartStatus?'':'fmv-notice')+(error?' error':'');
    el.hidden=false;el.textContent=message;
    if(cartStatus && error)el.scrollIntoView?.({block:'nearest'});
    clearTimeout(el.dismissTimer);
    el.dismissTimer=setTimeout(()=>{el.hidden=true;el.textContent='';},error || message.length>42?8000:2800);
  }
  function validationMessage(data, status) {
    if(typeof data?.detail==='string') return data.detail;
    const labels={email:'Email address',identifier:'Email or mobile',password:'Password',new_password:'New password',full_name:'Full name',phone:'Mobile number',address:'Delivery address',invitation:'Administrator invitation',portal:'Portal',otp:'Verification code',challenge_id:'Verification session',quantity:'Quantity'};
    const messages=Array.isArray(data?.detail)?data.detail.map(issue=>{
      if(!issue || typeof issue!=='object') return '';
      const field=Array.isArray(issue.loc)?[...issue.loc].reverse().find(part=>typeof part==='string' && Object.hasOwn(labels,part)):undefined;
      const label=labels[field] || 'This field';
      const message=typeof issue.msg==='string'?issue.msg:'';
      if(issue.type==='missing') return field?label+' is required.':'Please complete the required fields.';
      if(issue.type==='string_too_short'){
        const minimum=message.match(/at least (\d+) characters?/i)?.[1];
        return minimum?label+' must contain at least '+minimum+(Number(minimum)===1?' character.':' characters.'):label+' is too short.';
      }
      if(issue.type==='string_too_long'){
        const maximum=message.match(/at most (\d+) characters?/i)?.[1];
        return maximum?label+' must contain no more than '+maximum+(Number(maximum)===1?' character.':' characters.'):label+' is too long.';
      }
      if(field==='email') return 'Enter a valid email address.';
      if(field==='otp') return 'Enter the six-digit verification code from your email.';
      if(field==='phone') return 'Enter a valid Indian mobile number.';
      if(issue.type==='int_parsing' || issue.type==='int_type') return label+' must be a whole number.';
      return field?label+' is invalid. Please check it and try again.':'Please check the form fields and try again.';
    }).filter(Boolean):[];
    return messages.length?[...new Set(messages)].join(' '):'The request could not be completed ('+status+').';
  }
  const PASSWORD_RULE_HINT='Use 10–128 characters with at least one uppercase letter (A–Z), one lowercase letter (a–z), one digit (0–9), and one special character (e.g., !@#).';
  function signupPasswordMessage(password) {
    const length=Array.from(password).length;
    if(length<10) return 'Password must contain at least 10 characters.';
    if(length>128) return 'Password must contain no more than 128 characters.';
    if(!/[A-Z]/.test(password)) return 'Include at least one uppercase letter (A–Z).';
    if(!/[a-z]/.test(password)) return 'Include at least one lowercase letter (a–z).';
    if(!/[0-9]/.test(password)) return 'Include at least one digit (0–9).';
    if(!/[^A-Za-z0-9\s]/.test(password)) return 'Include at least one special character (e.g., !@#).';
    return '';
  }
  function attachPasswordVisibility(input) {
    if(!input || input.dataset.visibilityAttached==='yes')return;
    input.dataset.visibilityAttached='yes';
    if(!input.id)input.id='fmv-password-'+(input.name || 'entry');
    const field=document.createElement('span');field.className='fmv-password-control';
    input.before(field);field.append(input);
    const toggle=document.createElement('button');toggle.type='button';
    toggle.className='fmv-password-visibility';toggle.setAttribute('aria-controls',input.id || input.name);
    const showIcon='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.5-6.5 10-6.5S22 12 22 12s-3.5 6.5-10 6.5S2 12 2 12Z"/><circle cx="12" cy="12" r="2.7"/></svg>';
    const hideIcon='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m3 3 18 18M10.6 5.6A11 11 0 0 1 12 5.5c6.5 0 10 6.5 10 6.5a16 16 0 0 1-3.1 3.8M6.7 6.7C3.6 8.6 2 12 2 12s3.5 6.5 10 6.5c1.7 0 3.1-.4 4.3-1.1"/><path d="M10 10a2.8 2.8 0 0 0 4 4"/></svg>';
    const sync=()=>{
      const visible=input.type==='text';
      const description=({current_password:'current password',new_password:'new password',confirm_password:'password confirmation'})[input.name]||'password';
      toggle.innerHTML=visible?hideIcon:showIcon;
      toggle.setAttribute('aria-pressed',String(visible));
      toggle.setAttribute('aria-label',visible?'Hide '+description:'Show '+description);
      toggle.title=visible?'Hide password':'Show password';
    };
    toggle.addEventListener('click',event=>{
      event.preventDefault();input.type=input.type==='password'?'text':'password';sync();input.focus({preventScroll:true});
    });
    input.addEventListener('fmv:hide-password',()=>{input.type='password';sync();});
    field.append(toggle);sync();
  }
  const reads=new Map(), refreshes=new Map();
  let changeTimer=null, syncFailures=0, mutationEpoch=0, quietPolls=0, pollingSession=null;
  const idleLimit=30*60*1000;
  function checkRequestSession(id){
    if(id && id!==sessionId())throw Object.assign(new Error('Session changed.'),{stale:true});
  }
  async function rawRequest(path, options={}) {
    const headers=new Headers(options.headers || {});
    const requestSession=sessionId();
    if(options.body && typeof options.body !== 'string'){headers.set('Content-Type','application/json');options={...options,body:JSON.stringify(options.body)};}
    let response;
    try{response=await sessionFetch(apiBase+path,{...options,headers,cache:'no-store',signal:options.signal || AbortSignal.timeout(30000)});}
    catch(e){
      if(path!=='/auth/logout')checkRequestSession(requestSession);
      throw new Error('The server could not be reached. Please retry.');
    }
    const contentType=response.headers.get('content-type') || '';
    const data=contentType.includes('json')?await response.json():null;
    // A late error must not affect a different signed-in customer either.
    if(path!=='/auth/logout')checkRequestSession(requestSession);
    if(!response.ok){
      if(response.status===401 && requestSession && !path.startsWith('/auth/') && sessionId()===requestSession) lock();
      const error=new Error(validationMessage(data,response.status));error.status=response.status;
      const numberHeader=name=>{const value=response.headers.get(name);return value!==null && Number.isFinite(Number(value))?Number(value):null;};
      error.timing={server_time:numberHeader('X-Server-Time'),resend_available_at:numberHeader('X-Resend-Available-At'),expires_at:numberHeader('X-OTP-Expires-At'),retry_after:numberHeader('Retry-After')};
      throw error;
    }
    checkRequestSession(requestSession);
    if(user && !['GET','HEAD'].includes((options.method || 'GET').toUpperCase()) && !path.startsWith('/auth/')){
      mutationEpoch++;quietPolls=0;clearTimeout(changeTimer);changeTimer=setTimeout(()=>{if(user)document.dispatchEvent(new CustomEvent('fmv:sync'));},80);
    }
    return data;
  }
  function request(path,options={}){
    const method=(options.method || 'GET').toUpperCase();
    if(method!=='GET' || options.signal)return rawRequest(path,options);
    // Never share a pre-mutation read or a differently shaped request.
    const key=JSON.stringify([sessionId(),mutationEpoch,path,[...new Headers(options.headers || {}).entries()]]);
    if(!reads.has(key))reads.set(key,rawRequest(path,options).finally(()=>reads.delete(key)));
    return reads.get(key);
  }
  async function snapshot(query=''){
    // If a controller already started a full refresh after a write, do not
    // enqueue another one when the network takes longer than the debounce.
    if(!query)clearTimeout(changeTimer);
    const epoch=mutationEpoch;
    const data=await request('/portal/snapshot'+query);
    if(epoch!==mutationEpoch)return snapshot(query);
    if(user){
      Object.assign(user,data.user);revision=data.revision;window.FMVWorkspace?.onSnapshot(data);
    }
    return data;
  }
  function refresh(name,action){
    if(refreshes.has(name)){const current=refreshes.get(name);current.again=true;return current.promise;}
    const current={again:false},activeSession=sessionId();refreshes.set(name,current);
    current.promise=(async()=>{do{current.again=false;await action();}while(current.again && user && sessionId()===activeSession);})()
      .finally(()=>{if(refreshes.get(name)===current)refreshes.delete(name);});
    return current.promise;
  }
  function scheduleSync(delay=1000){
    clearTimeout(syncTimer);
    if(user && !document.hidden && navigator.onLine!==false)
      syncTimer=setTimeout(pollSync,Math.min(delay,Math.max(0,lastActivity+idleLimit-Date.now())));
  }
  function syncNow(){
    quietPolls=0;
    if(user && Date.now()-lastActivity>=idleLimit){void logout();return;}
    scheduleSync(0);
  }
  async function pollSync(){
    if(!user || document.hidden || navigator.onLine===false)return;
    const syncSession=sessionId();
    if(Date.now()-lastActivity>=idleLimit){await logout();return;}
    if(pollingSession===syncSession)return;
    pollingSession=syncSession;
    try{
      const data=await request('/sync');
      if(syncFailures)notice('Connection restored. Your records are updating.');
      syncFailures=0;
      const live=portal()!=='customer' || document.querySelector('#fmv-order-chat[open],[data-profile-area="orders"]:not([hidden])');
      quietPolls=live || revision!==data.revision?0:Math.min(quietPolls+1,3);
      // Only acknowledge the revision after a successful snapshot.
      if(revision!==data.revision)document.dispatchEvent(new CustomEvent('fmv:sync'));
    }catch(error){
      if(user && !error.stale && !syncFailures++)notice(error.message,true);
    }finally{
      if(pollingSession===syncSession)pollingSession=null;
      if(user && sessionId()===syncSession)
        scheduleSync(syncFailures?Math.min(30000,1000*2**Math.min(syncFailures,5)):1000*2**quietPolls);
    }
  }
  // Retained module functions that still call fetch receive the same scoped session.
  window.fetch=(input,options={})=>{
    const url=new URL(typeof input==='string'?input:(input.url || String(input)),location.href);
    return url.origin===apiOrigin ? sessionFetch(input,options) : nativeFetch(input,options);
  };
  function gateMessage(message,error=false){const e=document.getElementById('fmv-auth-message');if(e){e.textContent=message;e.classList.toggle('error',error);}}
  function hideExistingAccount(){const panel=document.getElementById('fmv-existing-account');if(panel)panel.hidden=true;}
  function showExistingAccount(message){
    const panel=document.getElementById('fmv-existing-account');
    if(!panel){gateMessage(message,true);return;}
    document.getElementById('fmv-existing-account-message').textContent=message;
    panel.hidden=false;gateMessage('');
  }
  function clearChallenge(){
    challenge=null;pending=null;challengeClock=null;expiredNotice=false;
    clearInterval(challengeTimer);challengeTimer=null;sessionStorage.removeItem(pendingKey());
  }
  function challengeNow(){
    return pending.server_time+(challengeClock.elapsed+Math.max(0,performance.now()-challengeClock.monotonic))/1000;
  }
  function updateChallengeClock(){
    const button=document.getElementById('fmv-resend');if(!button)return;
    if(!challenge || !pending){button.disabled=true;button.textContent='Resend code';document.getElementById('fmv-auth-submit').disabled=authBusy || resendBusy;return;}
    const now=challengeNow(),seconds=Math.max(0,Math.ceil(pending.resend_available_at-now)),expired=now>=pending.expires_at;
    button.disabled=authBusy || resendBusy || seconds>0 || expired;
    button.textContent=expired?'Code expired':resendBusy?'Sending code…':seconds?'Resend code in '+String(Math.floor(seconds/60)).padStart(2,'0')+':'+String(seconds%60).padStart(2,'0'):'Resend code';
    document.getElementById('fmv-auth-submit').disabled=authBusy || resendBusy || expired;
    if(expired && !expiredNotice){expiredNotice=true;gateMessage('Verification code expired. Choose Start again to sign in or sign up.',true);}
  }
  function useChallenge(data,restored=false){
    if(typeof data.challenge_id!=='string' || !data.challenge_id)throw new Error('The verification request could not be confirmed. Please try again.');
    const finite=value=>typeof value==='number' && Number.isFinite(value);
    const server=finite(data.server_time)?data.server_time:Date.now()/1000;
    challenge=data.challenge_id;
    // Persist only challenge identity, portal/mode and timing, never form input.
    pending={portal:portal(),mode:authMode,challenge_id:challenge,server_time:server,
      resend_available_at:finite(data.resend_available_at)?data.resend_available_at:server+60,
      expires_at:finite(data.expires_at)?data.expires_at:server+(finite(data.expires_in)?data.expires_in:300),
      received_at:restored?data.received_at:Date.now()};
    challengeClock={monotonic:performance.now(),elapsed:restored?Math.max(0,Date.now()-pending.received_at):0};
    hiddenAt=document.hidden?Date.now():null;
    sessionStorage.setItem(pendingKey(),JSON.stringify(pending));expiredNotice=false;
    clearInterval(challengeTimer);challengeTimer=setInterval(updateChallengeClock,250);
    renderAuth();
  }
  function restoreChallenge(){
    try{
      const data=JSON.parse(sessionStorage.getItem(pendingKey()) || 'null');
      if(!data)return false;
      if(data.portal!==portal() || !['signin','signup'].includes(data.mode) || typeof data.challenge_id!=='string' || !data.challenge_id || data.challenge_id.length>200 || !['server_time','resend_available_at','expires_at','received_at'].every(key=>typeof data[key]==='number' && Number.isFinite(data[key])) || data.expires_at<data.server_time)throw new Error('Invalid pending verification.');
      authMode=data.mode;useChallenge(data,true);return true;
    }catch(e){clearChallenge();return false;}
  }
  function authFieldsVisible(visible){
    const fields=document.getElementById('fmv-auth-fields'),check=document.getElementById('fmv-session-check');
    if(fields)fields.hidden=!visible;if(check)check.hidden=visible;
  }
  function setMode(mode){authGeneration++;authMode=mode;clearChallenge();document.getElementById('fmv-auth-form').reset();
    for(const id of ['fmv-auth-password','fmv-auth-invitation'])document.getElementById(id)?.dispatchEvent(new Event('fmv:hide-password'));
    authFieldsVisible(true);renderAuth();fillRememberedIdentifier();}
  function renderAuth(){
    const signup=authMode==='signup';
    hideExistingAccount();
    const gate=document.getElementById('fmv-auth-gate');
    gate.dataset.step=challenge?'otp':authMode;
    if(portal()==='customer'){
      gate.querySelector('h1').textContent=challenge?'Verify your email':signup?'Create an account':'Welcome back';
      document.getElementById('fmv-auth-subtitle').textContent=challenge?'Enter the six-digit code we emailed you. It expires in five minutes.':'';
      gate.querySelector('.fmv-auth-tabs').hidden=!!challenge;
    }
    document.getElementById('fmv-auth-identifier-label').textContent=signup?'Email address':'Email or mobile';
    document.getElementById('fmv-password-reset').hidden=signup || !!challenge;
    document.getElementById('fmv-signup-fields').hidden=!signup;
    document.getElementById('fmv-auth-otp-fields').hidden=!challenge;
    document.getElementById('fmv-auth-credentials').hidden=!!challenge;
    document.getElementById('fmv-auth-submit').textContent=challenge?'Verify code':signup?'Create account & send code':'Continue with email code';
    document.getElementById('fmv-tab-signin').setAttribute('aria-selected',String(!signup));
    document.getElementById('fmv-tab-signup').setAttribute('aria-selected',String(signup));
    document.getElementById('fmv-auth-name').required=signup && !challenge;
    document.getElementById('fmv-auth-phone').required=signup && !challenge;
    document.getElementById('fmv-auth-address').required=signup && !challenge;
    document.getElementById('fmv-auth-identifier').required=!challenge;
    document.getElementById('fmv-auth-password').required=!challenge;
    document.getElementById('fmv-auth-otp').required=!!challenge;
    document.getElementById('fmv-admin-invite').hidden=portal()!=='admin';
    document.getElementById('fmv-auth-invitation').required=portal()==='admin' && signup && !challenge;
    document.getElementById('fmv-admin-invitation-help').hidden=portal()!=='admin' || !!challenge;
    const input=document.getElementById('fmv-auth-identifier');input.type=signup?'email':'text';input.placeholder=signup?'you@example.com':'Email or Indian mobile';
    const rememberRow=document.getElementById('fmv-remember-identifier-row');
    if(rememberRow){
      rememberRow.hidden=portal()!=='customer' || signup || !!challenge;
      rememberRow.nextElementSibling.hidden=rememberRow.hidden||!document.getElementById('fmv-remember-identifier').checked;
    }
    const passwordInput=document.getElementById('fmv-auth-password');
    passwordInput.placeholder=signup?'At least 10 characters':'Enter your password';
    passwordInput.autocomplete=signup?'new-password':'current-password';
    passwordInput.setCustomValidity('');
    if(signup && !challenge) passwordInput.setAttribute('minlength','10');
    else passwordInput.removeAttribute('minlength');
    const passwordHelp=document.getElementById('fmv-password-help');
    passwordHelp.hidden=!!challenge || !signup;
    passwordHelp.textContent='Use 10–128 characters with uppercase and lowercase letters, a number and a symbol.';
    gateMessage(challenge?'':signup && portal()==='driver'?'Driver accounts need email verification and administrator approval.':signup && portal()==='admin'?'Use the invitation issued for your email address.':'');
    updateChallengeClock();
  }
  async function passkeySignIn(ceremony){
    if(portal()!=='customer'||location.origin!=='https://customer.firstmilkventure.com'||authMode!=='signin'||challenge||authBusy||user)return false;
    const generation=authGeneration;authBusy=true;gateMessage('');updateChallengeClock();
    try{
      const result=await ceremony();
      if(generation!==authGeneration||user)return false;
      if(result.otp_required===false && acceptSession(result)){user=result.user;clearChallenge();unlock();document.dispatchEvent(new CustomEvent('fmv:otp-motion',{detail:'unlocked'}));return true;}
      if(result.otp_required===true && result.challenge_id){useChallenge(result);document.getElementById('fmv-auth-otp').focus();return true;}
      throw new Error('Device sign-in could not be confirmed. Use password and email OTP.');
    }catch(e){if(generation===authGeneration)gateMessage(e.name==='NotAllowedError'?'Device verification cancelled. Use password or try again.':e.message,true);return false;}
    finally{authBusy=false;updateChallengeClock();}
  }
  async function submitAuth(event){
    event.preventDefault();if(authBusy)return;authBusy=true;
    const generation=authGeneration,btn=document.getElementById('fmv-auth-submit');btn.disabled=true;gateMessage('');
    try{
      if(challenge){
        if(challengeNow()>=pending.expires_at)throw new Error('Verification code expired. Choose Start again.');
        document.dispatchEvent(new CustomEvent('fmv:otp-motion',{detail:'verifying'}));
        const result=await request('/auth/verify-otp',{method:'POST',body:{challenge_id:challenge,otp:val('fmv-auth-otp')}});
        if(generation!==authGeneration)return;
        if(result.pending_approval){
          setMode('signin');sessionStorage.setItem('fmv_driver_application_submitted','true');
          const banner=document.getElementById('fmv-driver-submitted');banner.hidden=false;
          document.getElementById('fmv-driver-submitted-message').textContent=result.message;banner.focus();return;
        }
        if(!acceptSession(result))throw new Error('The session could not be confirmed. Start sign-in again.');
        user=result.user;clearChallenge();unlock();
        document.dispatchEvent(new CustomEvent('fmv:otp-motion',{detail:'verified'}));
      }else{
        const signup=authMode==='signup';
        if(signup){const message=signupPasswordMessage(document.getElementById('fmv-auth-password').value);if(message)throw new Error(message);}
        const body=signup?{email:val('fmv-auth-identifier'),password:document.getElementById('fmv-auth-password').value,full_name:val('fmv-auth-name'),phone:val('fmv-auth-phone'),address:val('fmv-auth-address'),invitation:val('fmv-auth-invitation'),portal:portal()}:{identifier:val('fmv-auth-identifier'),password:document.getElementById('fmv-auth-password').value,portal:portal()};
        const result=await request('/auth/'+(signup?'signup':'signin'),{method:'POST',body});
        if(generation!==authGeneration)return;
        // Remember only the user-entered identifier if they explicitly opted in.
        if(!signup)persistRememberedIdentifier();
        document.getElementById('fmv-auth-password').value='';document.getElementById('fmv-auth-password').dispatchEvent(new Event('fmv:hide-password'));useChallenge(result);document.getElementById('fmv-auth-otp').focus();
      }
    }catch(e){if(generation===authGeneration){document.dispatchEvent(new CustomEvent('fmv:otp-motion',{detail:'idle'}));if(!challenge && authMode==='signup' && e.status===409)showExistingAccount(e.message);else gateMessage(e.message,true);}}finally{authBusy=false;btn.disabled=false;updateChallengeClock();}
  }
  function lock(){
    dismissNotice();quietPolls=0;syncFailures=0;pollingSession=null;
    const sessionName=document.getElementById('fmv-session-name');
    if(sessionName)sessionName.textContent='';
    const noticeBar=document.getElementById('fmv-notice');
    if(noticeBar){clearTimeout(noticeBar.dismissTimer);noticeBar.remove();}
    authGeneration++;sessionStorage.removeItem(sessionKey());memoryId='';memoryBearer='';clearChallenge();user=null;clearTimeout(syncTimer);syncTimer=null;clearTimeout(changeTimer);reads.clear();refreshes.clear();rendered=new WeakMap();revision=null;
    document.documentElement.classList.add('fmv-locked');
    document.getElementById('fmv-auth-gate')?.removeAttribute('hidden');
    if(document.getElementById('fmv-session-bar'))document.getElementById('fmv-session-bar').hidden=true;
    if(portal()==='customer'){
      // Clear legacy authentication artefacts from the retired customer UI.
      // Preserve only the opt-in, non-secret identifier.
      try{
        for(const key of ['customer_token','customer_email','customer_phone',
                          'customer_name','customer_address'])localStorage.removeItem(key);
      }catch(error){}
    }
    if(document.getElementById('fmv-auth-form'))setMode('signin');
    document.dispatchEvent(new CustomEvent('fmv:locked'));
  }
  function unlock(){
    clearChallenge();
    document.documentElement.classList.remove('fmv-locked');document.getElementById('fmv-auth-gate').hidden=true;
    document.getElementById('fmv-auth-form').reset();lastActivity=Date.now();
    document.getElementById('fmv-session-bar').hidden=portal()==='customer';
    document.getElementById('fmv-session-name').textContent=(user.full_name || user.email)+' · '+portal();
    document.dispatchEvent(new CustomEvent('fmv:authenticated',{detail:user}));
    sessionStorage.removeItem('fmv_driver_application_submitted');
    scheduleSync();
  }
  async function logout(){
    // Revoke using the original session, then lock locally immediately.
    // A successful server response is intentionally classified as "stale" by
    // rawRequest after the local session is cleared; that expected state is not a
    // revocation failure and must not display a misleading security warning.
    const revocation=sessionId()?request('/auth/logout',{method:'POST'}):Promise.resolve();
    lock();
    try{await revocation;}
    catch(error){
      if(error.stale || [401,403].includes(error.status))return;
      gateMessage('Signed out on this device. Server revocation could not be confirmed. Please retry when your connection is available.',true);
    }
  }
  async function resendCode(){
    updateChallengeClock();if(document.getElementById('fmv-resend').disabled)return;
    const generation=authGeneration;resendBusy=true;updateChallengeClock();
    try{
      const result=await request('/auth/request-otp',{method:'POST',body:{challenge_id:challenge}});
      if(generation!==authGeneration)return;
      document.getElementById('fmv-auth-otp').value='';document.getElementById('fmv-auth-otp').dispatchEvent(new Event('input'));useChallenge(result);gateMessage(result.message || 'A new verification code has been sent.');
    }catch(e){
      if(generation!==authGeneration)return;
      if(e.status===429 && pending){
        const times=e.timing || {},server=times.server_time??challengeNow();
        useChallenge({challenge_id:challenge,server_time:server,resend_available_at:times.resend_available_at??server+(times.retry_after??60),expires_at:times.expires_at??pending.expires_at});
      }
      gateMessage(e.message,true);
    }finally{resendBusy=false;updateChallengeClock();}
  }
  async function restoreSession(){
    if(restoreBusy || !sessionId())return;
    restoreBusy=true;const storedSession=sessionId(),generation=authGeneration;authFieldsVisible(false);
    document.getElementById('fmv-session-status').textContent='Checking your saved session…';
    document.getElementById('fmv-session-retry').hidden=true;document.getElementById('fmv-session-discard').hidden=true;
    try{
      const result=await request('/auth/session');
      if(sessionId()!==storedSession || generation!==authGeneration)return;
      if(result.user && result.user.portal!==portal()){lock();gateMessage('This saved session belongs to a different portal. Please sign in here.',true);return;}
      if(!result.user)throw new Error('The session response could not be confirmed.');
      user=result.user;revision=result.revision;unlock();
    }catch(e){
      if(sessionId()!==storedSession || generation!==authGeneration)return;
      if([401,403].includes(e.status)){lock();gateMessage('Your saved session has expired or was revoked. Please sign in again.',true);}
      else{
        document.getElementById('fmv-session-status').textContent='We could not check your saved session. Your sign-in is kept on this device. Retry when the connection returns.';
        document.getElementById('fmv-session-retry').hidden=false;document.getElementById('fmv-session-discard').hidden=false;
      }
    }finally{restoreBusy=false;}
  }
  async function guard(action){try{return await action();}catch(e){if(!e.stale)notice(e.message,true);return null;}}
  async function download(path,name){
    const session=sessionId();if(!session)throw new Error('Sign in to download the private file.');
    const response=await sessionFetch(apiBase+path,{cache:'no-store',signal:AbortSignal.timeout(30000)});
    checkRequestSession(session);
    if(!response.ok){if(response.status===401)lock();throw new Error('Download is unavailable.');}
    const blob=await response.blob();checkRequestSession(session);
    const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;const disposition=response.headers.get('Content-Disposition') || '';const encodedName=disposition.match(/filename\*=UTF-8''([^;]+)/i);a.download=encodedName?decodeURIComponent(encodedName[1]):name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  async function pay(orderId){
    const purchaseSession=sessionId();
    const details=await request('/payments/create',{method:'POST',body:{order_id:orderId}});
    if(!window.Razorpay){await new Promise((resolve,reject)=>{const s=document.createElement('script');s.src='https://checkout.razorpay.com/v1/checkout.js';s.onload=resolve;s.onerror=()=>reject(new Error('Payment checkout could not be loaded.'));document.head.append(s);});}
    checkRequestSession(purchaseSession);
    await new Promise((resolve,reject)=>{
      const checkout=new window.Razorpay({key:details.key_id,amount:details.amount,currency:'INR',order_id:details.provider_order_id,name:'First Milk Venture',
        prefill:{name:user.full_name,email:user.email,contact:user.phone},
        handler:async response=>{try{checkRequestSession(purchaseSession);await request('/payments/verify',{method:'POST',body:{order_id:orderId,...response}});notice('Payment verified.');document.dispatchEvent(new CustomEvent('fmv:sync'));resolve();}catch(e){reject(e);}},
        modal:{ondismiss:()=>reject(new Error('Payment was not completed. You can resume it from Orders.'))}});
      checkout.on('payment.failed',()=>reject(new Error('Payment failed. Check Orders before retrying.')));checkout.open();
    });
    // Also cover a pending payment completed later from My Orders.
    if(sessionId()===purchaseSession)document.dispatchEvent(new CustomEvent('fmv:payment-verified',{detail:{id:orderId}}));
  }
  function readFile(inputId){return new Promise((resolve,reject)=>{const file=document.getElementById(inputId)?.files?.[0];if(!file){reject(new Error('Choose a file.'));return;}if(file.size>1500000){reject(new Error('Choose a file smaller than 1.5 MB.'));return;}const reader=new FileReader();reader.onerror=()=>reject(new Error('The file could not be read.'));reader.onload=()=>resolve({filename:file.name,mime_type:file.type || 'text/plain',data_base64:String(reader.result).split(',')[1]});reader.readAsDataURL(file);});}
  async function media(path){
    if(!/^\/order-chat-media\/CHATFILE-[a-f0-9]+$/.test(path))throw new Error('Invalid attachment link.');
    const session=sessionId();if(!session)throw new Error('Sign in to view the attachment.');
    const response=await sessionFetch(apiBase+path,{cache:'no-store',signal:AbortSignal.timeout(30000)});
    checkRequestSession(session);
    if(!response.ok){if(response.status===401)lock();throw new Error('This attachment is unavailable or you no longer have access to the order.');}
    const blob=await response.blob();checkRequestSession(session);if(blob.size>1500000 || !/^(image\/jpeg|audio\/(webm|ogg|mp4|mpeg|wav))$/.test(blob.type))throw new Error('Invalid attachment response.');return blob;
  }
  function otpDigits(text){
    const unique=[...new Set(String(text).match(/(?<![0-9])[0-9]{6}(?![0-9])/g) || [])];
    if(unique.length===1)return unique[0];
    if(unique.length>1)return '';
    const grouped=String(text).trim();return /^[0-9\s-]+$/.test(grouped) && grouped.replace(/[^0-9]/g,'').length===6?grouped.replace(/[^0-9]/g,''):'';
  }
  function codeInput(input){
    input.type='text';input.name ||= 'one-time-code';input.autocomplete='one-time-code';input.inputMode='numeric';input.maxLength=6;input.pattern='[0-9]{6}';input.spellcheck=false;input.setAttribute('autocapitalize','off');input.setAttribute('enterkeyhint','done');
    input.addEventListener('paste',event=>{const digits=otpDigits(event.clipboardData?.getData('text') || '');if(digits){event.preventDefault();input.value=digits;input.dispatchEvent(new Event('input',{bubbles:true}));}});
  }
  async function pasteCode(input){
    if(!navigator.clipboard?.readText){input.focus();notice('Touch and hold the code box, then choose Paste.');return;}
    try{const digits=otpDigits(await navigator.clipboard.readText());if(!digits)throw new Error();input.value=digits;input.focus();input.dispatchEvent(new Event('input',{bubbles:true}));}
    catch(error){input.focus();notice('Copy the six-digit code, then touch and hold the code box to paste.',true);}
  }
  function resetPassword(){
    document.getElementById('fmv-reset-dialog')?.remove();
    const dialog=document.createElement('dialog');dialog.id='fmv-reset-dialog';dialog.className='fmv-work-dialog';dialog.setAttribute('aria-label','Reset password');
    dialog.innerHTML='<div class="fmv-work-heading"><h2>Reset password</h2><button type="button" class="fmv-btn secondary" data-reset-close>Close</button></div><form class="fmv-work-form"><div data-reset-fields><label>Registered email<input name="email" type="email" autocomplete="username" maxlength="254" required></label></div><p role="alert"></p><button type="submit" class="fmv-btn">Send verification code</button></form>';
    document.getElementById('fmv-auth-gate').append(dialog);dialog.showModal();dialog.querySelector('[data-reset-close]').addEventListener('click',()=>dialog.close());
    let resetChallenge='',resetToken='';
    dialog.querySelector('form').addEventListener('submit',async event=>{
      event.preventDefault();const form=event.currentTarget,button=form.querySelector('[type=submit]');if(button.disabled)return;button.disabled=true;form.querySelector('[role=alert]').textContent='';
      try{
        if(!resetChallenge){const result=await request('/auth/password-reset/request',{method:'POST',body:{email:form.elements.email.value.trim(),portal:portal()}});resetChallenge=result.challenge_id;
          form.querySelector('[data-reset-fields]').innerHTML='<p>Enter the code from your email. It expires in five minutes.</p><label class="fmv-reset-code"><span class="sr-only">Six-digit email code</span><input name="otp" required></label><button type="button" class="fmv-btn secondary" data-reset-paste>Paste code</button><label>New password<input name="new_password" type="password" minlength="10" maxlength="128" autocomplete="new-password" required></label><small class="fmv-reset-password-hint">10–128 characters, including uppercase, lowercase, digit and special character.</small>';
          attachPasswordVisibility(form.elements.new_password);codeInput(form.elements.otp);window.FMVMotion?.initOTP(form.elements.otp,form.querySelector('.fmv-reset-code'));form.querySelector('[data-reset-paste]').addEventListener('click',()=>pasteCode(form.elements.otp));button.textContent='Verify & change password';form.elements.otp.focus();
        }else{const password=form.elements.new_password.value,message=signupPasswordMessage(password);if(message)throw new Error(message);
          if(!resetToken){form.querySelector('.fmv-reset-code').dataset.motion='verifying';const verified=await request('/auth/verify-otp',{method:'POST',body:{challenge_id:resetChallenge,otp:form.elements.otp.value}});resetToken=verified.reset_token;}
          await request('/auth/password-reset/confirm',{method:'POST',body:{reset_token:resetToken,new_password:password}});dialog.close();dialog.remove();gateMessage('Password changed. Sign in with your new password.');
        }
      }catch(error){form.querySelector('[role=alert]').textContent=error.message;}
      finally{const code=form.querySelector('.fmv-reset-code');if(code)delete code.dataset.motion;button.disabled=false;}
    });
    dialog.addEventListener('close',()=>{resetChallenge='';resetToken='';dialog.remove();},{once:true});
  }
  function empty(message='No records yet.'){return '<p class="fmv-empty">'+escape(message)+'</p>';}
  window.FMV={apiBase,request,snapshot,refresh,escape,val,money,setHTML,notice,dismissNotice,syncNow,guard,download,pay,empty,logout,lock,readFile,media,otpDigits,passkeySignIn,attachPasswordVisibility,signupPasswordMessage,
    showAuth:mode=>{lock();setMode(mode || 'signin');},get user(){return user;},get sessionId(){return sessionId();},get token(){return sessionId();},get portal(){return portal();}};
  // Preserve the original event attributes in source, but execute only named, trusted
  // application actions through listeners. No eval, Function constructor or inline
  // script permission is needed, including for newly rendered cart/order controls.
  const trustedActions=new Set(["addToCart", "adjustQty", "appendChat", "applyRbacPermissions", "applyWhiteLabelBranding", "approveAndConvertQuote", "approveDriver", "authenticateAdmin", "authorizeRefund", "cancelCustomerOrder", "changeCartQty", "changePortalCurrency", "changePortalLanguage", "checkAdminAuth", "checkUserSession", "checkoutCart", "clockOut", "closeAuthModal", "closeCartDrawer", "closeChangeKeyModal", "closeDriverModal", "closeEPODModal", "closeEditProfileModal", "closeNewProductModal", "closeNewTicketModal", "closeRbacMatrixModal", "closeSearchModal", "computeOrderOTP", "createNewDriver", "createQuickForumPost", "deleteDriver", "deleteProduct", "downloadInvoice", "downloadInvoicePDF", "downloadSOAStatement", "downloadSharedFile", "driverOrderCard", "escalateChatToHuman", "executeSearch", "exportAttendance", "filterKnowledgeBase", "formatPortalAmount", "getAuthHeaders", "getDefaultOrders", "handleCustomerSignIn", "handleCustomerSignUp", "handleEnterpriseSSO", "handleLogin", "handleSignOut", "handleStaffLogout", "hideAllViews", "hydrateEnterprisePortalFromBackend", "initEnterprisePortal", "inviteAdministrator", "inviteB2BTeamMember", "isProfileComplete", "loadAdminAttendance", "loadAdminData", "loadAdminDeliveries", "loadDashboardStatus", "loadDriversList", "loadFinanceModule", "loadManifest", "loadProducts", "loadRbacRoleKeys", "loadSupportModule", "logoutDriver", "markNotificationsRead", "oneClickReorder", "openAuthModal", "openCartDrawer", "openChangeKeyModal", "openDriverModal", "openEPODModal", "openEditProfile", "openEditProfileModal", "openExpenseModal", "openNewProductModal", "openNewTicketModal", "openPortalHub", "openRbacMatrixModal", "openSearchModal", "payInvoiceOnline", "previewEPODPhoto", "reassignOrder", "refreshAdmin", "refreshCustomer", "refreshDriver", "removeFromCart", "renderAnalyticsAndAuditLogs", "renderB2BTeamList", "renderCartItems", "renderCommunityForum", "renderCreditAccountSummary", "renderDriverShift", "renderERPConnectors", "renderInvoicesRepository", "renderManifest", "renderNotificationsFeed", "renderPortalTickets", "renderProducts", "renderQuotesList", "renderRMAClaimsList", "renderSharedDocuments", "replyToTicket", "requestNewCustomQuote", "resetPortalIdleTimer", "resolveSupportTicket", "resumePayment", "rotateRoleKey", "saveDriverProfile", "saveFmvCart", "saveProfileDetails", "saveTaxComplianceConfig", "selectDriverTab", "sendAIChatMessage", "sendCustomerAuthOTP", "setAuthTab", "shareCustomerDocument", "showCustomerTracking", "showDashboard", "showProfileView", "showShiftView", "startShift", "submitCSATNPSSurvey", "submitEPOD", "submitNewAdminKey", "submitNewProduct", "submitPortalTicket", "submitRMAClaim", "submitSupportTicket", "subscribeProduct", "switchLanguage", "switchTab", "timeText", "toggleBreak", "togglePortal2FA", "triggerDailyDispatches", "triggerERPSync", "triggerPasswordResetFlow", "triggerSOS", "updateCartBadge", "updateCustomerSubscription", "updateProductStockQty", "updateProfileUI", "updateRouteStatus", "updateWorkTimers", "upgradeSubscriptionPlan", "voteForumTopic"]);
  const boundActions=new WeakMap();
  function bindActions(element){
    if(element.nodeType!==1)return;
    for(const attribute of Array.from(element.attributes)){
      if(!attribute.name.startsWith('on'))continue;
      const eventName=attribute.name.slice(2),source=attribute.value;
      element.removeAttribute(attribute.name);
      const commands=source.split(';').map(s=>s.trim()).filter(Boolean),parsed=[];
      let valid=['click','submit','change','input','keydown','keyup'].includes(eventName);
      for(const command of commands){
        const match=command.match(/^([A-Za-z_][A-Za-z0-9_]*)\((.*)\)$/);
        if(!match || !trustedActions.has(match[1])){valid=false;break;}
        const argumentsText=match[2].trim(),args=[];
        if(argumentsText){
          for(const raw of argumentsText.split(',')){
            const value=raw.trim();
            if(value==='event')args.push({kind:'event'});
            else if(value==='this.value')args.push({kind:'value'});
            else if(value==='this.checked')args.push({kind:'checked'});
            else if(/^'(?:[^'\\]*)'$/.test(value) || /^"(?:[^"\\]*)"$/.test(value))args.push({kind:'literal',value:value.slice(1,-1)});
            else if(/^-?\d+(?:\.\d+)?$/.test(value))args.push({kind:'literal',value:Number(value)});
            else{valid=false;break;}
          }
        }
        parsed.push({name:match[1],args});
      }
      let handlers=boundActions.get(element);if(!handlers){handlers={};boundActions.set(element,handlers);}
      if(handlers[eventName])element.removeEventListener(eventName,handlers[eventName]);
      if(!valid)continue;
      const listener=event=>{
        for(const command of parsed){
          const action=window[command.name];if(typeof action!=='function')continue;
          const args=command.args.map(a=>a.kind==='event'?event:a.kind==='value'?element.value:a.kind==='checked'?element.checked:a.value);
          try{const result=action(...args);if(result?.catch)result.catch(e=>notice(e.message,true));}catch(e){notice(e.message,true);}
        }
      };
      element.addEventListener(eventName,listener);handlers[eventName]=listener;
    }
  }
  function adoptActions(root){if(root.nodeType!==1)return;bindActions(root);for(const child of root.querySelectorAll('*'))bindActions(child);}
  new MutationObserver(records=>{for(const record of records){if(record.type==='attributes')bindActions(record.target);for(const node of record.addedNodes)adoptActions(node);}}).observe(document.documentElement,{childList:true,subtree:true,attributes:true,attributeFilter:['onclick','onsubmit','onchange','oninput','onkeydown','onkeyup']});

  // The class is set before body rendering, preventing a protected-content flash.
  document.documentElement.classList.add('fmv-locked');
  document.addEventListener('DOMContentLoaded',async()=>{
    adoptActions(document.body);
    const gate=document.createElement('section');gate.id='fmv-auth-gate';gate.setAttribute('aria-label','Portal authentication');
    gate.innerHTML=`<div class="fmv-auth-shell">
      <div class="fmv-auth-studio">
        <div class="fmv-brand"><img class="fmv-auth-brand-img" src="assets/brand/fmv-logo.webp" width="60" height="60" decoding="async" alt="First Milk Venture official logo">
          <div>First Milk<span>.</span><small>Venture · Customer portal</small></div>
        </div>
      </div>
      <div class="fmv-auth-card"><h1>${escape(portal()[0].toUpperCase()+portal().slice(1))} portal</h1><div id="fmv-session-check" hidden><p id="fmv-session-status" role="status">Checking your saved session…</p><button id="fmv-session-retry" type="button" class="fmv-primary" hidden>Retry session check</button><button id="fmv-session-discard" type="button" class="fmv-text-button" hidden>Sign out on this device</button></div><div id="fmv-auth-fields"><p id="fmv-auth-subtitle" class="fmv-subtitle">Welcome back. Sign in securely to continue.</p><div class="fmv-auth-tabs" role="tablist"><button id="fmv-tab-signin" type="button" role="tab">Sign in</button><button id="fmv-tab-signup" type="button" role="tab">Sign up</button></div><aside id="fmv-admin-invitation-help" class="fmv-invitation-help" hidden><strong>Joining as an administrator?</strong><p>Choose Sign up and enter the private invitation code issued for your email address.</p><button type="button" id="fmv-accept-invitation" class="fmv-text-button">Accept administrator invitation →</button><small>Need the first administrator account? The backend owner creates your invitation with manage.py.</small></aside><section id="fmv-driver-submitted" class="fmv-success-banner" role="status" tabindex="-1" hidden><strong>Application submitted successfully</strong><p id="fmv-driver-submitted-message">You will receive an email notification once your driver profile has been approved.</p></section><form id="fmv-auth-form"><div id="fmv-auth-credentials"><div id="fmv-signup-fields"><label>Full name<input id="fmv-auth-name" maxlength="150" autocomplete="name"></label><label>Indian mobile number<input id="fmv-auth-phone" type="tel" placeholder="+91 9XXXXXXXXX" autocomplete="tel"></label><label>Delivery address<textarea id="fmv-auth-address" maxlength="1000" autocomplete="street-address" placeholder="Street, town and PIN code"></textarea></label><label id="fmv-admin-invite">Administrator invitation code<input id="fmv-auth-invitation" type="password" maxlength="200" autocomplete="off" placeholder="Paste your private invitation code"><small>Use the exact email address named in the invitation. Codes expire after 24 hours.</small></label></div><label><span id="fmv-auth-identifier-label">Email or mobile</span><input id="fmv-auth-identifier" autocomplete="username" maxlength="254"></label><label>Password<input id="fmv-auth-password" type="password" maxlength="128" autocomplete="current-password" aria-describedby="fmv-password-help" placeholder="Enter your password"><small id="fmv-password-help">10–128 characters with uppercase, lowercase, digit and special character.</small></label></div><div id="fmv-auth-otp-fields" hidden><label><span class="sr-only">Six-digit email code</span><input id="fmv-auth-otp" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" autocomplete="one-time-code"></label><button id="fmv-resend" type="button" class="fmv-text-button">Resend code</button><button id="fmv-restart" type="button" class="fmv-text-button">Start again</button></div><div id="fmv-existing-account" class="fmv-existing-account" role="alert" hidden><span class="fmv-existing-account-badge">Already registered</span><h2>Welcome back to First Milk</h2><p id="fmv-existing-account-message"></p><button id="fmv-existing-signin" type="button" class="fmv-primary">Sign in instead</button><small>You can reset your password from the sign-in screen.</small></div><p id="fmv-auth-message" role="status"></p><button class="fmv-primary" id="fmv-auth-submit" type="submit">Sign in & send code</button><button id="fmv-password-reset" type="button" class="fmv-text-button">Forgot password?</button></form></div></div></div>`;
    // Choose the loading state before insertion: no sign-in flash while validating.
    gate.querySelector('#fmv-auth-fields').hidden=!!sessionId();
    gate.querySelector('#fmv-session-check').hidden=!sessionId();
    document.body.prepend(gate);
    if(portal()==='customer'){
      const identifier=document.getElementById('fmv-auth-identifier');
      const row=document.createElement('label');
      row.id='fmv-remember-identifier-row';
      row.className='fmv-remember-identifier';
      const box=document.createElement('input');box.type='checkbox';box.id='fmv-remember-identifier';
      const label=document.createElement('span');
      label.textContent='Remember my email or mobile';
      row.append(box,label);
      identifier.closest('label').after(row);
      const help=document.createElement('small');help.className='fmv-remember-identifier-help';
      help.textContent='Use this only on a private device. We save just the email or mobile number.';
      row.after(help);help.hidden=!box.checked;
      row.addEventListener('change',()=>{
        help.hidden=!box.checked;
        if(!box.checked)try{localStorage.removeItem(REMEMBER_IDENTIFIER_KEY);}catch(error){}
      });
      fillRememberedIdentifier();
    }
    for(const id of ['fmv-auth-password','fmv-auth-invitation'])attachPasswordVisibility(document.getElementById(id));
    const bar=document.createElement('div');bar.id='fmv-session-bar';bar.hidden=true;bar.innerHTML='<span id="fmv-session-name"></span><button type="button" id="fmv-logout">Sign out</button>';document.body.append(bar);
    document.getElementById('fmv-logout').addEventListener('click',logout);
    document.getElementById('fmv-auth-form').addEventListener('submit',submitAuth);
    codeInput(document.getElementById('fmv-auth-otp'));
    const paste=document.createElement('button');paste.type='button';paste.className='fmv-btn secondary';paste.id='fmv-paste-code';paste.textContent='Paste code';paste.addEventListener('click',()=>pasteCode(document.getElementById('fmv-auth-otp')));document.getElementById('fmv-resend').before(paste);
    document.getElementById('fmv-auth-password').addEventListener('invalid',()=>{if(authMode==='signup' && !challenge){const message=signupPasswordMessage(document.getElementById('fmv-auth-password').value);if(message)gateMessage(message,true);}});
    document.getElementById('fmv-tab-signin').addEventListener('click',()=>setMode('signin'));
    document.getElementById('fmv-tab-signup').addEventListener('click',()=>setMode('signup'));
    document.getElementById('fmv-accept-invitation').addEventListener('click',()=>{setMode('signup');document.getElementById('fmv-auth-invitation').focus();});
    document.getElementById('fmv-existing-signin').addEventListener('click',()=>{const identifier=val('fmv-auth-identifier');setMode('signin');document.getElementById('fmv-auth-identifier').value=identifier;document.getElementById('fmv-auth-password').focus();});
    for(const id of ['fmv-auth-identifier','fmv-auth-phone'])document.getElementById(id).addEventListener('input',hideExistingAccount);
    document.getElementById('fmv-restart').addEventListener('click',()=>setMode(authMode));
    document.getElementById('fmv-resend').addEventListener('click',resendCode);
    document.getElementById('fmv-session-retry').addEventListener('click',restoreSession);
    document.getElementById('fmv-session-discard').addEventListener('click',logout);
    document.getElementById('fmv-password-reset').addEventListener('click',()=>guard(async()=>{
      if(authMode!=='signin' || challenge || document.getElementById('fmv-auth-fields').hidden || document.getElementById('fmv-auth-gate').hidden)return;
      resetPassword();
    }));
    for(const evt of ['pointerdown','keydown','touchstart'])document.addEventListener(evt,()=>{
      if(user && Date.now()-lastActivity>=idleLimit){void logout();return;}
      lastActivity=Date.now();
    },{passive:true,capture:true});
    const refreshCountdown=()=>{
      if(pending && hiddenAt!==null){
        // On resume, account for platforms whose monotonic clock pauses in sleep.
        // Active-page clock edits never change the monotonic countdown. The server
        // still rejects early resend requests and returns authoritative new anchors.
        const elapsed=challengeClock.elapsed+Math.max(0,performance.now()-challengeClock.monotonic);
        challengeClock={monotonic:performance.now(),elapsed:Math.max(elapsed,Date.now()-pending.received_at,0)};
        hiddenAt=null;
      }
      updateChallengeClock();
    };
    document.addEventListener('visibilitychange',()=>{if(document.hidden)hiddenAt=Date.now();else refreshCountdown();});
    window.addEventListener('pageshow',refreshCountdown);window.addEventListener('focus',refreshCountdown);
    renderAuth();
    if(portal()==='driver' && sessionStorage.getItem('fmv_driver_application_submitted'))document.getElementById('fmv-driver-submitted').hidden=false;
    document.addEventListener('visibilitychange',()=>{if(document.hidden)clearTimeout(syncTimer);else syncNow();});
    window.addEventListener('online',syncNow);
    window.addEventListener('pageshow',event=>{if(event.persisted)syncNow();});
    window.addEventListener('offline',()=>{clearTimeout(syncTimer);syncTimer=null;});
    if(sessionId()){
      // Let all controller DOMContentLoaded handlers finish building their views
      // before an authenticated event can start rendering data into them.
      setTimeout(restoreSession,0);
    }else{
      const restoredChallenge = restoreChallenge();
      // Website sign-up/sign-in links open the existing secure customer auth form.
      // Never interrupt a pending OTP challenge or an authenticated session.
      const requestedAuth = new URLSearchParams(location.search).get('auth');
      if (!restoredChallenge && portal()==='customer' && ['signin','signup'].includes(requestedAuth)) setMode(requestedAuth);
    }
  });
})();
