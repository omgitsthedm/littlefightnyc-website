/* The sculpture system's visible contract, exercised in installed Chrome.
 * Source identities, real screen provenance, every tile, small viewports,
 * enlarged text, keyboard return, and reader accessibility are release facts.
 */
'use strict';
const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const {chromium,webkit}=require('@playwright/test');
const {AxeBuilder}=require('@axe-core/playwright');
const app=path.resolve(__dirname,'..');
const curation=JSON.parse(fs.readFileSync(path.join(app,'preview-content/homepage-curation.json')));
const reviewSources=JSON.parse(fs.readFileSync(path.join(app,'preview-content/reviews.json'))).reviews;
const reviewPaths=new Map(reviewSources.map(review=>[review.id,`/reviews/${review.id}/`]));
const removedIds=new Set(['brand-brief',...curation.hiddenTiles.map(tile=>tile.id)]);
const expectedTiles=curation.expectedVisibleCount;
const expectedIllustrated=expectedTiles-curation.retainedReviewIds.length;
const evidence=path.resolve(app,'../.lifi/evidence/visual-overhaul');
const base=process.env.SCULPTURE_URL||process.env.PREVIEW_URL||'http://127.0.0.1:51944';
const isWebKit=process.argv.includes('--webkit');
const engineName=isWebKit?'webkit':'chrome';
const reportFile=isWebKit?'sculpture-webkit-verification.json':'sculpture-verification.json';
const report={browser:isWebKit?'Playwright WebKit':'Installed Google Chrome',checks:[],errors:[],resources:[],screenshots:[],physicalDevices:'Not verified by this desktop browser run'};
const check=(name,condition,detail)=>{report.checks.push({name,passed:Boolean(condition),detail});};
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function settled(page){await page.evaluate(()=>document.fonts.ready);await delay(500);}
async function geometry(page,label){
 const result=await page.locator('#canvas .sculpture-tile').evaluateAll(tiles=>{
  const rect=n=>{const r=n.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:r.width,height:r.height}};
  const inside=(a,b)=>a.left>=b.left-2&&a.right<=b.right+2&&a.top>=b.top-2&&a.bottom<=b.bottom+2;
  const problems=[];
  for(const tile of tiles){
   const box=rect(tile),art=tile.querySelector('.sculpture-art'),img=art?.querySelector('img');
   const icon=tile.querySelector('.sculpture-symbol');
   if(!icon || !inside(rect(icon),box) || rect(icon).width<28 || rect(icon).height<28 || getComputedStyle(icon).maskImage==='none')problems.push({id:tile.dataset.answer,issue:'matching icon missing, clipped, or too small'});
   if(tile.dataset.sculptureKind==='review'){
    if(art||tile.dataset.sculptureArt)problems.push({id:tile.dataset.answer,issue:'review has unwanted 3D art'});
   }else if(!img){problems.push({id:tile.dataset.answer,issue:'missing topic illustration'});}
   else{
    if(!inside(rect(img),box))problems.push({id:tile.dataset.answer,issue:'art outside tile',image:rect(img),box});
    if(rect(img).height<44||rect(img).width<44)problems.push({id:tile.dataset.answer,issue:'art too small',image:rect(img)});
   }
   for(const node of tile.querySelectorAll('.sculpture-title,.sculpture-description,.sculpture-lab-action')){
    const textNodes=[];const walker=document.createTreeWalker(node,NodeFilter.SHOW_TEXT);let text;
    while((text=walker.nextNode()))if(!text.parentElement.closest('.sr-only,[aria-hidden="true"]'))textNodes.push(text);
    if(textNodes.some(text=>{const range=document.createRange();range.selectNodeContents(text);return [...range.getClientRects()].some(r=>!inside(r,box))}))problems.push({id:tile.dataset.answer,issue:'text outside tile',text:node.textContent});
    if(parseFloat(getComputedStyle(node).fontSize)<16)problems.push({id:tile.dataset.answer,issue:'text below 16px'});
   }
  }
  const grids=[...document.querySelectorAll('[data-topic-grid]')];
  for(const grid of grids){const cards=[...grid.children].filter(e=>e.matches('.tile'));for(let i=0;i<cards.length;i++)for(let j=i+1;j<cards.length;j++){const a=rect(cards[i]),b=rect(cards[j]);const area=Math.max(0,Math.min(a.right,b.right)-Math.max(a.left,b.left))*Math.max(0,Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top));if(area>3)problems.push({issue:'tiles overlap',a:cards[i].dataset.answer,b:cards[j].dataset.answer,area});}}
  return {problems,count:tiles.length,overflow:document.documentElement.scrollWidth>innerWidth+1};
 });
 check(label+' has the 58 approved sculptural tiles',result.count===expectedTiles,result.count);
 check(label+' has no horizontal overflow',!result.overflow);
 check(label+' keeps words and sculpture inside every tile',result.problems.length===0,result.problems);
}
async function collectionRhythm(page, width) {
 const groups = await page.locator('[data-topic-grid]:not([data-sculpture-layout=compact])').evaluateAll(grids => grids.map(grid => {
  const cards = [...grid.querySelectorAll(':scope > .tile')];
  const boxes = cards.map(card => card.getBoundingClientRect());
  const areas = cards.map(card => card.clientWidth * card.clientHeight).sort((a, b) => a - b);
  return {
   topic: grid.dataset.topicGrid,
   medianArea: areas[Math.floor(areas.length / 2)],
   maxHeight: Math.max(...cards.map(card => card.getBoundingClientRect().height)),
   footprints: new Set(boxes.map(box => Math.round(box.width/4)+':'+Math.round(box.height/4))).size,
   heights: new Set(boxes.map(box => Math.round(box.height))).size,
   interlocks: boxes.some(a => boxes.some(b => b.top > a.top + 12 && b.top < a.bottom - 12 && (b.left >= a.right - 1 || b.right <= a.left + 1))),
   consistentType: cards.every(card => {
    const font = parseFloat(getComputedStyle(card.querySelector('.sculpture-title')).fontSize);
    const icon = card.querySelector('.sculpture-symbol').getBoundingClientRect();
    return font >= 18 && font <= 20.1 && Math.abs(icon.width - 28) < .1 && Math.abs(icon.height - 28) < .1;
   })
  };
 }));
 const medians = groups.map(group => group.medianArea);
 check(width+'px keeps the four category tile scales comparable',groups.length===4 && Math.max(...medians)/Math.min(...medians)<1.8,groups);
 check(width+'px avoids oversized collection tiles after interactive previews load',groups.every(group=>group.maxHeight<=420),groups);
 check(width+'px uses one title and icon scale across all collections',groups.every(group=>group.consistentType),groups);
 if(width>=744)check(width+'px keeps varied, interlocking compositions in every category',groups.every(group=>group.footprints>=3&&group.heights>=2&&group.interlocks),groups);
 const websites=groups.find(group=>group.topic==='web');
 const others=groups.filter(group=>group.topic!=='web').map(group=>group.medianArea).sort((a,b)=>a-b);
 check(width+'px prevents Websites from dominating the typical tile scale',websites.medianArea<=others[1]*1.25,groups);
}
async function materialMotion(browser,inventory){
 const context=await browser.newContext({viewport:{width:1440,height:1000},reducedMotion:'no-preference'});
 const page=await context.newPage();
 page.on('pageerror',e=>report.errors.push(e.message));
 page.on('response',r=>{if(r.url().startsWith(base)&&r.status()>=400)report.resources.push([r.status(),r.url()]);});
 await page.goto(base+'/?qa=1');await settled(page);
 const rows=[];
 for(const tile of inventory){
  const card=page.locator(`[data-answer="${tile.id}"]`);
  await card.scrollIntoViewIfNeeded();await delay(120);
  await page.waitForFunction(()=>!document.querySelector('.sculpture-tile.is-performing'),null,{timeout:5000});
  // The clay arrival lasts longer than the icon's CSS settle. A focus request
  // during that arrival intentionally does not restart it; wait for rest before
  // checking a fresh, user-triggered move (especially across WebKit round trips).
  await page.waitForFunction(id=>!document.querySelector(`[data-answer="${id}"] [data-clay-running="true"]`),tile.id,{timeout:5000});
  await page.evaluate(()=>document.activeElement?.blur());
  await card.focus();await delay(50);
  const animation=await card.evaluate(card=>{
   const inspect=selector=>{const node=card.querySelector(selector);const style=getComputedStyle(node);const active=node.getAnimations().find(a=>a.playState==='running');return {name:style.animationName,transform:style.transform,duration:active?.effect.getTiming().duration,iterations:active?.effect.getTiming().iterations}};
   return {...(card.dataset.sculptureKind==='review'||card.querySelector('[data-clay-icon],[data-clay-cutout]')?{}:{art:inspect('.sculpture-art img')}),icon:inspect('.sculpture-symbol')};
  });
  rows.push({id:tile.id,...animation});
  check(tile.id+' has visible finite material and icon motion',Object.values(animation).every(a=>a.name.startsWith('sculpture-')&&a.transform!=='none'&&a.duration>=250&&a.duration<=400&&a.iterations===1),animation);
  if(await card.locator('[data-clay-cutout]').count()){
   const cutout=card.locator('[data-clay-cutout]');
   await page.waitForFunction(id=>{const s=document.querySelector(`[data-answer="${id}"] [data-clay-cutout]`);return s?.dataset.clayRunning==='true'&&Number(s.dataset.clayPose)>0;},tile.id,{timeout:5000});
   const moving=await cutout.evaluate(s=>({poster:s.querySelector('img').currentSrc,parts:[...s.querySelectorAll('[data-cutout-part]')].map(n=>n.getAttribute('transform')),transform:s.style.transform}));
   check(tile.id+' moves its clay cutout or separate sculpted parts',moving.parts.some(Boolean)||Boolean(moving.transform),moving);
   await page.waitForFunction(id=>document.querySelector(`[data-answer="${id}"] [data-clay-cutout]`)?.dataset.clayRunning==='false',tile.id,{timeout:3000});
   check(tile.id+' returns to the identical transparent PNG at rest',await cutout.evaluate((s,poster)=>s.querySelector('img').currentSrc===poster&&getComputedStyle(s.querySelector('img')).visibility==='visible'&&!s.classList.contains('is-articulated')&&!s.style.transform,moving.poster));
  }
  if(await card.locator('[data-clay-icon]').count()){
   await page.waitForFunction(id=>{const s=document.querySelector(`[data-answer="${id}"] [data-clay-icon]`);return s?.dataset.clayRunning==='true'&&Number(s.dataset.clayPose)>0;},tile.id,{timeout:5000});
   const clay=await card.locator('[data-clay-icon]').evaluate(s=>({pose:Number(s.dataset.clayPose),poster:s.querySelector('.clay-rest').currentSrc,articulated:s.classList.contains('is-articulated'),transforms:[...s.querySelectorAll('[data-layer],[data-mesh]')].map(n=>n.getAttribute('transform'))}));
   check(tile.id+' moves articulated clay parts while retaining a static photograph',clay.articulated&&clay.pose<13&&clay.transforms.some(Boolean),clay);
   await page.waitForFunction(id=>document.querySelector(`[data-answer="${id}"] [data-clay-icon]`)?.dataset.clayPose==='13',tile.id,{timeout:3000});
   const rest=await card.locator('[data-clay-icon]').evaluate(s=>({running:s.dataset.clayRunning,poster:s.querySelector('.clay-rest').currentSrc,visible:getComputedStyle(s.querySelector('.clay-rest')).visibility,articulated:s.classList.contains('is-articulated')}));
   check(tile.id+' ends on the identical original photograph without a loop',rest.running==='false'&&!rest.articulated&&rest.visible==='visible'&&rest.poster===clay.poster,rest);
  }
 }
 await delay(500);
 check('Material animation settles without an idle loop',await page.locator('.sculpture-tile').evaluateAll(tiles=>tiles.every(tile=>tile.getAnimations({subtree:true}).every(a=>a.playState!=='running'))));
 // Exercise the real UI control and OS preference independently.
 await page.locator('#explore-toggle').click();await page.locator('#motion-toggle').click();await page.locator('#explore-menu .menu-close').click();
 await page.locator('[data-answer="software-business-ownership"]').focus();
 await delay(60);
 check('Pause control stops all sculpture motion',await page.locator('.sculpture-tile').evaluateAll(tiles=>document.body.classList.contains('no-motion')&&tiles.every(t=>t.getAnimations({subtree:true}).every(a=>a.playState!=='running'))));
 check('Pause control returns every clay scene to its static photograph',await page.locator('[data-clay-icon],[data-clay-cutout]').evaluateAll(scenes=>scenes.every(s=>s.dataset.clayRunning==='false'&&!s.classList.contains('is-articulated'))));
 await page.emulateMedia({reducedMotion:'reduce'});await page.reload();await settled(page);
 await page.locator(`[data-answer="${inventory[0].id}"]`).focus();
 check('OS reduced motion keeps every icon and sculpture static',await page.locator('.sculpture-tile').evaluateAll(tiles=>tiles.every(t=>[...t.querySelectorAll('.sculpture-symbol,.sculpture-art img')].every(n=>getComputedStyle(n).animationName==='none'&&getComputedStyle(n).transform==='none'))));
 check('OS reduced motion keeps every clay scene at rest',await page.locator('[data-clay-icon],[data-clay-cutout]').evaluateAll(scenes=>scenes.every(s=>s.dataset.clayRunning==='false'&&!s.classList.contains('is-articulated'))));
 fs.writeFileSync(path.join(evidence,`all-curated-motion-${engineName}.json`),JSON.stringify(rows,null,2));await context.close();
}
async function main(){
 fs.mkdirSync(evidence,{recursive:true});
 const baseline=JSON.parse(fs.readFileSync(path.resolve(app,'../.lifi/design-source/sculpture/previous-site.json')));
 const inventory=JSON.parse(fs.readFileSync(path.join(app,'dist/sculpture-inventory.json')));
 check('Only the approved homepage cuts are hidden; retained destinations and local review backs match',!inventory.some(t=>removedIds.has(t.id))&&baseline.tiles.filter(t=>!removedIds.has(t['data-answer'])).every(t=>inventory.some(i=>i.id===t['data-answer']&&i.href===(reviewPaths.get(t['data-answer'])||t.href)))&&inventory.length===expectedTiles);
 const originalReviews=reviewSources.filter(review=>baseline.tiles.some(tile=>tile['data-answer']===review.id));
 check('Local review backs retain every original Google source',originalReviews.length===7&&originalReviews.every(review=>baseline.tiles.some(tile=>tile['data-answer']===review.id&&tile.href===review.sourceUrl))&&reviewSources.every(review=>review.sourceUrl.startsWith('https://www.google.com/maps/')||review.sourceUrl.startsWith('https://maps.app.goo.gl/')));
 check('Every named hidden destination remains generated',curation.hiddenTiles.every(tile=>fs.existsSync(path.join(app,'dist',tile.path,'index.html'))));
 const illustrated=inventory.filter(t=>t.art);
 check('All 51 illustrated tiles use globally unique artwork',illustrated.length===expectedIllustrated&&new Set(illustrated.map(t=>t.art)).size===expectedIllustrated);
 check('No large extruded symbol illustrations remain',illustrated.every(t=>!t.art.startsWith('cast-')));
 check('Unique artwork names resolve to 51 different image files',new Set(illustrated.map(t=>crypto.createHash('sha256').update(fs.readFileSync(t.pngArt?path.join(app,'dist/assets/clay-png',t.pngArt+'.png'):path.join(app,'dist/assets/sculpture',t.art+'.webp'))).digest('hex'))).size===expectedIllustrated);
 check('Every review tile has no 3D star illustration',inventory.filter(t=>t.kind==='review').length===reviewSources.length&&inventory.filter(t=>t.kind==='review').every(t=>t.art===null));
 for(const art of ['printer','security','clay-software-v1'])check(art+' appears exactly once among all tiles',inventory.filter(t=>t.art===art).length===1);
 check('Exactly the reviewed five clay designs are installed',inventory.filter(t=>t.art?.startsWith('clay-')).length===5&&['browser','storefront','router','notebook','software'].every(name=>inventory.some(t=>t.art===`clay-${name}-v1`)));
 const routes=JSON.parse(fs.readFileSync(path.join(app,'dist/reader-routes.json')));
 // Routes merged on purpose (preview-content/consolidation.json) 301 to their replacement.
 const consolidation=JSON.parse(fs.readFileSync(path.join(app,'preview-content/consolidation.json')));
 const merged=new Set([...Object.keys(consolidation.retired),...Object.keys(consolidation.renamed)]);
 const kept=Object.entries(baseline.routes).filter(([route])=>!merged.has(route));
 const added=Object.values(consolidation.renamed).filter(route=>!(route in baseline.routes)).length;
 // Case studies published after the baseline (preview-content/cases.json) are
// self-mapped reader routes. Explicitly require the four published editorial additions too.
const editorialRoutes=['/answers/managed-it-vs-break-fix-small-business/','/answers/website-redesign-checklist-small-business/','/answers/what-drives-the-cost-of-a-small-business-website-nyc/','/journal/google-business-profile-photos-for-nyc-shops/'];
const newCaseRoutes=JSON.parse(fs.readFileSync(path.join(app,'preview-content/cases.json'))).map(c=>`/case-studies/${c.slug}/`).filter(route=>!(route in baseline.routes));
check('All '+kept.length+' prior reader mappings outside the consolidation retained with one review back per verified review',kept.every(([route,target])=>routes[route]===target)&&Object.keys(routes).length===kept.length+added+reviewSources.length+newCaseRoutes.length+editorialRoutes.length&&editorialRoutes.every(route=>routes[route]===route)&&[...reviewPaths.values()].every(route=>routes[route]===route)&&newCaseRoutes.every(route=>routes[route]===route));
 const receipts=JSON.parse(fs.readFileSync(path.resolve(app,'../.lifi/design-source/sculpture/screen-composites.json')));
 check('Every composited screenshot source remains byte exact',receipts.every(r=>crypto.createHash('sha256').update(fs.readFileSync(path.resolve(app,r.source))).digest('hex')===r.sourceSha256));
 const approved=JSON.parse(fs.readFileSync(path.resolve(app,'../.lifi/design-source/sculpture/clay-release.json')));
 const socialPins=JSON.parse(fs.readFileSync(path.join(app,'preview-content/social-cards.json'))).protectedDocuments;
 const sha=value=>crypto.createHash('sha256').update(value).digest('hex');
 check('VERA retains protected assets, reviewed copy and verified share metadata',Object.entries({...baseline.protectedVera,...approved.protectedVeraCopyOverrides}).every(([f,hash])=>{
  const bytes=fs.readFileSync(path.join(app,'public',f)),pin=socialPins[f];
  if(!pin)return sha(bytes)===hash;
  const html=bytes.toString('utf8');
  return f.endsWith('/index.html')&&pin.baselineSha256===hash&&sha(bytes)===pin.sha256&&sha(html.slice(html.indexOf('<body')))===pin.bodySha256;
 }));
 const browser=isWebKit?await webkit.launch({headless:true}):await chromium.launch({channel:'chrome',headless:true});
 report.version=browser.version();
 try{
  const context=await browser.newContext({viewport:{width:1440,height:1000},reducedMotion:'reduce'});
  await context.route('**/*',route=>['GET','HEAD'].includes(route.request().method())?route.continue():route.abort());
  const page=await context.newPage();page.on('pageerror',e=>report.errors.push(e.message));page.on('response',r=>{if(r.url().startsWith(base)&&r.status()>=400)report.resources.push([r.status(),r.url()]);});
  await page.goto(base+'/?qa=1');await settled(page);
  check('Website case studies use desktop, tablet, iPhone and Duo presentations',await page.locator('[data-topic-grid="web"] [data-device]').evaluateAll(cards=>cards.length===9&&['desktop','tablet','iphone','duo'].every(device=>cards.some(card=>card.dataset.device===device))));
  check('Hero uses the approved clay neighborhood with two client projects and four service rooms',await page.locator('.sculpture-hero').evaluate(hero=>hero.dataset.hero==='clay-neighborhood'&&hero.querySelectorAll('.clay-hero-project[aria-label]').length===2&&hero.querySelectorAll('.clay-room-link[aria-label]').length===4&&hero.querySelectorAll('.clay-equipment').length===2&&hero.querySelectorAll('.clay-cloud').length===4));
  check('Category icons distinguish every non-review tile',await page.locator('[data-topic-grid]').evaluateAll(grids=>grids.every(grid=>{const icons=[...grid.querySelectorAll('.tile:not(.review-tile)')].map(t=>t.dataset.sculptureIcon);return icons.length===new Set(icons).size})));
  await page.locator('.sculpture-object').evaluateAll(async imgs=>{await Promise.all(imgs.map(async img=>{img.loading='eager';try{await img.decode()}catch(error){throw new Error(img.currentSrc+': '+error.message)}}))});
  for(const width of [320,360,375,393,414,430,540,600,640,667,744,768,800,820,834,912,1000,1001,1024,1180,1280,1366,1440,1920,2560]){
   await page.setViewportSize({width,height:1000});await settled(page);await geometry(page,width+'px');await collectionRhythm(page,width);
   if([393,834,1440].includes(width)){const file=`sculpture-home-${engineName}-${width}.png`;await page.screenshot({path:path.join(evidence,file),fullPage:true});report.screenshots.push(file);}
  }
  for(const width of [320,393,1440]){
   await page.setViewportSize({width,height:1000});await settled(page);await page.evaluate(()=>{for(const node of document.querySelectorAll('.sculpture-title,.sculpture-description,.sculpture-lab-action'))node.style.setProperty('font-size',parseFloat(getComputedStyle(node).fontSize)*2+'px','important')});await settled(page);await geometry(page,width+'px 200% text');await page.goto(base+'/?qa=1');await settled(page);
  }
  await page.setViewportSize({width:1440,height:1000});await settled(page);
  const allAxe=await new AxeBuilder({page}).analyze();check('Homepage has no Axe violations',allAxe.violations.length===0,allAxe.violations.map(v=>({id:v.id,nodes:v.nodes.map(n=>n.target)})));
  if(!process.argv.includes('--layout-only')){
   for(const tile of inventory.filter(t=>t.href.startsWith('/'))){
    const card=page.locator(`[data-answer="${tile.id}"]`);await card.scrollIntoViewIfNeeded();const scroll=await page.evaluate(()=>scrollY);
    await card.click();
    try{await page.locator('#detail[open] #detail-title').waitFor({state:'attached',timeout:20000});}
    catch(error){
     report.readerFailure={tile:tile.id,...await page.evaluate(()=>({url:location.href,open:document.querySelector('#detail')?.open,readerPath:document.querySelector('#detail-body')?.dataset.readerPath,heading:document.querySelector('#detail-body h1')?.outerHTML,focused:document.activeElement?.outerHTML,scroll:scrollY}))};
     await page.screenshot({path:path.join(evidence,`reader-failure-${engineName}.png`)});
     throw error;
    }
    await page.waitForFunction(href=>document.querySelector('#detail-body')?.dataset.readerPath===href,tile.href,{timeout:20000});
    if(tile.id==='page-vera')await page.locator('#detail .reader-demo-frame').waitFor({state:'visible',timeout:20000});
    check(tile.id+' opens in the shared reader',await page.locator('#detail').evaluate(d=>d.open));
    const close=page.locator('#close-detail');const hit=await close.evaluate(b=>{const r=b.getBoundingClientRect();return document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)===b});check(tile.id+' keeps a reachable close',hit);
    await page.keyboard.press('Escape');await page.waitForFunction(()=>!document.querySelector('#detail').open);
    check(tile.id+' restores source focus and grid position',await card.evaluate((c,y)=>document.activeElement===c&&Math.abs(scrollY-y)<3,scroll));
    // WebKit enforces 100 History API calls per 10 seconds. The robot's
    // rapid open/close sweep must stay below this browser-level quota.
    if(isWebKit)await delay(300);
   }
   for(const route of ['/services/custom-local-websites/','/services/it-support/','/services/tech-consulting/','/services/business-systems/','/answers/help/email/','/case-studies/chromatic-painting-design/','/case-studies/hair-by-rachel-charles/','/photos/nyc/','/reviews/','/library/','/construction/','/legal/']){
    await page.goto(base+route+'?qa=1');await settled(page);const result=await new AxeBuilder({page}).analyze();check(route+' has no Axe violations',result.violations.length===0,result.violations.map(v=>({id:v.id,nodes:v.nodes.map(n=>({target:n.target,summary:n.failureSummary}))})));
   }
  }
  for(const width of [320,393,834,1440]){
   const nojs=await browser.newContext({javaScriptEnabled:false,viewport:{width,height:1000}});const simple=await nojs.newPage();await simple.goto(base+'/');await simple.evaluate(()=>document.fonts.ready);await geometry(simple,width+'px without JavaScript');await nojs.close();
  }
  if(!process.argv.includes('--layout-only'))await materialMotion(browser,inventory);
  check('No page errors',report.errors.length===0,report.errors);check('No failed local resources',report.resources.length===0,report.resources);
 }finally{await browser.close()}
 const failed=report.checks.filter(c=>!c.passed);report.result=failed.length?'failed':'passed';fs.writeFileSync(path.join(evidence,reportFile),JSON.stringify(report,null,2));
 console.log(JSON.stringify({result:report.result,checks:report.checks.length,failed},null,2));assert.equal(failed.length,0,'Sculpture contract failures');
}
main().catch(e=>{report.fatal=e.stack;fs.writeFileSync(path.join(evidence,reportFile),JSON.stringify(report,null,2));console.error(e);process.exitCode=1});
