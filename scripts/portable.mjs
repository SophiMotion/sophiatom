// Generate the file:// edition from the same compiled modules as the web edition.
// Only this edition installs local resource handlers. HTTP builds use native fetch.
import {rollup} from 'rollup';
import {readFile, readdir, writeFile} from 'node:fs/promises';
import {gzipSync} from 'node:zlib';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const dist=fileURLToPath(new URL('../dist/',import.meta.url));
const read=name=>readFile(path.join(dist,name));
const page=(await read('index.html')).toString();
const entry=page.match(/<script type="module"[^>]* src="([^"]+)"/)[1];
const sheet=page.match(/rel="stylesheet"[^>]* href="([^"]+)"/)[1];
const build=await rollup({input:path.join(dist,entry),plugins:[{
  name:'file-relative-chunks',
  resolveImportMeta(name){if(name==='url')return 'new URL("./assets/portable.js",document.baseURI).href';}
}]});
const {output}=await build.generate({format:'es',inlineDynamicImports:true,compact:true});
await build.close();
if(output.length!==1)throw Error('Expected a single JS entry');
const scripts=[];
let stock, worker;
const embedWorkshop=process.argv.includes('--include-workshop');
for (const raw of await readdir(dist,{recursive:true})) {
  const file=raw.replaceAll('\\','/');
  if(!/^(assets\/(?:.*\.(?:gz|wasm)|browserCad\.worker-.*\.js)|model\/SophiAtom[^/]*|firmware\/.+\.(?:json|bin|zip)|brand\/.*\.svg|motion-steps\/.*webp|workshop\/.*png|licenses\/.*\/.+|downloads\/servo-workshop\.zip)$/.test(file)) continue;
  if(file==='model/SophiAtom.step'||file==='model/SophiAtom.glb'||(!embedWorkshop&&file.startsWith('downloads/'))) continue;
  if(/^assets\/SophiAtom\.step-/.test(file))stock=file;
  if(file.startsWith('assets/browserCad.worker-'))worker=file;
  const bytes=await read(file);
  const compress=/\.(?:wasm|bin|step|glb|txt)$/.test(file);
  const data=compress?gzipSync(bytes,{level:6}):bytes;
  scripts.push('<script type="application/octet-stream" id="res:'+file+'" data-gzip="'+Number(compress)+'">'+data.toString('base64')+'</script>');
}
if(!stock||!worker||!scripts.some(s=>s.includes('SophiAtom-fast.glb.gz')))throw Error('Missing desktop CAD resource');
function bootstrap(stock,worker,embedWorkshop) {
  const resource=key=>document.getElementById('res:'+key);
  const decode=tag=>typeof Uint8Array.fromBase64==='function'?Uint8Array.fromBase64(tag.textContent):Uint8Array.from(atob(tag.textContent),c=>c.charCodeAt(0));
  const urlOf=input=>new URL(input instanceof Request?input.url:input,document.baseURI);
  const root=urlOf('./').href;
  const keyOf=url=>url.href.startsWith(root)?decodeURIComponent(url.href.slice(root.length).split(/[?#]/)[0]):null;
  const fetchRemote=window.fetch.bind(window);
  window.sophiWorkshop=embedWorkshop;
  window.fetch=async(input,init)=>{
    const url=urlOf(input), key=keyOf(url);
    const plainStep=key==='model/SophiAtom.step';
    const tag=resource(plainStep?stock:key);
    if(!tag)return fetchRemote(input,init);
    (init?.signal||input.signal)?.throwIfAborted();
    const bytes=decode(tag);
    const payload=plainStep||tag.dataset.gzip==='1'?new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')):bytes;
    return new Response(payload,{headers:{'Content-Type':key.endsWith('.json')?'application/json':'application/octet-stream'}});
  };
  window.sophiPicture=name=>{
    const mime=name.endsWith('svg')?'image/svg+xml':name.endsWith('png')?'image/png':'image/webp';
    return 'data:'+mime+';base64,'+resource(name).textContent;
  };
  const WorkerBase=window.Worker;
  window.Worker=class extends WorkerBase {
    constructor(file,options) {
      if(keyOf(urlOf(file))!==worker){super(file,options);return;}
      const src=URL.createObjectURL(new Blob([decode(resource(worker))],{type:'text/javascript'}));
      // Vite emits a self-contained IIFE. Classic workers also work on file origins.
      super(src,{...options,type:"classic"});
      this.addEventListener('message',()=>URL.revokeObjectURL(src),{once:true});
      this.addEventListener('error',()=>URL.revokeObjectURL(src),{once:true});
    }
  };
}
const css=(await read(sheet)).toString();
const script=output[0].code.replace(/<\/script/gi,'<\\/script');
const html='<!doctype html><html lang="zh-CN" translate="no"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="theme-color" content="#f5f7fa"><title>Sophi atom</title><style>'+css+'</style></head><body><div id="root"><div class="loading">正在打开 Sophi atom…</div></div>'+
  scripts.join('\n')+'<script>('+bootstrap.toString()+')('+JSON.stringify(stock)+','+JSON.stringify(worker)+','+embedWorkshop+')</script><script type="module">'+script+'</script></body></html>';
const target=process.argv.find(item=>item.startsWith('--output='))?.slice(9)??path.join(dist,'SophiAtom.html');
await writeFile(target,html);
console.log('Desktop page',target,(Buffer.byteLength(html)/1048576).toFixed(1),'MiB');


