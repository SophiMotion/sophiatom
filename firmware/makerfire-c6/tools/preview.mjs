// Local visual preview only. Simulates the API; never accesses hardware.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../web');
let config={leftNeutral:1500,rightNeutral:1500,maxDelta:350,deadband:40,leftReverse:false,rightReverse:true};
let wheels={left:0,right:0},token=0,seq=0,last=0;
const expire=()=>{if(token&&Date.now()-last>=450){token=0;wheels={left:0,right:0};}};
setInterval(expire,10).unref();
http.createServer(async(req,res)=>{
 const url=new URL(req.url,'http://localhost');
 if(url.pathname.startsWith('/api/')){
  let body='';for await(const chunk of req)body+=chunk;
  const p=Object.fromEntries(new URLSearchParams(body));let data,code=200;expire();
  if(url.pathname==='/api/status')data={ready:true,...wheels,config};
  else if(url.pathname==='/api/session'){
   if(token&&Number(p.token)!==token){code=409;data={error:'busy'};}
   else{if(!token){token=Math.floor(Math.random()*4294967294)+1;seq=0;last=Date.now();}data={token};}
  }else if(url.pathname==='/api/control'){
   if(!token||Number(p.token)!==token||Number(p.seq)<=seq){code=409;data={error:'stale'};}
   else{seq=Number(p.seq);last=Date.now();const l=Number(p.throttle)+Number(p.steer),r=Number(p.throttle)-Number(p.steer),n=Math.max(100,Math.abs(l),Math.abs(r));wheels={left:Math.trunc(l*Number(p.speed)/n),right:Math.trunc(r*Number(p.speed)/n)};data=wheels;}
  }else if(url.pathname==='/api/estop'){token=0;wheels={left:0,right:0};data={stopped:true};}
  else if(url.pathname==='/api/config'){for(const k of Object.keys(config))config[k]=k.endsWith('Reverse')?p[k]==='1':Number(p[k]);token=0;wheels={left:0,right:0};data=config;}
  else{code=404;data={error:'not found'};}
  res.writeHead(code,{'content-type':'application/json','cache-control':'no-store'});res.end(JSON.stringify(data));return;
 }
 const file=url.pathname==='/'?'index.html':url.pathname.slice(1);
 if(!['index.html','style.css','model.js','drive.js','app.js'].includes(file)){res.writeHead(404);res.end();return;}
 res.writeHead(200,{'content-type':file.endsWith('.css')?'text/css':file.endsWith('.js')?'text/javascript':'text/html; charset=utf-8'});res.end(fs.readFileSync(path.join(root,file)));
}).listen(8765,'127.0.0.1',()=>console.log('Preview: http://127.0.0.1:8765 (simulated hardware)'));
