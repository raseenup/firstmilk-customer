const {test}=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const path=require('node:path');const read=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');
test('security tab uses verified server state and preserves OTP fallback',()=>{const ui=read('passkey-ui.js'),core=read('portal-core.js'),experience=read('experience.js');for(const x of ['location.origin!==ORIGIN','status.enabled===true','navigator.credentials.create','navigator.credentials.get','direct_session:!registration','/auth/passkey/account','/auth/password/change','fmv-face-toggle'])assert.ok(ui.includes(x),x);assert.ok(experience.includes('data-profile-area="security"'));assert.ok(experience.includes("row('security','Security'"));assert.doesNotMatch(ui,/getUserMedia|localStorage|sessionStorage/);assert.ok(core.includes('result.otp_required===false && acceptSession(result)'));assert.ok(core.includes('result.otp_required===true && result.challenge_id'));assert.ok(read('index.html').includes('passkey-ui.js'));});

const {JSDOM}=require('jsdom');
const settle=()=>new Promise(resolve=>setImmediate(resolve));
test('Security recovers from a missing account endpoint and hides the password when closed',async t=>{
  const dom=new JSDOM(`<button id="fmv-tab-signin" aria-selected="true"></button>
    <div id="fmv-auth-credentials"></div><section id="fmv-security-area"></section>`,
    {url:'https://customer.firstmilkventure.com',runScripts:'outside-only'});
  const w=dom.window,d=w.document;
  t.after(()=>w.close());
  w.PublicKeyCredential={isUserVerifyingPlatformAuthenticatorAvailable:async()=>true};
  Object.defineProperty(w.navigator,'credentials',{value:{}});
  let unavailable=true;
  w.FMV={user:{id:'test'},attachPasswordVisibility:()=>{},request:async url=>{
    if(url==='/auth/passkey/status')return {enabled:true,direct_session:true};
    if(url==='/auth/passkey/account'){
      if(unavailable)throw Object.assign(new Error('Not Found'),{status:404});
      return {active:false,can_enroll:true};
    }
    throw new Error('Unexpected request');
  }};
  w.eval(read('passkey-ui.js'));
  await settle();
  d.dispatchEvent(new w.Event('fmv:security-open'));
  await settle();
  const area=d.querySelector('#fmv-security-area');
  const retry=d.querySelector('#fmv-security-retry');
  assert.equal(retry.hidden,false);
  assert.doesNotMatch(area.textContent,/Not Found|Checking your sign-in settings/);
  assert.equal(d.querySelector('#fmv-face-toggle').disabled,true);
  unavailable=false;retry.click();await settle();
  assert.equal(d.querySelector('#fmv-face-toggle').disabled,false);
  assert.equal(d.querySelector('#fmv-passkey-login').hidden,false);
  assert.equal(retry.hidden,true);
  const current=d.querySelector('[name=current_password]');
  current.value='private';area.hidden=true;await settle();
  assert.equal(current.value,'');
});
