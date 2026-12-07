/* The bottle, glass and label are FMV photographs. Compose them at the
   current scroll position, at a capped pixel density, without a video decoder. */
(() => {
  'use strict';
  const story = document.getElementById('pour-story');
  if (!story) return;
  const frame = story.querySelector('.pour-frame');
  const media = story.querySelector('.pour-media');
  const canvas = media.querySelector('canvas');
  const header = document.querySelector('.pour-header');
  const menu = header.querySelector('details');
  const opening = media.querySelector('[data-opening]');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const portrait = matchMedia('(max-width: 700px) and (orientation: portrait)');
  const originalMedia = opening.media;
  const assetRoot = new URL('assets/pour/', document.baseURI);
  const signatureTime = 0.765;
  const clamp = v => Math.max(0, Math.min(1, v));
  const mix = (a, b, t) => a + (b - a) * t;
  function interval(a, b, v) {
    const n = clamp((v - a) / (b - a));
    return n * n * (3 - 2 * n);
  }
  menu.addEventListener('click', event => {
    if (event.target.closest('nav a')) menu.open = false;
  });
  document.addEventListener('pointerdown', event => {
    if (menu.open && !menu.contains(event.target)) menu.open = false;
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && menu.open) {
      menu.open = false;
      menu.querySelector('summary').focus();
    }
  });

  let active = false;
  let assets;
  let draw;
  let drawKey = '';
  let generation = 0;
  let request = 0;
  let introStart = null;
  let lastScroll = 0;
  let progress = 0;
  let anchorScroll = 0;
  let anchorFilm = 0;
  let direction = 0;
  let lastPaint = 0;

  function loadPhoto(name) {
    return new Promise((resolve, reject) => {
      const photo = new Image();
      photo.decoding = 'async';
      photo.onload = () => resolve(photo);
      photo.onerror = reject;
      photo.src = new URL(name + '.webp', assetRoot).href;
    });
  }

  function staticView() {
    active = false;
    introStart = null;
    opening.media = 'not all';
    story.classList.remove('is-interactive', 'show-pour', 'is-wiping');
    schedule();
  }

  async function configure() {
    const version = ++generation;
    if (reduced.matches || navigator.connection?.saveData) return staticView();
    try {
      const ctx = canvas.getContext('2d', {alpha:false});
      if (!ctx) return staticView();
      opening.media = originalMedia;
      assets ??= Promise.all(['studio', 'bottle', 'signature'].map(loadPhoto));
      const photos = await assets;
      if (version !== generation) return;
      draw = createStudio(ctx, ...photos);
      drawKey = '';
      active = true;
      story.classList.add('is-interactive');
      const top = story.getBoundingClientRect().top;
      lastScroll = clamp(-top / Math.max(1, story.offsetHeight - frame.offsetHeight));
      progress = lastScroll;
      anchorScroll = lastScroll;
      anchorFilm = progress;
      direction = 0;
      introStart = lastScroll === 0 && !document.hidden ? performance.now() : null;
      schedule();
    } catch {
      if (version === generation) { assets = null; staticView(); }
    }
  }

  function followScroll(raw) {
    const delta = raw - lastScroll;
    if (Math.abs(delta) < .0001) return;
    introStart = null;
    const next = Math.sign(delta);
    if (next !== direction) {
      direction = next;
      anchorScroll = lastScroll;
      anchorFilm = progress;
    }
    progress = clamp(direction > 0
      ? mix(anchorFilm, 1, (raw - anchorScroll) / Math.max(.0001, 1 - anchorScroll))
      : anchorFilm * raw / Math.max(.0001, anchorScroll));
    lastScroll = raw;
  }

  function paint() {
    const width = media.clientWidth;
    if (!width) return;
    const narrow = portrait.matches;
    // Phone art is a right-aligned crop of the same high-resolution scene.
    const viewWidth = narrow ? 1586 * 1040 / 1440 : 1586;
    const density = Math.min(devicePixelRatio || 1, 1.75);
    const pixels = Math.min(narrow ? 900 : 1500, Math.round(width * density));
    const height = Math.round(pixels * 992 / viewWidth);
    const key = [Math.round(progress * 1000), pixels, height].join('/');
    if (key === drawKey) return;
    if (canvas.width !== pixels || canvas.height !== height) {
      canvas.width = pixels;
      canvas.height = height;
    }
    draw(progress, viewWidth);
    drawKey = key;
    story.classList.add('show-pour');
  }

  function placeImpact() {
    const box = media.getBoundingClientRect();
    const f = frame.getBoundingClientRect();
    const vw = portrait.matches ? 1040 : 1440;
    const x = portrait.matches ? 232 : 632;
    const fit = getComputedStyle(canvas).objectFit;
    const scale = (fit === 'cover' ? Math.max : Math.min)(box.width / vw, box.height / 900);
    const px = fit === 'fill' ? box.width*x/vw : (box.width-vw*scale)/2 + x*scale;
    const py = fit === 'fill' ? box.height*.60 : (box.height-900*scale)/2 + 540*scale;
    frame.style.setProperty('--impact-x', (box.left-f.left+px)+'px');
    frame.style.setProperty('--impact-y', (box.top-f.top+py)+'px');
  }

  function update(now) {
    request = 0;
    const rect = story.getBoundingClientRect();
    const height = frame.offsetHeight;
    header.classList.toggle('past-pour', rect.bottom < Math.max(header.offsetHeight, height * .62));
    if (!active || document.hidden || !height) return;
    followScroll(clamp(-rect.top / Math.max(1, story.offsetHeight - height)));
    if (introStart !== null) {
      progress = Math.min(signatureTime, Math.max(0, (now - introStart) / 4800));
      if (progress >= signatureTime) introStart = null;
    }
    if (rect.bottom > 0 && rect.top < innerHeight && (introStart === null || now - lastPaint >= 1000 / 30)) {
      paint();
      lastPaint = now;
    }
    const wipe = clamp((height - rect.bottom) / (height * .65));
    story.classList.toggle('is-wiping', wipe > 0 && rect.bottom > 0);
    if (wipe > 0 && rect.bottom > 0) {
      const radius = Math.hypot(frame.offsetWidth, height) / 16;
      frame.style.setProperty('--ripple-scale', String(wipe * wipe * radius));
    }
    if (introStart !== null) schedule();
  }

  function schedule() {
    if (!request) request = requestAnimationFrame(update);
  }
  function resized() { placeImpact(); schedule(); }
  window.addEventListener('scroll', schedule, {passive:true});
  window.addEventListener('resize', resized, {passive:true});
  window.addEventListener('pageshow', resized);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) introStart = null;
    else schedule();
  });
  canvas.addEventListener('contextlost', event => { event.preventDefault(); staticView(); });
  canvas.addEventListener('contextrestored', configure);
  reduced.addEventListener('change', configure);
  portrait.addEventListener('change', resized);
  placeImpact();
  configure();
  schedule();

  function createStudio(ctx, stage, bottle, signature) {
    const tau = Math.PI * 2;
    function sampleMilk(x, y, width, height, dx, dy, dw, dh) {
      const sx = signature.naturalWidth / 1586;
      const sy = signature.naturalHeight / 992;
      ctx.drawImage(signature, x*sx, y*sy, width*sx, height*sy, dx, dy, dw, dh);
    }
    function ellipse(x,y,rx,ry){ctx.beginPath();ctx.ellipse(x,y,rx,ry,0,0,tau);}
    // A bevelled, fluted metal cylinder projected onto the bottle's neck axis.
    function cap(x,y,lift,angle,scale,turn){
      ctx.save();ctx.translate(x,y);ctx.rotate(angle);ctx.scale(scale,scale);
      ctx.translate(-lift*.88,-lift*.50);
      ctx.rotate(-.22-turn*.10);
      const ry=85,rx=32,depth=37;
      const g=ctx.createLinearGradient(0,-ry,0,ry);
      [[0,'#98e3d3'],[.06,'#366c5f'],[.23,'#123d31'],[.54,'#07533c'],[.76,'#19654c'],[.91,'#07392c'],[1,'#9bd1bf']].forEach(c=>g.addColorStop(...c));
      ctx.fillStyle=g;ctx.beginPath();ctx.moveTo(-depth,-ry);ctx.lineTo(4,-ry);
      ctx.ellipse(4,0,rx,ry,0,-Math.PI/2,Math.PI/2);ctx.lineTo(-depth,ry);
      ctx.ellipse(-depth,0,rx,ry,0,Math.PI/2,1.5*Math.PI);ctx.fill();
      ctx.save();ctx.clip();
      for(let j=0;j<36;j++){
        const a=(j/36*tau+turn)%tau;
        if(Math.cos(a)<0)continue;
        const yy=ry*Math.sin(a),xx=rx*Math.cos(a);
        ctx.beginPath();ctx.moveTo(-depth+xx,yy);ctx.lineTo(1+xx,yy);
        ctx.strokeStyle='rgba(184,231,211,'+(.12*Math.abs(Math.cos(a)))+')';ctx.lineWidth=1.5;ctx.stroke();
      }
      ctx.restore();
      const face=ctx.createLinearGradient(-65,-70,5,60);
      face.addColorStop(0,'#4e9c87');face.addColorStop(.37,'#0a4a36');face.addColorStop(.65,'#0b3e30');face.addColorStop(1,'#24624f');
      ellipse(-depth,0,rx,ry);ctx.fillStyle=face;ctx.fill();ctx.strokeStyle='#92c4b1';ctx.lineWidth=2;ctx.stroke();
      ellipse(-depth-1,0,rx*.79,ry*.88);ctx.strokeStyle='#235d49';ctx.stroke();
      ctx.restore();
    }
    // Re-project the photographic glass interior as its milk level changes. The
    // original rim, foot and surrounding reflections stay registered to the plate.
    function glass(t,level){
      if(level<=0)return;
      const bottom=831, top=bottom-level*236, rx=120+level*8;
      ctx.save();ctx.beginPath();ctx.moveTo(697-rx,top);
      ctx.bezierCurveTo(697-rx,top-18,697+rx,top-18,697+rx,top);
      ctx.lineTo(818,817);ctx.bezierCurveTo(818,841,578,841,577,817);ctx.closePath();ctx.clip();
      // Sample the actual body of the milk from the approved frame.
      sampleMilk(570,662,253,162,566,top,265,bottom-top+4);
      ctx.save();ellipse(697,top+1,rx,12);ctx.clip();
      sampleMilk(569,616,254,45,697-rx,top-11,2*rx,24);ctx.restore();
      if(level>.05){
        for(let k=0;k<3;k++){
          const phase=(t*4.3+k/3)%1;
          ellipse(696,top+1,9+phase*rx*.75,1.4+phase*6);
          ctx.lineWidth=1.6*(1-phase)+.5;ctx.strokeStyle='rgba(255,255,246,'+(.34*(1-phase))+')';ctx.stroke();
        }
      }
      ctx.restore();
    }
    function stream(mouth,top,t,release,cutoff){
      if(release<=0||cutoff>=1)return;
      const [mx,my]=mouth, endX=691, endY=top+1;
      const segmentCount=64, gate=interval(.39,.445,t)*(1-interval(.83,.90,t));
      const grow=release, tail=cutoff;
      // Model a ballistic centreline with an elliptical lit cross-section.
      for(let j=0;j<segmentCount;j++){
        const a=mix(tail,grow,j/segmentCount),b=mix(tail,grow,(j+1)/segmentCount);
        if(a>b)continue;
        const row=u=>{
          const x=mix(mx,endX,1-Math.pow(1-u,2.6))+Math.sin(u*13-t*40)*1.3*u;
          const y=mix(my,endY,u);
          const w=(21*(.68+.32*Math.exp(-u*4))+.55*Math.sin(u*21-t*85))*gate;
          return [x,y,w];
        };
        const [x0,y0,w0]=row(a),[x1,y1,w1]=row(b);
        if(w0<.32)continue;
        const grad=ctx.createLinearGradient(x0-w0,0,x0+w0,0);
        [[0,'#c9c1b5'],[.14,'#e8e3d9'],[.38,'#fffaf1'],[.62,'#f5efe4'],[.86,'#e8e0d4'],[1,'#cbc2b8']].forEach(c=>grad.addColorStop(...c));
        ctx.fillStyle=grad;ctx.beginPath();ctx.moveTo(x0-w0,y0-.6);ctx.lineTo(x0+w0,y0-.6);ctx.lineTo(x1+w1,y1+1);ctx.lineTo(x1-w1,y1+1);ctx.fill();
      }
    }
    return function render(t, viewWidth) {
      const scale = ctx.canvas.width / viewWidth;
      ctx.setTransform(scale, 0, 0, ctx.canvas.height / 992, -(1586 - viewWidth) * scale, 0);
      ctx.drawImage(stage,0,0,1586,992);
      const tilt=interval(.12,.53,t),rest=interval(.82,.97,t);
      const angle=mix(.62,.029,tilt)+.17*rest;
      const size=mix(.416,.520,tilt)-.035*rest;
      const ox=mix(843,764,tilt)+37*rest,oy=mix(277,384,tilt)-30*rest;
      const lift=interval(.045,.255,t);
      const level=interval(.415,.91,t);
      glass(t,level);
      ctx.save();ctx.translate(ox,oy);ctx.rotate(angle);ctx.scale(size,size);
      ctx.drawImage(bottle,-201,-629,1774,887);ctx.restore();
      if(t<.34){
        ctx.save();ctx.globalAlpha=1-interval(.19,.34,t);
        cap(ox,oy,lift*170,angle,size/.526,lift*4.7);ctx.restore();
      }
      const mouth=[ox-4,oy+31],milkTop=831-level*236;
      stream(mouth,milkTop,t,interval(.385,.44,t),interval(.865,.915,t));
      // The last discrete drop falls away from the lip and dimples the surface.
      if(t>.895&&t<.957){
        const fall=clamp((t-.895)/.062);
        const dx=mix(ox-6,699,fall),dy=mix(oy+30,milkTop,fall*fall);
        ellipse(dx,dy,4.4,6.4);ctx.fillStyle='#f4eee3';ctx.fill();
      }
      // Keep the front rim of the actual tumbler in front of the moving liquid.
      ctx.save();ctx.beginPath();ctx.moveTo(558,553);ctx.bezierCurveTo(572,568,819,576,837,552);
      ctx.lineTo(835,563);ctx.bezierCurveTo(818,575,572,576,559,562);ctx.closePath();ctx.clip();
      ctx.drawImage(stage,0,0,1586,992);ctx.restore();
      // Match the selected hero photograph precisely at the signature pouring beat.
      const match=interval(.694,.759,t)*(1-interval(.773,.832,t));
      if(match>0){ctx.save();ctx.globalAlpha=match;ctx.drawImage(signature,0,0,1586,992);ctx.restore();}
    };
  }
})();
