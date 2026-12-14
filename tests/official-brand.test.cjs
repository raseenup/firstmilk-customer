/* Official brand assets are local, safe and present across all portal entry points. */
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const p=require('node:path');
const root=p.resolve(__dirname,'..');
const read=name=>fs.readFileSync(p.join(root,name));
const html=name=>read(name).toString('utf8');
const files=['assets/brand/fmv-logo.webp','assets/brand/fmv-icon.webp',
 'assets/brand/fmv-logo.png','assets/brand/favicon.ico',
 'assets/brand/favicon-32.png','assets/brand/apple-touch-icon.png',
 'assets/brand/pwa-icon-192.png','assets/brand/fmv-social-preview.png'];

test('Official logo files exist, are optimized, and have authentic file signatures',()=>{
 for(const filename of files){
   const data=read(filename);
   assert.ok(data.length>100,filename+' appears empty');
   assert.ok(data.length<850_000,filename+' must not slow the site');
   if(filename.endsWith('.png'))assert.equal(data.subarray(0,8).toString('hex'),'89504e470d0a1a0a',filename);
   if(filename.endsWith('.webp'))assert.equal(data.subarray(0,4).toString(),'RIFF',filename);
 }
});
test('All portal pages show the official corporate identity without remote fonts or trackers',()=>{
 const page=html('index.html'),core=html('portal-core.js');
 assert.match(page,/fmv-icon\.webp/);
 assert.match(page,/brand\.css/);
 assert.match(page,/apple-touch-icon\.png/);
 assert.match(page,/manifest\.webmanifest/);
 assert.match(core,/fmv-logo\.webp/);
 assert.match(core,/fmv-auth-brand-img/);
 assert.doesNotMatch(core,/media\.canva\.com/);
});
test('Manifest uses local app icons and carries no customer or admin secrets',()=>{
 const mf=JSON.parse(html('manifest.webmanifest'));
 assert.match(mf.name,/First Milk Venture/);
 assert.ok(mf.icons.every(x=>x.src.startsWith('assets/brand/')));
 assert.equal(mf.display,'standalone');
});
if(fs.existsSync(p.join(root,'website','index.html'))){
 test('Company homepage and Careers use the real logo in header and footer',()=>{
   for(const path of ['website/index.html','website/careers.html']){
     const site=html(path);
     assert.equal((site.match(/fmv-site-mark/g)||[]).length,2);
     assert.match(site,/brand\.css/);
     assert.match(site,/fmv-social-preview\.png/);
     assert.match(site,/apple-touch-icon\.png/);
   }
   assert.match(html('website/chat.js'),/fmv-ai-brand-icon/);
 });
 test('Company website logo is fully self-hosted',()=>{
   assert.ok(read('website/assets/brand/fmv-icon.webp').length>100);
   assert.ok(read('website/assets/brand/fmv-social-preview.png').length>100);
 });
}

