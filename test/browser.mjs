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
const rendered=async p=>{
  await p.waitForFunction(()=>document.getElementById('fit-badge').textContent==='Within budget',{},{timeout:15000});
  await p.waitForFunction(()=>document.querySelector('#after').complete&&document.querySelector('#after').naturalWidth>0);
};
const run=async p=>{await by(p,'run').click();await rendered(p);};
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

 const mobile=await open({viewport:{width:360,height:780},isMobile:true,hasTouch:true});
 await mobile.p.getByText('WebP',{exact:true}).tap();ok(await by(mobile.p,'save').isDisabled());await by(mobile.p,'run').tap();await rendered(mobile.p);
 const m=await download(mobile.p);equal(m.meta.type,'image/webp');ok(m.buffer.length<=100000);
 await axeScan(mobile.p,'touch result');
 await mobile.ctx.close();
 equal(net,[],'zero external HTTP requests');equal(errors,[],'zero uncaught JavaScript errors');
 console.log(JSON.stringify({...strokes,network:net.length,errors:errors.length,seconds:Math.round((timer()-began)/100)/10,demoBytes:defaultDownload.buffer.length,demoWidth:defaultDownload.meta.width,demoHeight:defaultDownload.meta.height},null,2));
} finally {await browser.close();}
