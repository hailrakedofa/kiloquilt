const t = require('node:test');
const a = require('node:assert/strict');
const k = require('../src/core.js');

t('strict decimal KB and byte boundaries',()=>{
  for(const [raw,n] of [['1',1000],['82.05',82050],['82,05',82050],[' 50 ',50000],['50000',50000000],['0.99',0],['50000.01',0],['1.001',0],['2 MB',0],['1e3',0],['',0],['-2',0]])a.equal(k.budget(raw),n);
});
t('source dimensions bound both edge and area, exact boundaries accepted',()=>{
  a(k.dimensions(10000,2800));a(!k.dimensions(10001,1));a(!k.dimensions(10000,2801));a(!k.dimensions(10.2,15));a(!k.dimensions(0,15));
});
t('size ladder deduplicates and never upscales',()=>{
  a.deepEqual(k.sizeLadder(1,1),[{width:1,height:1}]);
  for(const [w,h] of [[1600,1200],[2,700],[1,9999],[9900,1],[1200,1600],[640,321],[16,31]]){
    const ladder=k.sizeLadder(w,h);
    a.deepEqual(ladder[0],{width:w,height:h});a.equal(new Set(ladder.map(v=>v.width+':'+v.height)).size,ladder.length);
    a(ladder.every(x=>x.width<=w&&x.height<=h));a.equal(Math.max(ladder.at(-1).width,ladder.at(-1).height),Math.min(96,Math.max(w,h)));
  }
});
t('optional pixel bounds distinguish missing, valid and invalid values',()=>{
  for(const [raw,value] of [['',0],[' ',0],[' 09 ',9],['1',1],['10000',10000],['0',null],['10001',null],['1.5',null],['1e3',null],['-4',null],['+9',null],['1,000',null],['1 px',null]])a.equal(k.pixelMinimum(raw),value);
});
t('minimum boundary uses both rounded axes without enlarging the image',()=>{
  a.deepEqual(k.sizeLadder(1440,860,1300,775),[{width:1440,height:860},{width:1300,height:776}]);
  a.deepEqual(k.sizeLadder(720,960,401,800).at(-1),{width:600,height:800});
  a.deepEqual(k.sizeLadder(3,4,2,0).at(-1),{width:3,height:4});
  a.deepEqual(k.sizeLadder(301,201,301,201),[{width:301,height:201}]);
  a.deepEqual(k.sizeLadder(1440,860,0,861),[]);
  a.deepEqual(k.sizeLadder(1440,860,1441,0),[]);
  a.throws(()=>k.sizeLadder(1440,860,-1,0),/Invalid image dimensions/);
  a.throws(()=>k.sizeLadder(1440,860,0,1.1),/Invalid image dimensions/);
});
t('minimum floor agrees with independent integer rounding and exhaustive edges',()=>{
  for(let i=1;i<=1600;i++){
    const w=1+(47*i)%321,h=1+(237*i)%401,edge=Math.max(w,h);
    const minW=(103*i)%(w+3),minH=(251*i)%(h+3);
    const ladder=k.sizeLadder(w,h,minW,minH);
    if(minW>w||minH>h){a.deepEqual(ladder,[]);continue;}
    const rounded=(axis,e)=>Math.max(1,Math.floor((2*axis*e+edge)/(2*edge)));
    let minEdge=Math.min(96,edge);
    while(rounded(w,minEdge)<minW||rounded(h,minEdge)<minH)minEdge++;
    a.deepEqual(ladder.at(-1),{width:rounded(w,minEdge),height:rounded(h,minEdge)});
    a(ladder.every(d=>d.width>=minW&&d.height>=minH&&d.width<=w&&d.height<=h));
    a.equal(ladder.length,new Set(ladder.map(d=>d.width+':'+d.height)).size);
  }
});
t('scale preserves aspect ratio to within native pixel rounding for 2,000 dimensions',()=>{
  for(let i=1;i<=2000;i++){
    const w=1+(47*i)%2591,h=1+(237*i)%2999, limit=1+(5309*i)%2903;
    const d=k.fitSize(w,h,limit), ratio=Math.min(1,limit/Math.max(w,h));
    a(Math.max(d.width,d.height)<=limit);a(Math.abs(d.width-w*ratio)<1);a(Math.abs(d.height-h*ratio)<1);
  }
});
t('JPEG naming and Unicode sanitization',()=>{
  a.equal(k.outputName('family.pix.png','image/jpeg'),'family.pix-optimized.jpg');
  a.equal(k.outputName('..','image/webp'),'image-optimized.webp');
  a.equal(k.outputName('café.png','image/webp'),'café-optimized.webp');
  a.equal(k.outputName('a\u0000<b>', 'image/jpeg'),'a-b--optimized.jpg');
});
t('byte labels are decimal, zero is visible',()=>{
  a.equal(k.formatBytes(0),'0 B');a.equal(k.formatBytes(1000),'1 KB');a.equal(k.formatBytes(1250000),'1.25 MB');
});
const dim={width:120,height:100};
t('search fit uses actual encoded sizes and cannot select over-budget',async()=>{
  for(let cap=250;cap<=1900;cap+=13){
    const r=await k.searchFit(dim,cap,(_d,q)=>Promise.resolve({size:Math.round(q*1800)}));
    if(r.best){a(r.best.blob.size<=cap);a(r.best.quality>=32&&r.best.quality<=98);}
    if(r.smallest.blob.size>cap)a.equal(r.best,null);
  }
});
t('full encoder setting, failure, low fallback and cancellation',async()=>{
  a.equal((await k.searchFit(dim,5000,async()=>({size:1000}))).best.quality,98);
  const f=await k.searchFit(dim,300,async(_,q)=>({size:Math.round(q*1000)}));a.equal(f.best,null);a.equal(f.smallest.blob.size,320);
  a.equal((await k.searchFit(dim,325,async(_,q)=>({size:Math.round(q*1000)}))).best.quality,32);
  let active=true; const c=await k.searchFit(dim,300,async()=>{active=false;return {size:290};},()=>active);a.equal(c,null);
  await a.rejects(k.searchFit(dim,120,async()=>null),/empty file/);
});
t('a measured fit is safe even with a non-monotonic encoder',async()=>{
  const r=await k.searchFit(dim,1200,async(_,q)=>({size:Math.round(q*1900+(q>.6&&q<.7?-420:300))}));
  a(r.best.blob.size<=1200);
});
t('candidate choices preserve blob identity, deduplicate and rank',()=>{
  const inps=[{width:100,height:100,quality:55,blob:{}},{width:70,height:70,quality:88,blob:{}},{width:30,height:30,quality:98,blob:{}}];
  const out=k.options(inps,100,100);a.equal(out[0].label,'Balanced');a.equal(out[0].blob,inps[1].blob);
  a.equal(out[1].blob,inps[0].blob);a.equal(out[2].blob,inps[2].blob);
  a.equal(k.options([inps[0],inps[0]],100,100).length,1);a.deepEqual(k.options([],100,100),[]);
});
const ab=b=>b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength);
function png(w,h,animated=false){
  const b=Buffer.alloc(55);b.writeUInt32BE(0x89504e47);b.writeUInt32BE(0x0d0a1a0a,4);b.writeUInt32BE(13,8);b.write('IHDR',12);b.writeUInt32BE(w,16);b.writeUInt32BE(h,20);
  if(animated){b.writeUInt32BE(8,33);b.write('acTL',37);}
  return ab(b);
}
t('reads PNG signature/dimensions, rejects oversized files and APNG',()=>{
  a.deepEqual(k.inspect(png(149,99)),{type:'image/png',width:149,height:99});
  a.throws(()=>k.inspect(png(10000,3000)),/28 MP/);
  a.throws(()=>k.inspect(png(149,99,true)),/Animated PNG/);
});
t('recognizes JPEG SOF through metadata and bounds truncated segments',()=>{
  const b=Buffer.from([255,216,255,224,0,4,48,49,255,194,0,8,8,0,60,0,80,1]);
  a.deepEqual(k.inspect(ab(b)),{type:'image/jpeg',width:80,height:60});b[11]=100;a.throws(()=>k.inspect(ab(b)),/not a readable/);
});
t('WebP VP8X validates still container and catches animation before decode',()=>{
  const b=Buffer.alloc(30);b.write('RIFF',0);b.writeUInt32LE(22,4);b.write('WEBPVP8X',8);b.writeUInt32LE(10,16);b[24]=97;b[27]=79;
  a.deepEqual(k.inspect(ab(b)),{type:'image/webp',width:98,height:80});b[20]=2;a.throws(()=>k.inspect(ab(b)),/Animated WebP/);
});
t('rejects fake formats, truncated headers, SVG and disguised text',()=>{
  for(const b of ['', 'GIF89a','<svg></svg>','RIFFabc', 'random image.jpg'])a.throws(()=>k.inspect(ab(Buffer.from(b))),/not a readable/);
});
