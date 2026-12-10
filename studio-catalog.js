/* Category filters preserve the live product nodes and quantity selections. */
(() => {
  'use strict';
  const grid=document.getElementById('product-grid'),buttons=document.getElementById('studio-category-buttons'),status=document.getElementById('studio-catalog-status');
  if(!grid||!buttons||!status)return;
  const labels={all:'All products',milk:'Milk',ghee:'Ghee',curd:'Curd',butter:'Butter',paneer:'Paneer & cheese',other:'Other essentials'};
  let selected='all';
  function update(){
    const cards=[...grid.querySelectorAll('[data-studio-category]')],available=new Set(cards.map(c=>c.dataset.studioCategory));
    if(selected!=='all'&&!available.has(selected))selected='all';
    const keys=Object.keys(labels).filter(key=>key==='all'||available.has(key));
    const existing=[...buttons.querySelectorAll('button')].map(b=>b.dataset.category);
    if(existing.join()!==keys.join()){
      buttons.replaceChildren();
      for(const key of keys){
        const b=document.createElement('button');b.type='button';b.dataset.category=key;b.textContent=labels[key];buttons.append(b);
      }
    }
    let visible=0;
    for(const card of cards){card.hidden=selected!=='all'&&card.dataset.studioCategory!==selected;if(!card.hidden)visible++;}
    for(const b of buttons.querySelectorAll('button'))b.setAttribute('aria-pressed',String(b.dataset.category===selected));
    status.textContent=cards.length?visible+' '+(visible===1?'product':'products'):'';
  }
  buttons.addEventListener('click',e=>{const b=e.target.closest('button[data-category]');if(b&&Object.hasOwn(labels,b.dataset.category)){selected=b.dataset.category;update();}});
  new MutationObserver(update).observe(grid,{childList:true});
  update();
})();
