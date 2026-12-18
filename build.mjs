import {readFile,writeFile} from 'node:fs/promises';
const html=await readFile(new URL('src/page.html',import.meta.url),'utf8');
const [style,core,ui]=await Promise.all(['style.css','core.js','ui.js'].map(p=>readFile(new URL('src/'+p,import.meta.url),'utf8')));
const artifact=html.replace('/* STYLE */',()=>style).replace('/* CORE */',()=>core).replace('/* UI */',()=>ui);
await writeFile(new URL('Kiloquilt.html',import.meta.url),artifact);
