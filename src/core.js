'use strict';
const KQ = (() => {
  const MAX_FILE = 25 * 1000 * 1000;
  const MAX_PIXELS = 28 * 1000 * 1000;
  const MAX_EDGE = 10000;
  const TYPES = ['image/jpeg','image/webp'];
  const MIN_QUALITY = 35, MAX_QUALITY = 98;
  function budget(raw) {
    const text = String(raw).trim();
    if (!/^\d+(?:[.,]\d{1,2})?$/.test(text)) return 0;
    const bytes = Math.round(1000 * Number(text.replace(',','.')));
    return bytes >= 1000 && bytes <= 50000000 ? bytes : 0;
  }
  function dimensions(width,height) {
    return [width,height].every(n => Number.isInteger(n) && n > 0 && n <= MAX_EDGE) && width*height <= MAX_PIXELS;
  }
  function pixelMinimum(raw) {
    const text=String(raw).trim();
    if(!text)return 0;
    const pixels=Number(text);
    return /^\d{1,5}$/.test(text)&&pixels>=1&&pixels<=MAX_EDGE?pixels:null;
  }
  function inspect(buffer){
    const d=new DataView(buffer), n=d.byteLength;
    const text=(offset,len)=>String.fromCharCode(...new Uint8Array(buffer,offset,len));
    const size=(type,w,h)=>{
      if(!dimensions(w,h))throw new Error('The image goes beyond the 28 MP / 10,000 px limit.');
      return {type,width:w,height:h};
    };
    if(n>=33 && d.getUint32(0)===0x89504e47 && d.getUint32(4)===0x0d0a1a0a && text(12,4)==='IHDR'){
      const meta=size('image/png',d.getUint32(16),d.getUint32(20));
      for(let p=8;p+12<=n;){
        const count=d.getUint32(p), tag=text(p+4,4);
        if(count>n-p-12)break;
        if(tag==='acTL')throw new Error('Animated PNG is not supported. Use a still image.');
        if(tag==='IEND')break;
        p+=12+count;
      }
      return meta;
    }
    if(n>=16 && text(0,4)==='RIFF' && text(8,4)==='WEBP'){
      for(let p=12;p+8<=n;){
        const tag=text(p,4), count=d.getUint32(p+4,true), i=p+8;
        if(count>n-i)break;
        if(tag==='VP8X'&&count>=10){
          if(d.getUint8(i)&2)throw new Error('Animated WebP is not supported. Use a still image.');
          const read24=q=>d.getUint8(q)+256*d.getUint8(q+1)+65536*d.getUint8(q+2);
          return size('image/webp',1+read24(i+4),1+read24(i+7));
        }
        if(tag==='VP8 '&&count>=10&&text(i+3,3)==='\x9d\x01\x2a')return size('image/webp',d.getUint16(i+6,true)&0x3fff,d.getUint16(i+8,true)&0x3fff);
        if(tag==='VP8L'&&count>=5&&d.getUint8(i)===0x2f){const code=d.getUint32(i+1,true);return size('image/webp',1+(code&0x3fff),1+(code>>>14&0x3fff));}
        p=i+count+(count&1);
      }
    }
    if(n>=4&&d.getUint16(0)===0xffd8){
      for(let p=2;p+3<n;){
        if(d.getUint8(p++)!==0xff)break;
        while(p<n&&d.getUint8(p)===0xff)p++;
        if(p+2>=n)break;
        const tag=d.getUint8(p++);
        if(tag===0xda||tag===0xd9)break;
        if(tag===0x01||(tag>=0xd0&&tag<=0xd7))continue;
        const length=d.getUint16(p);
        if(length<2||length>n-p)break;
        if(length>=7&&tag>=0xc0&&tag<=0xcf&&![0xc4,0xc8,0xcc].includes(tag))return size('image/jpeg',d.getUint16(p+5),d.getUint16(p+3));
        p+=length;
      }
    }
    throw new Error('This is not a readable still JPEG, PNG or WebP.');
  }
  function fitSize(width,height,limit) {
    if (!dimensions(width,height) || !Number.isInteger(limit) || limit < 1) throw new RangeError('Invalid image dimensions');
    const edge=Math.max(width,height), target=Math.min(edge,limit);
    return {width:Math.max(1,Math.round(width*target/edge)),height:Math.max(1,Math.round(height*target/edge))};
  }
  function meetsMinimum(dim,minWidth,minHeight) {
    return dim.width>=minWidth&&dim.height>=minHeight;
  }
  function sizeLadder(width,height,minWidth=0,minHeight=0) {
    if(!dimensions(width,height)||![minWidth,minHeight].every(n=>Number.isInteger(n)&&n>=0&&n<=MAX_EDGE))throw new RangeError('Invalid image dimensions');
    if(!meetsMinimum({width,height},minWidth,minHeight))return [];
    const edge = Math.max(width,height);
    // Canvas dimensions round to whole pixels. Find the first permissible
    // edge using the same rounding as the encoder, not a ratio estimate.
    let floor = Math.min(96,edge), ceiling=edge;
    while(floor<ceiling){
      const mid=Math.floor((floor+ceiling)/2);
      if(meetsMinimum(fitSize(width,height,mid),minWidth,minHeight))ceiling=mid;
      else floor=mid+1;
    }
    const seen=new Set();
    return [1,.85,.72,.60,.48,.36,.26,.18,.12,0].map(x=>fitSize(width,height,Math.max(floor,Math.round(edge*x)))).filter(d=>{
      const k=d.width+'x'+d.height;if(seen.has(k))return false;seen.add(k);return true;
    });
  }
  async function searchFit(dim, cap, encode, getCurrent=()=>true) {
    let lo=MIN_QUALITY, hi=MAX_QUALITY;
    let quality=0, best=null, smallest=null;
    // Browsers choose the actual codec. Measure real output, then refine the best
    // observed bracket. Non-monotonic encoders are not assumed to have a global optimum.
    const results=new Map();
    const probe=async(q)=>{
      if(!getCurrent())return null;
      if(results.has(q))return results.get(q);
      const blob=await encode(dim,q/100);
      if(!getCurrent())return null;
      if (!blob || !Number.isSafeInteger(blob.size) || blob.size < 1) throw new Error('The encoder returned an empty file.');
      results.set(q,blob);
      const result={...dim,quality:q,blob};
      if(!smallest||smallest.blob.size>blob.size)smallest=result;
      if(blob.size<=cap&&quality<q){best=result;quality=q;}
      return blob;
    };
    const low=await probe(lo);if(!low)return null;
    if(low.size>cap){
      await probe(QUALITY_FALLBACK);return getCurrent()?{best,smallest}:null;
    }
    const high=await probe(hi);if(!high)return null;
    if(high.size>cap){
      while(hi-lo>3){
        const middle=Math.floor((lo+hi)/2);
        const tested=await probe(middle);if(!tested)return null;
        if(tested.size<=cap)lo=middle;else hi=middle;
      }
      // Sample nearby qualities to avoid discarding an actually measured fit.
      for(let q=lo+1;q<hi;q++){await probe(q);}
    }
    return getCurrent()?{best,smallest}:null;
  }
  const QUALITY_FALLBACK=32;
  function options(candidates,w,h) {
    if(!candidates.length)return [];
    const score=c => .48*Math.sqrt(c.width*c.height/(w*h))+.52*c.quality/100;
    const unique=new Set();
    const original=[...candidates].sort((a,b)=>b.width*b.height-a.width*a.height||b.quality-a.quality)[0];
    const balanced=[...candidates].sort((a,b)=>score(b)-score(a))[0];
    const high=[...candidates].sort((a,b)=>b.quality-a.quality||b.width*b.height-a.width*a.height)[0];
    return [[balanced,'Balanced'],[original,'Largest frame'],[high,'Highest encoder quality'],...candidates.map(c=>[c,'Smaller frame'])].filter(([c])=>{
      const key=c.width+'x'+c.height+':'+c.quality;
      if(unique.has(key))return false;unique.add(key);return true;
    }).slice(0,3).map(([c,label])=>({...c,label}));
  }
  function formatBytes(n) {
    if(n<1000)return n+' B';
    if(n<1000000)return new Intl.NumberFormat('en-US',{maximumFractionDigits:1}).format(n/1000)+' KB';
    return new Intl.NumberFormat('en-US',{maximumFractionDigits:2}).format(n/1000000)+' MB';
  }
  function outputName(name,type){
    let base=(String(name).replace(/\.[^.]+$/,'').replace(/[^\p{L}\p{N} _.-]+/gu,'-').replace(/^[. ]+|[. ]+$/g,'').trim().slice(0,110)||'image');
    return base+'-optimized.'+(type==='image/webp'?'webp':'jpg');
  }
  return {MAX_FILE,MAX_PIXELS,MAX_EDGE,TYPES,budget,dimensions,pixelMinimum,inspect,fitSize,meetsMinimum,sizeLadder,searchFit,options,formatBytes,outputName};
})();
if(typeof module!=='undefined')module.exports=KQ;
