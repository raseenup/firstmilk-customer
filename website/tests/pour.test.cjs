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
  const ellipses = [];
  const streams = [];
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
  w.HTMLCanvasElement.prototype.getContext = function () {
    const context = {
      canvas:this, createLinearGradient:() => ({addColorStop:noop}), createRadialGradient:() => ({addColorStop:noop}),
      rotate:n => rotations.push(n),
      ellipse:(x,y,rx,ry,angle,start,end) => ellipses.push({x,y,rx,ry,end}),
      drawImage(source,...coords) {
        if (this.canvas === canvas && source instanceof w.HTMLCanvasElement && coords.length === 8) {
          streams.push({mouth:coords[5], contact:coords[5]+coords[7]});
        }
      }
    };
    return new Proxy(context, {get:(target,key) => target[key] ?? noop});
  };
  w.eval(script);
  await new Promise(resolve => setImmediate(resolve));
  const paint = () => {
    rotations.length = 0;
    ellipses.length = 0;
    streams.length = 0;
    for (const fn of pending.splice(0)) fn(w.performance.now()+100);
    return rotations[0];
  };
  paint();
  return {story, sources, streams, ellipses, move(value) { y=value; w.dispatchEvent(new w.Event('scroll')); return paint(); }};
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

test('milk reaches the rising surface on every scrubbed frame and leaves a settled glass at exit', async t => {
  const {story, streams, ellipses, move} = await setup(t);
  move(800);
  move(0);
  let previousHeight = Infinity;
  const heights = [];
  const positions = [322,336,360,408,480,556,610,640,680,712,725];
  function checkContact(position) {
    move(position);
    const surface = ellipses.find(e => e.end === Math.PI*2);
    assert.ok(surface, 'visible milk in the glass at '+position);
    assert.equal(streams.length,1);
    const {mouth, contact} = streams[0];
    assert.ok(mouth < surface.y);
    assert.ok(contact >= surface.y && contact <= surface.y+surface.ry,
      'the stream must meet the visible surface at '+position);
    return surface.y;
  }
  for (const position of positions) {
    const y = checkContact(position);
    assert.ok(y < previousHeight);
    previousHeight = y;
    heights.push(y);
  }
  move(800);
  assert.equal(streams.length,0);
  const full = ellipses.find(e => e.end === Math.PI*2).y;
  assert.ok(full <= previousHeight);
  move(1120);
  assert.equal(story.querySelector('.pour-ripple'),null);
  assert.ok(!story.classList.contains('is-wiping'));
  for (let i=positions.length-1; i>=0; i--) {
    assert.ok(Math.abs(checkContact(positions[i])-heights[i]) < .001);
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
