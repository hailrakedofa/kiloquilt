'use strict';
(() => {
 const $=id=>document.getElementById(id);
 const stage=$('stage'), frame=$('frame'), before=$('before'), after=$('after');
 const compare=$('compare'), settings=$('settings'), budget=$('budget'), run=$('run'), save=$('save');
 const minWidth=$('min-width'), minHeight=$('min-height');
 const notice=$('notice'), badge=$('fit-badge'), drop=$('open'), file=$('file');
 const choices=$('choices'), choiceLegend=choices.firstElementChild;
 let epoch=0, image=null, items=[], selected=0, previewURL='', inputURL='', busy=false, loading=false, measured=null;
 const fr=n=>new Intl.NumberFormat('en-US').format(n);
 const el=(tag,className,text)=>{
   const node=document.createElement(tag);if(className)node.className=className;if(text!==undefined)node.textContent=text;return node;
 };
 function notify(message,err=false){notice.textContent=message;notice.classList.toggle('error',err);}
 function stamp(message,kind=''){badge.textContent=message;badge.className='stamp'+(kind?' '+kind:'');}
 function setBusy(value){busy=value;run.disabled=value||!image;run.firstChild.textContent=value?'Measuring… ':'Find a fit ';settings.setAttribute('aria-busy',String(value));}
 function limits(){
   return {cap:KQ.budget(budget.value),minW:KQ.pixelMinimum(minWidth.value),minH:KQ.pixelMinimum(minHeight.value),type:new FormData(settings).get('format')};
 }
 function minimumLabel(w,h){
   if(w&&h)return fr(w)+' × '+fr(h)+' px minimum';
   return fr(w||h)+' px minimum '+(w?'width':'height');
 }
 function blankMeter(){ $('meter').replaceChildren(); }
 function clearOutput(){
   if(previewURL)URL.revokeObjectURL(previewURL);previewURL='';
   after.hidden=true;after.removeAttribute('src');
   stage.classList.add('no-result');
   compare.disabled=true;
   choices.hidden=true;choices.replaceChildren(choiceLegend);
   items=[];selected=0;measured=null;save.disabled=true;
   $('output-name').textContent='No output selected';
   $('output-detail').textContent='Set your budget and find a fit.';
   blankMeter();
 }
 function updateFrame(){
   const rect=stage.getBoundingClientRect();
   if(!image||!rect.width||!rect.height)return;
   const scale=Math.min((rect.width-2)/image.width,(rect.height-2)/image.height);
   frame.style.width=Math.max(1,Math.floor(image.width*scale))+'px';
   frame.style.height=Math.max(1,Math.floor(image.height*scale))+'px';
 }
 new ResizeObserver(updateFrame).observe(stage);
 compare.addEventListener('input',()=>{frame.style.setProperty('--cut',compare.value+'%');compare.setAttribute('aria-valuetext',compare.value+' percent original');});
 compare.dispatchEvent(new Event('input'));
 let pointer=null;
 const seek=e=>{
   const b=frame.getBoundingClientRect();
   compare.value=String(Math.min(100,Math.max(0,Math.round(100*(e.clientX-b.left)/b.width))));
   compare.dispatchEvent(new Event('input'));
 };
 frame.addEventListener('pointerdown',e=>{
   if(compare.disabled||!e.isPrimary||e.button!==0)return;
   pointer=e.pointerId;frame.setPointerCapture(pointer);seek(e);
 });
 frame.addEventListener('pointermove',e=>{if(e.pointerId===pointer)seek(e);});
 for(const type of ['pointerup','pointercancel','lostpointercapture'])frame.addEventListener(type,e=>{if(e.pointerId===pointer)pointer=null;});
 $('help-button').addEventListener('click',()=>{
   const button=$('help-button'),h=$('help');
   h.hidden=!h.hidden;button.setAttribute('aria-expanded',String(!h.hidden));
 });
 function acceptBlob(blob,name,go=true){
   const session=++epoch;
   if(!blob.size||blob.size>KQ.MAX_FILE){
     clearOutput();loading=false;setBusy(false);
     stamp('Input not loaded','warn');notify('Choose a nonempty JPEG, PNG or WebP no larger than 25 MB.',true);return;
   }
   clearOutput();loading=true;setBusy(true);stamp('Reading');notify('Decoding the source image…');
   (async()=>{
     let newURL='';
     try{
       const info=KQ.inspect(await blob.arrayBuffer());
       if(session!==epoch)return;
       newURL=URL.createObjectURL(blob);
       const source=new Image();source.src=newURL;await source.decode();
       if(session!==epoch)return;
       if(!KQ.dimensions(source.naturalWidth,source.naturalHeight))throw new Error('The image goes beyond the 28 MP / 10,000 px limit.');
       if(inputURL)URL.revokeObjectURL(inputURL);
       inputURL=newURL;newURL='';
       image={source,name,width:source.naturalWidth,height:source.naturalHeight,bytes:blob.size,type:info.type};
       before.src=inputURL;before.hidden=false;stage.classList.remove('empty');$('placeholder').hidden=true;updateFrame();
       $('file-name').textContent=name;
       $('file-facts').textContent=KQ.formatBytes(image.bytes)+' · '+fr(image.width)+' × '+fr(image.height)+' px';
       loading=false;setBusy(false);
       if(go)measure();else{stamp('Ready');notify('Set a budget to compare the source with a new copy.');}
     }catch(e){
       if(session===epoch){loading=false;setBusy(false);stamp('Input not loaded','warn');notify((e.message||'Could not decode the image.')+(image?' Previous image kept.':''),true);}
     }finally{if(newURL)URL.revokeObjectURL(newURL);}
   })();
 }
 function blobFrom(canvas,type,quality){
   return new Promise((resolve,reject)=>canvas.toBlob(out=>out?.type===type?resolve(out):reject(new Error(type==='image/webp'?'This browser cannot encode WebP. Try JPEG.':'This browser could not encode JPEG.')),type,quality));
 }
 const nextPaint=()=>new Promise(resolve=>requestAnimationFrame(resolve));
 function probePlan(type){
   const source=image, canvas=document.createElement('canvas');
   let last;
   return {encode:async(dim,quality)=>{
     if(last!==dim){
       canvas.width=dim.width;canvas.height=dim.height;last=dim;
       const ctx=canvas.getContext('2d',{alpha:type!=='image/jpeg'});
       if(type==='image/jpeg'){ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);}
       ctx.imageSmoothingQuality='high';ctx.drawImage(source.source,0,0,canvas.width,canvas.height);
     }
     return await blobFrom(canvas,type,quality);
   }, free:()=>{canvas.width=1;canvas.height=1;}};
 }
 async function measure(){
   if(!image||loading)return;
   const session=++epoch;
   clearOutput();
   const current=limits(), {cap,minW,minH,type}=current;
   const bad=[[budget,!cap,'Enter 1 to 50,000 KB, with up to two decimal places.'],
     [minWidth,minW===null,'Enter a whole number from 1 to 10,000 px for minimum width, or leave it blank.'],
     [minHeight,minH===null,'Enter a whole number from 1 to 10,000 px for minimum height, or leave it blank.']];
   for(const [field,invalid] of bad){if(invalid)field.setAttribute('aria-invalid','true');else field.removeAttribute('aria-invalid');}
   const first=bad.find(([,invalid])=>invalid);
   if(first){setBusy(false);stamp(first[0]===budget?'Check budget':'Check dimensions','warn');notify(first[2],true);first[0].focus();return;}
   const floor=minW||minH?minimumLabel(minW,minH):'';
   const sizes=KQ.sizeLadder(image.width,image.height,minW,minH);
   if(!sizes.length){
     setBusy(false);stamp('Source too small','warn');
     notify('The source is '+fr(image.width)+' × '+fr(image.height)+' px and cannot meet the '+floor+'. Use a larger original or lower the minimum; Kiloquilt never enlarges images.',true);
     return;
   }
   setBusy(true);stamp('Measuring');notify('Measuring '+(type==='image/webp'?'WebP':'JPEG')+' outputs against '+KQ.formatBytes(cap)+(floor?' at or above the '+floor:'')+'…');
   let plan;
   try{
     await nextPaint();if(session!==epoch)return;
     plan=probePlan(type);
     const valid=[];
     let least=null;
     for(const dim of sizes){
       const result=await KQ.searchFit(dim,cap,plan.encode,()=>session===epoch);
       if(!result||session!==epoch)return;
       if(result.best)valid.push(result.best);
       if(!least||result.smallest.blob.size<least.blob.size)least=result.smallest;
       if(valid.length===3||result.best?.quality===98)break;
     }
     if(session!==epoch)return;
     items=KQ.options(valid,image.width,image.height);
     if(!items.length){
       stamp('No measured fit','warn');
       notify('Smallest measured output'+(floor?' meeting the '+floor:'')+': '+KQ.formatBytes(least.blob.size)+' ('+fr(least.blob.size)+' bytes). Try a larger budget or the other format'+(floor?', or lower the minimum if the upload allows it.':'.'),true);
       return;
     }
     const grid=el('div','options');
     for(const [i,item] of items.entries()){
       const label=el('label',''), radio=el('input',''), main=el('span','opt-main');
       radio.type='radio';radio.name='candidate';radio.checked=i===0;
       radio.addEventListener('change',()=>{if(radio.checked)choose(i);});
       const title=el('span','opt-title');title.append(el('span','',item.label),el('span','',KQ.formatBytes(item.blob.size)));
       main.append(title,el('span','opt-detail',fr(item.width)+' × '+fr(item.height)+' px · Quality '+item.quality));
       label.append(radio,main);grid.append(label);
     }
     measured=current;choices.append(grid);choices.hidden=false;choose(0);
     stamp(floor?'Fits both limits':'Within budget','good');
     notify(items.length===1?'One measured output fits.':'Choose a measured output to update the proof.');
   }catch(e){
     if(session===epoch){stamp('No output','warn');notify(e.message||'Could not encode the image.',true);}
   }finally{plan?.free();if(session===epoch)setBusy(false);}
 }
 function choose(i){
   const item=items[i];if(!item||!measured)return;selected=i;
   if(previewURL)URL.revokeObjectURL(previewURL);
   previewURL=URL.createObjectURL(item.blob);after.src=previewURL;after.hidden=false;
   stage.classList.remove('no-result');compare.disabled=false;save.disabled=false;
   $('output-name').textContent=KQ.outputName(image.name,item.blob.type);
   $('output-detail').textContent=fr(item.blob.size)+' bytes · '+fr(item.width)+' × '+fr(item.height)+' px';
   const {cap,minW,minH}=measured,remaining=cap-item.blob.size, diff=image.bytes-item.blob.size;
   const meter=$('meter');
   meter.replaceChildren(el('strong','',KQ.formatBytes(item.blob.size)+' / '+KQ.formatBytes(cap)),el('span','',fr(remaining)+' bytes below cap'),el('span','',diff>=0?KQ.formatBytes(diff)+' smaller than source':KQ.formatBytes(-diff)+' larger than source'));
   if(minW||minH)meter.append(el('span','','Meets '+minimumLabel(minW,minH)));
   const track=el('div','track'), fill=el('span','');track.setAttribute('aria-hidden','true');fill.style.width=(100*item.blob.size/cap)+'%';track.append(fill);meter.append(track);
 }
 function stale(){
   // A decode in progress should complete with the new settings, not be
   // cancelled and leave a result attached to the previous image.
   if(!image||loading)return;++epoch;clearOutput();setBusy(false);stamp('Needs measurement');notify('Settings changed. Find a fit before saving.');
 }
 settings.addEventListener('submit',e=>{e.preventDefault();if(!busy)measure();});
 for(const field of [budget,minWidth,minHeight])field.addEventListener('input',()=>{field.removeAttribute('aria-invalid');stale();});
 settings.addEventListener('change',e=>{if(e.target.name==='format'){ $('format-note').textContent=e.target.value==='image/webp'?'WebP keeps transparency.':'JPEG replaces transparency with white.';stale();}});
 save.addEventListener('click',()=>{
    const item=items[selected];if(!item||!measured||busy||save.disabled)return;
    const current=limits();
    if(Object.keys(measured).some(k=>measured[k]!==current[k])||item.blob.size>current.cap||!KQ.meetsMinimum(item,current.minW,current.minH)){stale();return;}
    const a=el('a','');a.href=URL.createObjectURL(item.blob);a.download=KQ.outputName(image.name,item.blob.type);document.body.append(a);a.click();a.remove();const url=a.href;setTimeout(()=>URL.revokeObjectURL(url),10000);
 });
 drop.addEventListener('click',()=>file.click());
 file.addEventListener('change',()=>{if(file.files.length)acceptBlob(file.files[0],file.files[0].name);file.value='';});
 for(const type of ['dragenter','dragover','dragleave','drop'])drop.addEventListener(type,e=>{
   e.preventDefault();drop.classList.toggle('hot',type==='dragenter'||type==='dragover');
   if(type==='drop'&&e.dataTransfer.files.length){const f=e.dataTransfer.files[0];acceptBlob(f,f.name);}
 });
 window.addEventListener('dragover',e=>{if([...e.dataTransfer.types].includes('Files'))e.preventDefault();});
 window.addEventListener('drop',e=>{if(e.dataTransfer.files.length)e.preventDefault();});
 function sample(){
   const ticket=++epoch;clearOutput();loading=true;setBusy(true);stamp('Preparing');notify('Drawing the built-in sample…');
   // A locally drawn editorial travel poster: photo-like grain plus fine
   // linework make the interaction demonstrate both smooth and sharp regions.
   setTimeout(()=>{
     if(ticket!==epoch)return;
     const c=document.createElement('canvas'), w=1440,h=860;c.width=w;c.height=h;
     const ctx=c.getContext('2d');let seed=73;
     const random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
     const sky=ctx.createLinearGradient(0,0,0,h);['#1b4e55','#81a198','#d7bf8d','#bc745e','#264e51'].forEach((x,i)=>sky.addColorStop([0,.4,.57,.7,1][i],x));
     ctx.fillStyle=sky;ctx.fillRect(0,0,w,h);
     const sun=ctx.createRadialGradient(984,262,18,984,262,185);sun.addColorStop(0,'#fae3a8');sun.addColorStop(.35,'#f2bd8b95');sun.addColorStop(1,'#f0b58300');ctx.fillStyle=sun;ctx.fillRect(780,60,425,425);
     ctx.beginPath();ctx.arc(984,262,59,0,Math.PI*2);ctx.fillStyle='#f5c898';ctx.fill();
     function ridge(baseline,stipple,peaks,color,phase){
       ctx.beginPath();ctx.moveTo(0,h);let noise=0;
       for(let x=0;x<=w;x+=6){noise=noise*.77+(random()-.5)*stipple;
         const y=baseline+Math.sin(.0028*x+phase)*peaks+Math.sin(.0126*x+phase*3)*peaks*.22+Math.cos(.042*x)*peaks*.045+noise;
         ctx.lineTo(x,y);}
       ctx.lineTo(w,h);ctx.closePath();ctx.fillStyle=color;ctx.fill();
     }
     ridge(443,35,103,'#775e58',1.62);ridge(500,28,95,'#5b6a63',4.11);ridge(550,24,74,'#48625c',-.18);ridge(620,24,35,'#264c4b',.99);
     const sea=ctx.createLinearGradient(0,604,0,h);sea.addColorStop(0,'#587b70');sea.addColorStop(.48,'#316965');sea.addColorStop(1,'#103a3d');ctx.fillStyle=sea;ctx.fillRect(0,617,w,243);
     for(let i=0;i<1600;i++){const y=620+random()*240,x=random()*w;ctx.lineWidth=.8+random();ctx.strokeStyle=i%4?'#a0b1a14d':'#112a284f';ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x+3+random()*(8+.19*(y-620)),y);ctx.stroke();}
     ctx.fillStyle='#173638';ctx.beginPath();ctx.moveTo(0,720);ctx.bezierCurveTo(85,701,141,699,231,730);ctx.bezierCurveTo(297,756,321,776,401,772);ctx.quadraticCurveTo(434,790,514,802);ctx.lineTo(630,860);ctx.lineTo(0,860);ctx.fill();
     for(let i=0;i<38;i++){const x=random()*455,y=730+random()*120;if(y<723+x*.2)continue;const depth=(y-700)/150, tip=y-(17+random()*50)*depth;ctx.strokeStyle='#102d2d';ctx.lineWidth=2+5*depth;ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x,tip);ctx.stroke();for(let j=0;j<8;j++){const cy=tip+(y-tip)*j/11, a=(3+13*j/7)*depth;ctx.beginPath();ctx.moveTo(x-a,cy+8*depth);ctx.lineTo(x,cy);ctx.lineTo(x+a,cy+8*depth);ctx.stroke();}}
     const data=ctx.getImageData(0,0,w,h);for(let i=0;i<data.data.length;i+=4){const z=(random()-.5)*22;data.data[i]+=z;data.data[i+1]+=z;data.data[i+2]+=z;}ctx.putImageData(data,0,0);
     ctx.strokeStyle='#eee2beaa';ctx.lineWidth=1.2;ctx.strokeRect(39,40,w-78,h-80);
     ctx.fillStyle='#faf0d2';ctx.font='700 16px monospace';ctx.fillText('F I E L D   N O T E S  /  0 4',71,95);ctx.font='italic 77px Georgia';ctx.fillText('Foxglove',63,180);ctx.fillText('Sound',65,257);
     ctx.font='15px monospace';ctx.fillText('NORTH SHOAL   /   EARLY LIGHT',71,293);ctx.textAlign='right';ctx.fillText('AN ILLUSTRATED TEST IMAGE',w-69,h-68);
     c.toBlob(b=>{c.width=1;if(ticket===epoch){if(b)acceptBlob(b,'Foxglove-Sound.png');else{loading=false;setBusy(false);stamp('Input not loaded','warn');notify('Could not create the example image. Open a local image instead.',true);}}},'image/png');
   },0);
 }
 $('sample').addEventListener('click',sample);
 setBusy(false);stage.classList.add('empty');compare.disabled=true;sample();
})();
