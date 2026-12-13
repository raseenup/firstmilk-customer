const {test}=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const path=require('node:path');const read=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');
test('motion UI is staged, server-verified and preserves checkout and OTP',()=>{const page=read('index.html'),core=read('portal-core.js'),app=read('app.js'),motion=read('motion-ui.js'),css=read('motion-ui.css'),workspace=read('workspace.js');assert.match(page,/motion-ui\.js/);assert.match(page,/motion-ui\.css/);assert.match(core,/acceptSession\(result\)[\s\S]*?unlock\(\);\s*document\.dispatchEvent\(new CustomEvent\('fmv:otp-motion',\{detail:'verified'\}/);assert.match(app,/if\(result\.order\.payment_method==='Online'\)await FMV\.pay\(result\.order\.id\);\s*window\.FMVMotion\?\.offerRating\(result\.order\)/);assert.match(motion,/FMV\.request\('\/portal\/surveys'/);assert.match(motion,/checkout_rating:true,ticket_or_order_id:id,csat_score:score/);assert.doesNotMatch(motion,/nps_score/);assert.match(motion,/fmv:locked/);assert.match(workspace,/\/users\/me\/preferences/);assert.match(css,/prefers-reduced-motion/);assert.doesNotMatch(motion,/getUserMedia|localStorage|sessionStorage/);});

const {JSDOM}=require('jsdom');
const settle=()=>new Promise(resolve=>setImmediate(resolve));
test('the checkout popup submits stars alone and does not reopen on retries',async t=>{
  const dom=new JSDOM('<main></main>',{runScripts:'outside-only'});
  const w=dom.window,d=w.document;
  t.after(()=>w.close());
  w.matchMedia=()=>({matches:true});
  w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
  w.HTMLDialogElement.prototype.close=function(){this.open=false;this.dispatchEvent(new w.Event('close'));};
  const calls=[];
  w.FMV={user:{id:'test'},request:async(path,options)=>{
    calls.push({path,body:options.body});
    return {survey:options.body};
  }};
  w.eval(read('motion-ui.js'));
  w.FMVMotion.offerRating({id:'order-1'});
  const form=d.querySelector('.fmv-rating-form');
  assert.equal(form.querySelector('[type=submit]').disabled,true);
  form.querySelector('input[value="4"]').click();
  form.querySelector('[type=submit]').click();await settle();
  assert.equal(calls.length,1);
  assert.equal(calls[0].path,'/portal/surveys');
  assert.deepEqual({...calls[0].body},{checkout_rating:true,ticket_or_order_id:'order-1',csat_score:4,comments:''});
  assert.ok(d.querySelector('.fmv-rated-success'));
  form.querySelector('button').click();
  w.FMVMotion.offerRating({id:'order-1'});
  assert.equal(d.querySelector('dialog'),null);
  w.FMVMotion.offerRating({id:'order-2'});
  d.querySelector('[data-skip]').click();assert.equal(calls.length,1);
});

test('mercury follows the selected tab even after a long jump and with reduced motion',async t=>{
  const dom=new JSDOM(`<nav class="customer-bottom-nav"><div>
    <button data-customer-tab="home" aria-current="page"></button>
    <button data-customer-tab="profile"></button></div></nav>`,{runScripts:'outside-only',pretendToBeVisual:true});
  const w=dom.window,d=w.document;
  t.after(()=>w.close());
  const [home,profile]=d.querySelectorAll('button');
  Object.defineProperty(d.querySelector('nav div'),'offsetWidth',{value:390});
  Object.defineProperty(profile,'offsetLeft',{value:310});
  w.matchMedia=()=>({matches:true});
  w.eval(read('motion-ui.js'));await settle();
  home.removeAttribute('aria-current');profile.setAttribute('aria-current','page');await settle();
  assert.equal(d.querySelectorAll('.fmv-mercury').length,1);
  assert.equal(d.querySelector('.fmv-on-mercury'),profile);
  assert.equal(d.querySelector('.fmv-flowing'),null);
});
