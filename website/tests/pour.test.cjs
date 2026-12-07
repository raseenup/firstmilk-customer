const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {JSDOM} = require('jsdom');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const script = fs.readFileSync(path.join(root, 'pour.js'), 'utf8');

async function setup(t, {reduced = false, saveData = false, missing = false} = {}) {
  const dom = new JSDOM(html, {url:'https://firstmilkventure.com/', runScripts:'outside-only', pretendToBeVisual:true});
  t.after(() => dom.window.close());
  const w = dom.window;
  const pending = [];
  const sources = [];
  const rotations = [];
  let y = 0;
  w.requestAnimationFrame = fn => { pending.push(fn); return 1; };
  w.matchMedia = key => ({matches: key.includes('prefers-reduced') ? reduced : true, addEventListener() {}});
  Object.defineProperty(w.navigator, 'connection', {value:{saveData}});
  w.Image = class {
    set src(value) {
      sources.push(value);
      this.naturalWidth = 1240;
      this.naturalHeight = 775;
      queueMicrotask(() => missing ? this.onerror() : this.onload());
    }
  };
  const story = w.document.querySelector('.pour-story');
  const frame = story.querySelector('.pour-frame');
  const media = story.querySelector('.pour-media');
  const canvas = story.querySelector('canvas');
  Object.defineProperty(frame,'offsetHeight',{get:() => 800});
  Object.defineProperty(media,'clientWidth',{get:() => 393});
  Object.defineProperty(story,'offsetHeight',{get:() => story.classList.contains('is-interactive') ? 1600 : 800});
  story.getBoundingClientRect = () => ({top:-y,bottom:1600-y});
  const noop = () => {};
  const context = {canvas, createLinearGradient:() => ({addColorStop:noop}), rotate:n => rotations.push(n)};
  canvas.getContext = () => new Proxy(context, {get:(target,key) => target[key] ?? noop});
  w.eval(script);
  await new Promise(resolve => setImmediate(resolve));
  const paint = () => {
    rotations.length = 0;
    for (const fn of pending.splice(0)) fn(w.performance.now()+100);
    return rotations[0];
  };
  paint();
  return {story, sources, move(value) { y=value; w.dispatchEvent(new w.Event('scroll')); return paint(); }};
}

test('forward and reverse scrolling change the bottle tilt while keeping the scene visible', async t => {
  const {story,sources,move} = await setup(t);
  assert.ok(story.classList.contains('is-interactive'));
  assert.equal(sources.length,3);
  const pouring = move(480);
  const closing = move(0);
  assert.ok(Number.isFinite(pouring) && Number.isFinite(closing));
  assert.ok(closing > pouring + .3);
  assert.ok(story.classList.contains('show-pour'));
});

test('reduced motion, data saving and missing artwork leave the catalogue link and still usable', async t => {
  for (const options of [{reduced:true},{saveData:true},{missing:true}]) {
    const {story,sources} = await setup(t,options);
    if (!options.missing) assert.equal(sources.length,0);
    assert.ok(!story.classList.contains('is-interactive'));
    assert.equal(story.querySelector('[data-opening]').media,'not all');
    assert.match(story.querySelector('picture img').src,/signature\.webp$/);
    assert.equal(story.querySelector('.pour-action').hash,'#products');
  }
});

test('the self-hosted pour uses four optimized WebP photographs', () => {
  let bytes = 0;
  for (const name of ['opening','studio','bottle','signature']) {
    const image = fs.readFileSync(path.join(root,'assets','pour',name+'.webp'));
    assert.equal(image.toString('ascii',8,12),'WEBP');
    bytes += image.byteLength;
  }
  assert.ok(bytes < 150000);
});