test('Customer catalog displays uncropped branded images with a full-image preview',()=>{
 const css=html('portal-theme.css'),app=html('app.js'),page=html('index.html');
 assert.match(css,/\.customer-product-card \.customer-product-visual\{height:auto!important/);
 assert.match(css,/object-fit:contain!important/);
 assert.match(css,/\.fmv-product-full-image img\{[^}]*object-fit:contain/);
 assert.match(app,/data-fmv-image-zoom/);
 assert.match(app,/dialog\.showModal\(\)/);
 assert.match(page,/portal-theme\.css\?v=20261121-catalog-v3/);
 assert.doesNotMatch(css,/\.customer-product-card:hover \.customer-product-image\{transform:scale/);
});

test('The final-loaded branded CSS keeps square product photos in normal document flow',()=>{
 const stylesheet=html('brand.css');
 const page=html('index.html');
 assert.match(stylesheet,/Catalog image hotfix v3/);
 assert.match(stylesheet,/\.customer-product-visual > img\.customer-product-image\{/);
 assert.match(stylesheet,/position:relative!important/);
 assert.match(stylesheet,/object-fit:contain!important/);
 assert.match(stylesheet,/height:auto!important/);
 assert.match(stylesheet,/\.customer-product-image\[hidden\]\{/);
 assert.match(page,/brand\.css\?v=20261121-catalog-v4/);
 assert.match(page,/<script defer src="app\.js\?v=[^"]+"><\/script>/);
});

test('Catalog v4 uses a fresh square media stage rather than legacy cropped visual',()=>{
 const script=html('app.js'),css=html('brand.css'),page=html('index.html');
 const render=script.slice(script.indexOf('function renderProducts(){'),script.indexOf('function adjustQty(id,delta){'));
 const photo=script.slice(script.indexOf('function customerProductVisual(product){'),script.indexOf('function customerPaymentLabel(value){'));
 assert.match(photo,/class="fmv-catalog-photo"/);
 assert.match(photo,/width="1000" height="1000"/);
 assert.doesNotMatch(render,/class="customer-product-visual"/);
 assert.match(render,/class="fmv-catalog-media"/);
 assert.match(render,/data-catalog-version="4"/);
 assert.match(render,/class="fmv-buy-top"/);
 assert.match(render,/class="fmv-buy-actions"/);
 assert.match(render,/onclick="adjustQty/);
 assert.match(render,/onclick="addToCart/);
 assert.match(render,/onclick="subscribeProduct/);
 assert.match(css,/#product-grid \.fmv-catalog-card-v4 img\.fmv-catalog-photo\{/);
 assert.match(css,/aspect-ratio:1 \/ 1!important;object-fit:contain!important/);
 assert.match(page,/brand\.css\?v=20261121-catalog-v4/);
 assert.match(page,/<script defer src="app\.js\?v=[^"]+"><\/script>/);
});


test('customer catalogue prioritizes latest administrator uploads and retains verified website fallback assets',()=>{
 const crypto=require('node:crypto'),vm=require('node:vm'),script=html('app.js');
 const source=script.slice(script.indexOf('function customerWebsitePhoto(product){'),script.indexOf('function customerPaymentLabel(value){'));
 const sandbox={URL,location:{origin:'https://customer.firstmilkventure.com'},FMV:{apiBase:'https://backend.firstmilkventure.com',escape:s=>String(s).replace(/&/g,'&amp;').replace(/"/g,'&quot;')},customerProductIllustration:()=>''};
 vm.createContext(sandbox);vm.runInContext(source,sandbox);
 for(const [file,sha] of [["assets/products/hero-butter-600.webp","667065dd88c76a761b01cdbb83b5f73640225d87"],["assets/products/hero-butter-900.webp","ea94f8dc8def8221409444fa0cced29b99663e53"],["assets/products/hero-curd-600.webp","3cd21c8e7ff961c80d9bf92e6d0f0a767dcb832f"],["assets/products/hero-curd-900.webp","16118d79b233d430c7f49fc01019382edf3b0367"],["assets/products/hero-ghee-600.webp","9ef965c61b3a205f11850881d46c6f6bead689e3"],["assets/products/hero-ghee-900.webp","708b63950ae863bceeb4e0bd042f5335fe61e603"],["assets/products/hero-milk-600.webp","c63ad5371ddb9d968254944cc2080b94893ac005"],["assets/products/hero-milk-900.webp","98410435633ba21a7d033e68d1c31265c6c87c54"]]){
  const data=read(file);
  assert.equal(crypto.createHash('sha1').update('blob '+data.length).update(Buffer.from([0])).update(data).digest('hex'),sha);
  assert.equal(data.toString('ascii',8,12),'WEBP');
 }
 for(const key of ['milk','ghee','curd','butter']){
  const base='assets/products/hero-'+key;
  const result=sandbox.customerProductVisual({name:'Farm Fresh '+key,image_url:'https://backend.firstmilkventure.com/media/products/original.webp'});
  assert.ok(result.includes('src="https://backend.firstmilkventure.com/media/products/original.webp"'));
  assert.ok(!result.includes('srcset='));
  assert.ok(result.includes('data-photo-fallback="'+base+'-900.webp"'));
  const relative=sandbox.customerProductVisual({name:'Farm Fresh '+key,image_url:'/media/products/MEDIA-new-upload'});
  assert.ok(relative.includes('src="https://backend.firstmilkventure.com/media/products/MEDIA-new-upload"'));
  const changed=sandbox.customerProductVisual({name:'Farm Fresh '+key,image_url:'/media/products/MEDIA-replacement'});
  assert.ok(changed.includes('src="https://backend.firstmilkventure.com/media/products/MEDIA-replacement"'));
  assert.ok(!changed.includes('MEDIA-new-upload'));
  const noUpload=sandbox.customerProductVisual({name:'Farm Fresh '+key});
  assert.ok(noUpload.includes('src="'+base+'-900.webp"'));
  assert.ok(noUpload.includes(base+'-600.webp 600w, '+base+'-900.webp 900w'));
  assert.ok(noUpload.includes('data-photo-fallback="assets/products/fmv-'+key+'.svg"'));
  const unsafe=sandbox.customerProductVisual({name:'Farm Fresh '+key,image_url:'javascript:alert(1)'});
  assert.ok(unsafe.includes('src="'+base+'-900.webp"'));
 }
 const paneer=sandbox.customerProductVisual({name:'Fresh Paneer',image_url:'https://backend.firstmilkventure.com/media/products/paneer.webp'});
 assert.ok(paneer.includes('src="https://backend.firstmilkventure.com/media/products/paneer.webp"'));
 assert.equal(sandbox.customerWebsitePhoto({name:'Milk Powder'}),'');
 assert.equal(sandbox.customerWebsitePhoto({name:'Buttermilk'}),'');
 assert.equal(sandbox.customerWebsitePhoto({name:'Salted Butter'}),'');
 assert.doesNotMatch(sandbox.customerProductVisual({name:'Paneer',image_url:'javascript:alert(1)'}),/javascript:/);
 assert.ok(script.includes("photo.removeAttribute('srcset');photo.removeAttribute('sizes');photo.src=fallback"));
 assert.ok(html('index.html').includes('assets/products/hero-milk-900.webp'));
});

test('cart thumbnails follow product IDs and current uploads even when cart text is unchanged',async t=>{
 const {JSDOM}=require('jsdom');
 const dom=new JSDOM('<div id="cart-items-container"></div><div id="cart-total-price"></div>',{
   runScripts:'outside-only',url:'https://customer.firstmilkventure.com/'
 });
 const w=dom.window;
 t.after(()=>w.close());
 await new Promise(resolve=>w.addEventListener('load',resolve,{once:true}));
 w.matchMedia=()=>({matches:false});
 const list=w.document.getElementById('cart-items-container');
 let lastHTML;
 w.FMV={
   apiBase:'https://backend.firstmilkventure.com',escape:String,money:String,
   setHTML(id,markup){
     if(markup!==lastHTML)w.document.getElementById(id).innerHTML=markup;
     lastHTML=markup;
   }
 };
 const milk={id:'milk',name:'Farm Fresh Milk',price:60,unit:'1 Liter'};
 const curd={id:'curd',name:'Fresh Curd',price:90,unit:'500g',image_url:'/media/products/curd.webp'};
 w.productsCatalog=[curd,milk];
 w.cart=[{id:'milk',quantity:4},{id:'curd',quantity:1}];
 const app=html('app.js');
 w.eval(app.slice(app.indexOf('function customerProductIllustration('),app.indexOf('function customerPaymentLabel(')));
 w.eval(app.slice(app.lastIndexOf('function renderCartItems('),app.lastIndexOf('async function checkoutCart(')));
 w.eval(html('experience.js'));
 const photos=()=>list.querySelectorAll('.customer-cart-monogram img.fmv-catalog-photo');
 w.renderCartItems();
 const [first,second]=photos();
 assert.equal(photos().length,2);
 assert.match(first.src,/hero-milk-900\.webp$/);
 assert.equal(first.sizes,'68px');
 assert.equal(first.alt,'');
 assert.equal(second.src,'https://backend.firstmilkventure.com/media/products/curd.webp');
 assert.equal(w.document.getElementById('cart-total-price').textContent,'330');
 curd.image_url='/media/products/replacement.webp';
 w.renderCartItems();
 assert.equal(photos()[0],first);
 assert.match(photos()[1].src,/replacement\.webp$/);
 w.cart.shift();
 curd.image_url='javascript:void(0)';
 w.renderCartItems();
 assert.equal(photos().length,1);
 assert.match(photos()[0].src,/hero-curd-900\.webp$/);
});
