import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
const require=createRequire(process.env.KILOQUILT_QA_DEPS ? resolve(process.env.KILOQUILT_QA_DEPS,'package.json') : import.meta.url);
const {chromium}=require('playwright'), axe=require.resolve('axe-core/axe.min.js');
const k=createRequire(import.meta.url)('../src/core.js');
const art=process.env.KILOQUILT_HTML ? pathToFileURL(resolve(process.env.KILOQUILT_HTML)).href : new URL('../Kiloquilt.html',import.meta.url).href;
const timer=()=>performance.now();
const began=timer();
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_BIN||undefined,args:['--no-sandbox']});
const strokes={checks:0,widths:0,scans:0,downloads:0}, net=[], errors=[];
const ok=(truth,m)=>{strokes.checks++;assert.ok(truth,m);};
const equal=(a,b,m)=>{strokes.checks++;assert.deepEqual(a,b,m);};
const open=async(opts={})=>{
  const ctx=await browser.newContext({offline:true,acceptDownloads:true,viewport:{width:1290,height:1140},...opts});
  ctx.on('request',r=>{if(/^https?:/i.test(r.url()))net.push(r.url());});
  const p=await ctx.newPage();p.on('pageerror',e=>errors.push(e.message));
  await p.goto(art);await rendered(p);return {ctx,p};
};
const by=(p,id)=>p.locator('#'+id);
const status=async (p,state)=>{
  await p.waitForFunction(value=>document.getElementById('fit-badge').textContent===value,state,{timeout:15000});
};
const rendered=async (p,state='Within budget')=>{
  await status(p,state);
  await p.waitForFunction(()=>document.querySelector('#after').complete&&document.querySelector('#after').naturalWidth>0);
};
const run=async (p,state)=>{await by(p,'run').click();await rendered(p,state);};
const axeScan=async (p,label)=>{
  await p.addScriptTag({path:axe});
  const issues=await p.evaluate(async()=> (await axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21aa']}})).violations.map(x=>[x.id,x.nodes.map(v=>v.target)]));
  equal(issues,[],label);strokes.scans++;
};
const download=async p=>{
  const pending=p.waitForEvent('download');
  await by(p,'save').click();
  const d=await pending;const buffer=await readFile(await d.path());
  strokes.downloads++;return {name:d.suggestedFilename(),buffer,meta:k.inspect(buffer.buffer.slice(buffer.byteOffset,buffer.byteOffset+buffer.byteLength))};
};
const fixture=async p=>{
 return Buffer.from(await p.evaluate(async()=>{
  const c=document.createElement('canvas');c.width=321;c.height=219;const x=c.getContext('2d');
  x.fillStyle='#1b524b';x.fillRect(100,75,120,80);x.fillStyle='#f89658';x.fillRect(135,91,100,49);
  return [...new Uint8Array(await (await new Promise(r=>c.toBlob(r,'image/png'))).arrayBuffer())];
 }));
};
const rotatedFixture=async p=>{
 const raw=Buffer.from(await p.evaluate(async()=>{
  const c=document.createElement('canvas');c.width=640;c.height=360;c.getContext('2d').fillRect(0,0,60,50);
  return [...new Uint8Array(await (await new Promise(r=>c.toBlob(r,'image/jpeg'))).arrayBuffer())];
 }));
 // JPEG APP1 / EXIF orientation 6 (90° CW), little-endian TIFF.
 const exif=Buffer.from('ffe1002245786966000049492a0008000000010012010300010000000600000000000000','hex');
 return Buffer.concat([raw.subarray(0,2),exif,raw.subarray(2)]);
};
const pixel=async(p,bytes,type)=>p.evaluate(async ({bytes,type})=>{
  const img=new Image(),url=URL.createObjectURL(new Blob([new Uint8Array(bytes)],{type}));
  try{img.src=url;await img.decode();const c=document.createElement('canvas');c.width=img.width;c.height=img.height;const x=c.getContext('2d');x.drawImage(img,0,0);
    return [...x.getImageData(5,5,1,1).data];
  }finally{URL.revokeObjectURL(url);}
},{bytes:[...bytes],type});
try{
 const {p,ctx}=await open();
 equal(await p.title(),'Kiloquilt: Offline Image Size Budget');
 ok((await by(p,'file-name').textContent()).includes('Foxglove'));
 ok(/1,440 × 860/.test(await by(p,'file-facts').textContent()));
 equal(await by(p,'compare').getAttribute('aria-valuetext'),'52 percent original');
 const defaultDownload=await download(p);
 equal(defaultDownload.meta.type,'image/jpeg');
 equal(defaultDownload.name,'Foxglove-Sound-optimized.jpg');
 ok(defaultDownload.buffer.length>10000&&defaultDownload.buffer.length<=100000);
 ok((await by(p,'output-detail').textContent()).includes(new Intl.NumberFormat('en-US').format(defaultDownload.buffer.length)+' bytes'));
 const candidateCount=await p.locator('.options input').count();
 ok(candidateCount>=2,'default demo compares different measured choices');
 await p.locator('.opt-main').nth(1).click();
 const alt=await download(p);ok(alt.buffer.length<=100000);ok(!alt.buffer.equals(defaultDownload.buffer));
 await p.locator('.opt-main').first().click();
 await by(p,'compare').focus();await p.keyboard.press('ArrowRight');equal(await by(p,'compare').inputValue(),'53');
 await p.keyboard.press('Home');equal(await by(p,'compare').inputValue(),'0');
 await p.keyboard.press('End');equal(await by(p,'compare').inputValue(),'100');
 const proof=await by(p,'frame').boundingBox();
 await p.mouse.move(proof.x+proof.width*.2,proof.y+proof.height*.5);await p.mouse.down();await p.mouse.move(proof.x+proof.width*.81,proof.y+proof.height*.5,{steps:5});await p.mouse.up();equal(await by(p,'compare').inputValue(),'81');
 await by(p,'compare').fill('52');await by(p,'proof-title').click();
 await axeScan(p,'desktop result');
 if(process.env.KILOQUILT_IMAGE){
  await p.screenshot({path:resolve(process.env.KILOQUILT_IMAGE),fullPage:true,type:'jpeg',quality:86,animations:'disabled'});
 }
 // The proof on small and large screens stays inside the viewport and does not distort.
 const widths=[320,332,360,375,390,400,430,480,510,540,600,640,689,690,691,720,768,820,960,1100,1280,1440,1600,1720];
 for(const width of widths){
   await p.setViewportSize({width,height:1080});
   await p.waitForFunction(()=>{const b=document.querySelector('#frame').getBoundingClientRect();return Math.abs(b.width/b.height-1440/860)<0.033;});
   const d=await p.evaluate(()=>{const x=document.querySelector('#save').getBoundingClientRect();return {body:document.documentElement.scrollWidth,save:x.right,client:innerWidth};});
   ok(d.body<=width+1,'no overflow at '+width);ok(d.save<=width,'save inside viewport '+width);strokes.widths++;
   if([320,390,600,690,691,820].includes(width))await axeScan(p,'width '+width);
 }
 await p.setViewportSize({width:1100,height:1050});
 await by(p,'budget').fill('invalid');ok(await by(p,'save').isDisabled());await by(p,'run').click();
 equal(await by(p,'budget').getAttribute('aria-invalid'),'true');
 ok((await by(p,'notice').textContent()).includes('Enter 1'));
 await axeScan(p,'invalid budget');
 await by(p,'budget').fill('1');await by(p,'run').click();
 await p.waitForFunction(()=>['No measured fit','Within budget'].includes(document.querySelector('#fit-badge').textContent));
 if((await by(p,'fit-badge').textContent())==='Within budget'){const t=await download(p);ok(t.buffer.length<=1000);}else ok(await by(p,'save').isDisabled());
 await by(p,'budget').fill('15.5');
 const bytes=await fixture(p);
 await by(p,'file').setInputFiles({name:'test.png',mimeType:'image/png',buffer:bytes});
 await rendered(p);equal(await by(p,'file-name').textContent(),'test.png');
 await by(p,'budget').fill('15.5');await run(p);
 const jpeg=await download(p);equal(jpeg.meta,{type:'image/jpeg',width:321,height:219});
 ok(jpeg.buffer.length<=15500);
 const white=await pixel(p,jpeg.buffer,jpeg.meta.type);ok(white.every(v=>v>=250));
 await p.getByText('WebP',{exact:true}).click();ok(await by(p,'save').isDisabled());
 await run(p);const web=await download(p);
 equal(web.meta,{type:'image/webp',width:321,height:219});equal(web.name,'test-optimized.webp');
 equal((await pixel(p,web.buffer,web.meta.type))[3],0);
 await axeScan(p,'WebP transparency state');
 // Browser-provided drag event route and resulting download; put a local test image into DataTransfer.
 await p.evaluate(arr=>{
   const dt=new DataTransfer();dt.items.add(new File([new Uint8Array(arr)],'dropped.png',{type:'image/png'}));
   document.getElementById('open').dispatchEvent(new DragEvent('drop',{dataTransfer:dt,bubbles:true,cancelable:true}));
 },[...bytes]);await rendered(p);equal(await by(p,'file-name').textContent(),'dropped.png');
 equal((await download(p)).name,'dropped-optimized.webp');
 await by(p,'file').setInputFiles({name:'pretend.png',mimeType:'image/png',buffer:Buffer.from('nonimage')});
 await p.waitForFunction(()=>document.querySelector('#fit-badge').textContent==='Input not loaded');
 equal(await by(p,'file-name').textContent(),'dropped.png');ok(await by(p,'save').isDisabled());
 await by(p,'help-button').click();ok(await by(p,'help').isVisible());equal(await by(p,'help-button').getAttribute('aria-expanded'),'true');
 await axeScan(p,'input rejected and documentation expanded');
 await by(p,'sample').click();await rendered(p);equal(await by(p,'file-name').textContent(),'Foxglove-Sound.png');
 await ctx.close();

 const constrained=await open();
 const c=constrained.p;
 const old=await download(c);
 ok(old.meta.width<1300&&old.meta.height<775,'old byte-only default misses both portal dimensions');
 await by(c,'min-width').fill('1300');await by(c,'min-height').fill('775');
 ok(await by(c,'save').isDisabled(),'editing minimums invalidates current download');
 ok(!(await by(c,'after').isVisible()),'successful proof is cleared on change');
 await run(c,'Fits both limits');
 const fit=await download(c);
 ok(fit.buffer.length<=100000&&fit.meta.width>=1300&&fit.meta.height>=775,'real JPEG obeys both constraints');
 equal([fit.meta.width,fit.meta.height],[1300,776],'exact rounded boundary is offered');
 ok((await by(c,'meter').innerText()).includes('Meets 1,300 × 775 px minimum'));
 const alternatives=await c.locator('.opt-main').count();ok(alternatives>=2,'original remains an available choice');
 for(let i=0;i<alternatives;i++){
   await c.locator('.opt-main').nth(i).click();const output=await download(c);
   ok(output.buffer.length<=100000&&output.meta.width>=1300&&output.meta.height>=775,'alternative follows both constraints');
 }
 await axeScan(c,'dimension-constrained result');
 if(process.env.KILOQUILT_PIXEL_IMAGE){
   await c.locator('.opt-main').first().click();
   await c.screenshot({path:resolve(process.env.KILOQUILT_PIXEL_IMAGE),fullPage:true,type:'jpeg',quality:86,animations:'disabled'});
 }
 // Verify a direct value change without an input event cannot trigger a stale download.
 await by(c,'min-height').evaluate(node=>{node.value='850';});await by(c,'save').click();
 await status(c,'Needs measurement');ok(await by(c,'save').isDisabled());
 await by(c,'min-height').fill('775');await by(c,'budget').fill('1');await by(c,'run').click();
 await status(c,'No measured fit');ok((await by(c,'notice').innerText()).includes('meeting the 1,300 × 775 px minimum'));
 ok(await by(c,'save').isDisabled(),'no output if actual bytes exceed cap');
 await axeScan(c,'byte and pixel limits do not intersect');
 await by(c,'budget').fill('100');await by(c,'min-width').fill('1441');await by(c,'run').click();
 await status(c,'Source too small');ok((await by(c,'notice').innerText()).includes('1,440 × 860 px'));
 ok(await by(c,'save').isDisabled());
 await by(c,'min-width').fill('1.5');await by(c,'run').click();await status(c,'Check dimensions');
 equal(await by(c,'min-width').getAttribute('aria-invalid'),'true');
 equal(await c.evaluate(()=>document.activeElement.id),'min-width');
 await by(c,'min-width').fill('');await run(c,'Fits both limits');
 ok((await by(c,'meter').innerText()).includes('Meets 775 px minimum height'));
 await by(c,'min-height').fill('');await by(c,'min-width').fill('1300');await run(c,'Fits both limits');
 ok((await by(c,'meter').innerText()).includes('Meets 1,300 px minimum width'));
 // Cancel in-flight encoding via a field change; its result must never return.
 await c.evaluate(()=>{
   const encode=HTMLCanvasElement.prototype.toBlob;
   HTMLCanvasElement.prototype.toBlob=function(...args){
     HTMLCanvasElement.prototype.toBlob=encode;
     window.kqFinishEncode=()=>encode.apply(this,args);
   };
 });
 await by(c,'run').click();await c.waitForFunction(()=>Boolean(window.kqFinishEncode));
 await by(c,'min-height').fill('775');await status(c,'Needs measurement');
 await c.evaluate(()=>window.kqFinishEncode());
 ok(await by(c,'save').isDisabled(),'cancelled encoder cannot restore the old download');
 await run(c,'Fits both limits');

 const rotated=await rotatedFixture(c);
 equal(k.inspect(rotated.buffer.slice(rotated.byteOffset,rotated.byteOffset+rotated.byteLength)).width,640);
 await by(c,'min-width').fill('350');await by(c,'min-height').fill('630');
 // Hold only the next decode, edit the constraint while it is held, then resume.
 await c.evaluate(()=>{
   const decode=HTMLImageElement.prototype.decode;let release;
   window.kiloquiltUnblock=()=>release();
   HTMLImageElement.prototype.decode=async function(){
     await new Promise(r=>release=r);
     HTMLImageElement.prototype.decode=decode;return decode.apply(this);
   };
 });
 await by(c,'file').setInputFiles({name:'turned.jpg',mimeType:'image/jpeg',buffer:rotated});
 await status(c,'Reading');await by(c,'min-height').fill('640');ok(await by(c,'save').isDisabled());
 await c.evaluate(()=>window.kiloquiltUnblock());
 await rendered(c,'Fits both limits');
 ok((await by(c,'file-facts').innerText()).includes('360 × 640'),'correct post-EXIF orientation drives budget and floor');
 const turned=await download(c);
 equal([turned.meta.width,turned.meta.height],[360,640]);
 await by(c,'min-height').fill('641');await by(c,'run').click();await status(c,'Source too small');
 ok((await by(c,'notice').innerText()).includes('360 × 640 px'));
 await by(c,'min-height').fill('');await by(c,'min-width').fill('');await run(c);
 await constrained.ctx.close();

 const mobile=await open({viewport:{width:360,height:780},isMobile:true,hasTouch:true});
 await mobile.p.getByText('WebP',{exact:true}).tap();ok(await by(mobile.p,'save').isDisabled());await by(mobile.p,'run').tap();await rendered(mobile.p);
 const m=await download(mobile.p);equal(m.meta.type,'image/webp');ok(m.buffer.length<=100000);
 await by(mobile.p,'min-width').fill('1300');await by(mobile.p,'min-height').fill('775');await by(mobile.p,'run').tap();await rendered(mobile.p,'Fits both limits');
 const mw=await download(mobile.p);
 ok(mw.meta.type==='image/webp'&&mw.meta.width>=1300&&mw.meta.height>=775&&mw.buffer.length<=100000,'touch-sized WebP follows both limits');
 ok(await mobile.p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'no horizontal overflow with active minimums on touch viewport');
 await axeScan(mobile.p,'touch result');
 await mobile.ctx.close();
 equal(net,[],'zero external HTTP requests');equal(errors,[],'zero uncaught JavaScript errors');
 console.log(JSON.stringify({...strokes,network:net.length,errors:errors.length,seconds:Math.round((timer()-began)/100)/10,demoBytes:defaultDownload.buffer.length,demoWidth:defaultDownload.meta.width,demoHeight:defaultDownload.meta.height,pixelFloorBytes:fit.buffer.length,pixelFloorWidth:fit.meta.width,pixelFloorHeight:fit.meta.height},null,2));
} finally {await browser.close();}
