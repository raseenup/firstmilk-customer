const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {JSDOM}=require('jsdom');
const root=path.resolve(__dirname,'..');
const page=fs.readFileSync(path.join(root,'index.html'),'utf8');
const js=fs.readFileSync(path.join(root,'cinematic.js'),'utf8');
const css=fs.readFileSync(path.join(root,'cinematic.css'),'utf8');
function environment(t){
  const dom=new JSDOM(page,{url:'https://www.firstmilkventure.com/',runScripts:'outside-only'});
  t.after(()=>dom.window.close());
  const w=dom.window;
  w.matchMedia=()=>({matches:false,addEventListener(){}});
  w.requestAnimationFrame=(fn)=>{fn();return 1};
  w.cancelAnimationFrame=()=>{};
  w.eval(js);
  return w;
}
test('the side menu, arrow keys, native swipe share one active dairy category',t=>{
  const w=environment(t);
  const doc=w.document;
  const track=doc.getElementById('dairy-track');
  const tabs=[...doc.querySelectorAll('.category-links a')];
  const slides=[...track.querySelectorAll('article')];
  const previous=doc.querySelector('[data-step="-1"]');
  const next=doc.querySelector('[data-step="1"]');
  const status=doc.querySelector('.category-position');
  const stage=track;
  const slideWidth=340;

  Object.defineProperty(track,'clientWidth',{value:slideWidth});
  for (const [i,slide] of slides.entries()) {
    assert.equal(tabs[i].hash,'#'+slide.id);
    assert.match(slide.querySelector('source').srcset,new RegExp('studio-'+tabs[i].dataset.category+'\\.webp$'));
    Object.defineProperty(slide,'offsetLeft',{value:i*slideWidth});
  }
  track.scrollTo=({left})=>{track.scrollLeft=left};

  tabs[3].click();
  assert.equal(track.scrollLeft,3*slideWidth);
  assert.equal(next.disabled,true);
  assert.equal(previous.disabled,false);
  assert.equal(status.textContent,'4 / 4');

  tabs[3].dispatchEvent(new w.KeyboardEvent('keydown',{key:'Home',bubbles:true,cancelable:true}));
  assert.equal(doc.activeElement,tabs[0]);
  assert.equal(previous.disabled,true);
  assert.equal(track.scrollLeft,0);

  track.scrollLeft=slideWidth;
  track.dispatchEvent(new w.Event('scrollend'));
  assert.equal(stage.dataset.product,'ghee');
  assert.equal(tabs[1].getAttribute('aria-current'),'true');
  assert.equal(doc.querySelectorAll('.category-links [aria-current]').length,1);
  next.click();
  assert.equal(track.scrollLeft,2*slideWidth);
  assert.equal(status.textContent,'3 / 4');
});
test('existing security policy, customer links, forms, and branding survive',()=>{
  assert.match(page,/http-equiv="Content-Security-Policy"/);
  assert.match(page,/script-src 'self'/);
  assert.match(page,/connect-src 'self' https:\/\/backend\.firstmilkventure\.com/);
  assert.match(page,/href="https:\/\/customer\.firstmilkventure\.com\/\?auth=signin"/);
  assert.match(page,/href="https:\/\/customer\.firstmilkventure\.com\/\?auth=signup"/);
  assert.match(page,/href="careers.html"/);
  assert.match(page,/id="contact-form"/);
  assert.match(page,/assets\/brand\/fmv-icon\.webp/);
});
test('showcase and film links removed while original autoplay video and catalogue remain',()=>{assert.doesNotMatch(page,/id="fmv-cinema"|class="collection-viewer"|Watch our film/i);assert.doesNotMatch(page,/href="#our-film"|class="story-art reveal"/i);assert.match(page,/id="fmv-film-video"/);assert.match(page,/muted autoplay loop playsinline/);assert.match(page,/id="dairy-track"/);assert.match(page,/assets\/pour\/opening\.webp/);for(const key of ['milk','ghee','curd','butter'])assert.match(page,new RegExp('studio-'+key+'\\.webp'));});
