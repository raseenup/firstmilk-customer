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
    story.classList.remove('is-interactive', 'show-pour');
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
    if (introStart !== null) schedule();
  }

  function schedule() {
    if (!request) request = requestAnimationFrame(update);
  }
  window.addEventListener('scroll', schedule, {passive:true});
  window.addEventListener('resize', schedule, {passive:true});
  window.addEventListener('pageshow', schedule);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) introStart = null;
    else schedule();
  });
  canvas.addEventListener('contextlost', event => { event.preventDefault(); staticView(); });
  canvas.addEventListener('contextrestored', configure);
  reduced.addEventListener('change', configure);
  portrait.addEventListener('change', schedule);
  configure();
  schedule();

  function createStudio(ctx, stage, bottle, signature) {
    const tau = Math.PI * 2;
    const photoScaleX = signature.naturalWidth / 1586;
    const photoScaleY = signature.naturalHeight / 992;
    function sampleMilk(x, y, width, height, dx, dy, dw, dh) {
      ctx.drawImage(signature, x*photoScaleX, y*photoScaleY, width*photoScaleX, height*photoScaleY, dx, dy, dw, dh);
    }
    function photoPatch(x, y, width, height) {
      const patch = document.createElement('canvas');
      patch.width = width;
      patch.height = height;
      patch.getContext('2d').drawImage(signature, x*photoScaleX, y*photoScaleY,
        width*photoScaleX, height*photoScaleY, 0, 0, width, height);
      return patch;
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
    // Left and right edges measured on the approved pour photograph. Continue
    // its narrowing arc below the photographed level for the initially empty glass.
    const outline = [
      [382,791,793], [388,778,794], [397,758,796], [406,743,796],
      [415,737,795], [425,732,790], [435,727,783], [451,719,768],
      [463,715,757], [482,709,746], [510,701,738], [540,693,725],
      [560,689,719], [582,684,713], [615,678,705], [645,673,699],
      [725,662,687], [825,650,674], [947,638,660]
    ];
    const lipY = outline[0][0];
    const lipX = 792;
    const jetLeft = 636;
    function edgesAt(y) {
      let i = 1;
      while (i < outline.length - 1 && outline[i][0] < y) i++;
      const a = outline[i-1], b = outline[i];
      const f = clamp((y-a[0])/(b[0]-a[0]));
      return [mix(a[1],b[1],f), mix(a[2],b[2],f)];
    }
    // Bake the photographed stream once. Exclude the fixed glass rim from the
    // sample because the moving liquid passes behind the real rim on the stage.
    const jet = document.createElement('canvas');
    jet.width = 164;
    jet.height = outline[outline.length-1][0] - lipY;
    const texture = jet.getContext('2d');
    texture.beginPath();
    outline.forEach(([y,left], i) => {
      if (i === 0) texture.moveTo(left-jetLeft,y-lipY);
      else texture.lineTo(left-jetLeft,y-lipY);
    });
    for (const [y,,right] of outline.slice().reverse()) texture.lineTo(right-jetLeft,y-lipY);
    texture.closePath();
    texture.clip();
    for (let row=0; row<jet.height; row++) {
      const y = lipY + row;
      const sampleY = y >= 562 && y <= 574 ? 558 : Math.min(y,613);
      const [left,right] = edgesAt(y);
      const [sourceLeft,sourceRight] = edgesAt(sampleY);
      const inset = Math.min(1.5,(sourceRight-sourceLeft)/4);
      texture.drawImage(signature, (sourceLeft+inset)*photoScaleX, sampleY*photoScaleY,
        (sourceRight-sourceLeft-2*inset)*photoScaleX, 1.3*photoScaleY,
        left-jetLeft-1, row, right-left+2, 1.25);
    }

    const floorY = 816;
    const glassX = 697;
    // Reconstruct the foam underneath the photographed jet from nearby clean
    // foam, following the perspective of the ellipse to keep its back edge intact.
    const foam = photoPatch(564,618,266,56);
    const foamCtx = foam.getContext('2d');
    const ellipseHeight = x => Math.sqrt(Math.max(.01,1-((x-glassX)/133)**2));
    for (let col=80; col<222; col++) {
      const x = 564+col;
      const sourceX = 637+25*Math.sin((x-635)/25);
      const ratio = ellipseHeight(sourceX)/ellipseHeight(x);
      foamCtx.globalAlpha = interval(644,673,x)*(1-interval(746,786,x));
      foamCtx.drawImage(signature, sourceX*photoScaleX, (637-19*ratio)*photoScaleY,
        1.4*photoScaleX, 56*ratio*photoScaleY, col, 0, 1, 56);
    }
    foamCtx.globalAlpha = 1;
    foamCtx.globalCompositeOperation = 'destination-in';
    const foamEdge = foamCtx.createLinearGradient(0,0,0,56);
    foamEdge.addColorStop(0,'white');
    foamEdge.addColorStop(.69,'white');
    foamEdge.addColorStop(1,'transparent');
    foamCtx.fillStyle = foamEdge;
    foamCtx.fillRect(0,0,266,56);

    const contact = photoPatch(662,633,105,23);
    const contactCtx = contact.getContext('2d');
    contactCtx.translate(52.5,11.5);
    contactCtx.scale(52.5,11.5);
    const contactEdge = contactCtx.createRadialGradient(0,0,0,0,0,1);
    contactEdge.addColorStop(0,'white');
    contactEdge.addColorStop(.45,'white');
    contactEdge.addColorStop(1,'transparent');
    contactCtx.globalCompositeOperation = 'destination-in';
    contactCtx.fillStyle = contactEdge;
    contactCtx.fillRect(-1,-1,2,2);

    // Register the wet neck from the reference to the open-bottle cutout. Its
    // glass threads stay in front of the reservoir where it meets the stream.
    const throatPhoto = photoPatch(718,351,142,118);
    const throatCtx = throatPhoto.getContext('2d');
    const neckEdge = throatCtx.createLinearGradient(80,0,142,0);
    neckEdge.addColorStop(0,'white');
    neckEdge.addColorStop(1,'transparent');
    throatCtx.globalCompositeOperation = 'destination-in';
    throatCtx.fillStyle = neckEdge;
    throatCtx.fillRect(0,0,142,118);
    throatCtx.beginPath();
    throatCtx.moveTo(9,63);
    throatCtx.bezierCurveTo(35,45,79,21,142,1);
    throatCtx.lineTo(142,93);
    throatCtx.bezierCurveTo(102,110,56,126,17,106);
    throatCtx.closePath();
    throatCtx.fillStyle = 'white';
    throatCtx.fill();
    const wetNeck = document.createElement('canvas');
    wetNeck.width = 312;
    wetNeck.height = 245;
    const neckCtx = wetNeck.getContext('2d');
    neckCtx.translate(96,81);
    neckCtx.save();
    neckCtx.translate(61,-9);
    neckCtx.transform(1.924,-.094,.068,1.856,0,0);
    neckCtx.drawImage(throatPhoto,718-lipX,351-lipY);
    neckCtx.restore();
    neckCtx.globalCompositeOperation = 'destination-in';
    neckCtx.drawImage(bottle,-201,-629,1774,887);
    // Integral of the smooth opening/closing rate. The glass gains volume
    // from the first contact until the last trickle, also when scrolled in reverse.
    function accumulated(t, start, end) {
      const u = clamp((t-start)/(end-start));
      return (end-start)*u*u*u*(1-u/2) + Math.max(0,t-end);
    }
    function liquidSurface(level, wet, y, hitX) {
      const x = mix(hitX,glassX,wet);
      const radius = mix(121,134,level)*wet;
      const depth = mix(15,19,level)*wet;
      return {x, y, radius, depth, footRadius:121*wet, footDepth:16*wet};
    }
    function glass(surface) {
      const {x,y,radius,depth,footRadius,footDepth} = surface;
      if (radius < .1) return;
      ctx.save();
      ctx.beginPath();
      ctx.ellipse(x,y,radius,depth,0,Math.PI,tau);
      ctx.lineTo(x+footRadius,floorY);
      ctx.ellipse(x,floorY,footRadius,footDepth,0,0,Math.PI);
      ctx.closePath();
      ctx.clip();
      // Keep the photographic shading registered to the gently tapered walls.
      const height = floorY + footDepth - y;
      for (let band=0; band<8; band++) {
        const f = band/8;
        const sourceRadius = mix(131,121,f);
        const destRadius = mix(radius,footRadius,f);
        sampleMilk(glassX-sourceRadius,650+184*f,2*sourceRadius,24,
          x-destRadius,y+height*f,2*destRadius,height/8+.7);
      }
      ctx.drawImage(foam,x-radius,y-depth,2*radius,56*depth/19);
      ctx.restore();
    }
    return function render(t, viewWidth) {
      const scale = ctx.canvas.width / viewWidth;
      ctx.setTransform(scale, 0, 0, ctx.canvas.height / 992, -(1586 - viewWidth) * scale, 0);
      ctx.drawImage(stage,0,0,1586,992);
      const tilt=interval(.12,.41,t),rest=interval(.87,.98,t);
      const angle=mix(.62,.029,tilt)+.17*rest;
      const size=mix(.416,.520,tilt)-.035*rest;
      const ox=mix(843,764,tilt)+37*rest,oy=mix(277,384,tilt)-30*rest;
      const lift=interval(.045,.255,t);
      const start=.375, open=.47, close=.83, end=.91;
      const strength = Math.sqrt(interval(start,open,t)*(1-interval(close,end,t)));
      const total = (close+end-start-open)/2;
      const level = clamp((accumulated(t,start,open)-accumulated(t,close,end))/total);
      const wet = Math.sqrt(interval(0,.035,level));
      const top = floorY - 232*level;
      const contactY = top + 3*wet;
      // The wet edge moves from the low lip back into the throat as flow widens.
      // Rotate that point with the bottle so the stream is attached at either tilt.
      const lipLocalX = mix(-4,61,strength), lipLocalY = mix(103,-9,strength);
      const mouthX = ox+size*(lipLocalX*Math.cos(angle)-lipLocalY*Math.sin(angle));
      const mouthY = oy+size*(lipLocalX*Math.sin(angle)+lipLocalY*Math.cos(angle));
      const scaleY = size/.52, scaleX = scaleY*strength;
      const length = (contactY-mouthY)/scaleY;
      const [left,right] = edgesAt(lipY+length);
      const hitX = mouthX+((left+right)/2-lipX)*scaleX;
      const surface = liquidSurface(level,wet,top,hitX);
      glass(surface);
      ctx.save();ctx.translate(ox,oy);ctx.rotate(angle);ctx.scale(size,size);
      ctx.drawImage(bottle,-201,-629,1774,887);
      const wetLip = interval(start-.025,start+.012,t)*(1-interval(end-.006,end+.03,t));
      if (wetLip > 0) {
        ctx.globalAlpha = wetLip;
        // Reveal liquid from the bottom of the neck up to the same lip point
        // as the jet, leaving the clear part of the aperture visible.
        ctx.beginPath();
        ctx.moveTo(-96,lipLocalY+(lipLocalX+96)*.49-2);
        ctx.lineTo(lipLocalX,lipLocalY-2);
        ctx.bezierCurveTo(lipLocalX+40,lipLocalY-23,146,-53,216,-82);
        ctx.lineTo(216,164);
        ctx.lineTo(-96,164);
        ctx.closePath();
        ctx.clip();
        ctx.drawImage(wetNeck,-96,-81);
      }
      ctx.restore();
      if(t<.34){
        ctx.save();ctx.globalAlpha=1-interval(.19,.34,t);
        cap(ox,oy,lift*170,angle,size/.526,lift*4.7);ctx.restore();
      }
      if (strength > 0 && length > 0) {
        // Crop at the current milk surface; the stream is connected even if
        // the visitor pauses on the very first or very last pouring frame.
        ctx.drawImage(jet,0,0,jet.width,length,
          mouthX+(jetLeft-lipX)*scaleX,mouthY,jet.width*scaleX,contactY-mouthY);
        const splash = strength*wet;
        if (splash > .02) {
          ctx.save();
          ellipse(surface.x,top,surface.radius,surface.depth);
          ctx.clip();
          ctx.drawImage(contact,hitX-26*splash,contactY-10*splash,105*splash,23*splash);
          ctx.restore();
        }
      }
      // Keep the front rim of the actual tumbler in front of the moving liquid.
      ctx.save();ctx.beginPath();ctx.moveTo(558,553);ctx.bezierCurveTo(572,568,819,576,837,552);
      ctx.lineTo(835,563);ctx.bezierCurveTo(818,575,572,576,559,562);ctx.closePath();ctx.clip();
      ctx.globalCompositeOperation='lighten';
      ctx.drawImage(stage,0,0,1586,992);ctx.restore();
    };
  }
})();
