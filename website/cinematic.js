/* First Milk Venture — accessible cinematic product experience.
 * No WebGL, cookies, external libraries, tracking, or backend calls.
 * Pointer effects are opt-in for capable devices; touch and reduced motion
 * always keep the content fully usable. Product descriptions use textContent.
 */
(() => {
  'use strict';
  const track = document.getElementById('dairy-track');
  if (!track) return;
  const stage = track;
  const slides = [...track.querySelectorAll('[data-fmv-card]')];
  const keys = slides.map(slide => slide.dataset.fmvCard);
  const categories = [...document.querySelectorAll('.category-links a')];
  const controls = document.querySelector('.category-controls');
  const positionLabel = controls.querySelector('.category-position');
  const previous = controls.querySelector('[data-step="-1"]');
  const next = controls.querySelector('[data-step="1"]');
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  function chooseProduct(key) {
    if (!keys.includes(key)) return;
    stage.dataset.product = key;
    for (const link of categories) {
      if (link.dataset.category === key) link.setAttribute('aria-current','true');
      else link.removeAttribute('aria-current');
    }
    const selected = keys.indexOf(key);
    previous.disabled = selected === 0;
    next.disabled = selected === keys.length-1;
    positionLabel.textContent = (selected+1)+' / '+keys.length;

  }
  function moveTo(key, animate=true) {
    const selected = keys.indexOf(key);
    if (selected < 0) return;
    chooseProduct(key);
    const left = slides[selected].offsetLeft-slides[0].offsetLeft;
    if (Math.abs(track.scrollLeft-left) > 1) {
      track.scrollTo({left,behavior:animate && !reduceMotion.matches ? 'smooth' : 'instant'});
    }
  }
  function syncFromTrack() {
    if (!track.clientWidth) return;
    const n = Math.max(0,Math.min(keys.length-1,Math.round(track.scrollLeft/track.clientWidth)));
    if (stage.dataset.product !== keys[n]) chooseProduct(keys[n]);
  }
  function categoryFromLocation() {
    return slides.find(slide => '#'+slide.id === location.hash)?.dataset.fmvCard;
  }
  function step(from, direction) {
    return keys[Math.max(0,Math.min(keys.length-1,keys.indexOf(from)+direction))];
  }
  function keyboardCategory(event, from) {
    switch (event.key) {
      case 'Home': return keys[0];
      case 'End': return keys[keys.length-1];
      case 'ArrowLeft': case 'ArrowUp': return step(from,-1);
      case 'ArrowRight': case 'ArrowDown': return step(from,1);
    }
  }
  for (const link of categories) {
    link.addEventListener('click', event => {
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
      event.preventDefault();
      moveTo(link.dataset.category);
    });
    link.addEventListener('keydown', event => {
      const key = keyboardCategory(event,link.dataset.category);
      if (!key) return;
      event.preventDefault();
      categories.find(item => item.dataset.category === key).focus({preventScroll:true});
      moveTo(key);
    });
  }
  previous.addEventListener('click', () => moveTo(step(stage.dataset.product,-1)));
  next.addEventListener('click', () => moveTo(step(stage.dataset.product,1)));
  track.addEventListener('keydown', event => {
    if (event.key === 'ArrowUp' || event.key === 'ArrowDown') return;
    const key = keyboardCategory(event,stage.dataset.product);
    if (key) { event.preventDefault(); moveTo(key); }
  });
  // A swipe, a trackpad gesture and focusing an offscreen link all scroll the
  // native track. Read its settled position, including on older mobile Safari.
  let settleTimer;
  track.addEventListener('scroll', () => {
    clearTimeout(settleTimer);
    settleTimer = setTimeout(syncFromTrack,100);
  },{passive:true});
  track.addEventListener('scrollend',syncFromTrack);
  window.addEventListener('hashchange', () => moveTo(categoryFromLocation(),false));
  if ('ResizeObserver' in window) {
    new ResizeObserver(() => moveTo(stage.dataset.product,false)).observe(track);
  }
  for (const photo of track.querySelectorAll('picture img')) {
    const useOriginal = () => photo.parentElement.querySelector('source')?.remove();
    photo.addEventListener('error',useOriginal,{once:true});
    if (photo.currentSrc && photo.complete && !photo.naturalWidth) useOriginal();
  }
  moveTo(categoryFromLocation() || 'milk',false);
  controls.hidden = false;

})();
