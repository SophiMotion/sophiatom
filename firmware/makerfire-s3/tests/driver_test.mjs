import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Driver} from '../web/drive.js';
test('release during session acquisition never starts movement',async()=>{
 const d=new Driver();d.online=true;let resolve;const sent=[];
 d.api=async(path,values)=>{sent.push({path,values});if(path==='session')return await new Promise(r=>resolve=r);return {left:0,right:0};};
 const pending=d.start('forward');d.stop();resolve({token:42});await pending;
 assert.equal(d.motion,null);assert.equal(sent.filter(s=>s.path==='control').length,0);d.destroy();
});
test('release uses a higher sequence; late response cannot animate motion',async()=>{
 const applied=[],sent=[];let resolve;
 const d=new Driver({onWheels:(...w)=>applied.push(w)});d.online=true;
 d.api=async(path,values)=>{sent.push({path,values});if(path==='session')return{token:42};if(path==='control'&&values.throttle)return await new Promise(r=>resolve=r);return{left:0,right:0};};
 const pending=d.start('forward');await new Promise(r=>setImmediate(r));d.stop();resolve({left:45,right:45});await pending;
 const controls=sent.filter(s=>s.path==='control');assert.ok(controls[1].values.seq>controls[0].values.seq);assert.equal(controls[1].values.throttle,0);assert.deepEqual(applied.at(-1),[0,0]);d.destroy();
});
test('failed command releases ownership and stops locally',async()=>{
 const d=new Driver();d.online=true;d.api=async path=>{if(path==='session')return{token:42};if(path==='control')throw Error('network');return{};};
 assert.equal(await d.start('back'),false);assert.equal(d.motion,null);assert.equal(d.token,0);d.destroy();
});
test('rapid repress waits for previous response without hiding active controls',async()=>{
 const d=new Driver();d.online=true;let finish;
 d.api=async(path,values)=>{if(path==='session')return{token:42};if(path==='control'&&values.throttle&&!finish)return await new Promise(r=>finish=r);return{left:45,right:45};};
 const first=d.start('forward');await new Promise(r=>setImmediate(r));d.stop();
 try{assert.equal(await d.start('forward'),true);assert.equal(d.motion,'forward');}
 finally{finish({left:45,right:45});await first;d.destroy();}
});
test('rejected second controller never sends global emergency stop',async()=>{
 const calls=[],d=new Driver();d.online=true;
 d.api=async path=>{calls.push(path);if(path==='session')throw Error('busy');return{};};
 try{await d.start('forward');assert.equal(calls.includes('estop'),false);}finally{d.destroy();}
});
