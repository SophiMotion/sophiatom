import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {prepareFirmware, validateCatalogue, BrowserFlasher} from '../src/browserFlash.mjs';

function fixture(board='esp32s3') {
  const id=board==='esp32s3'?'makerfire-s3':'makerfire-c6',chipId=board==='esp32s3'?9:13;
  const data=new Uint8Array(32);data[0]=0xe9;data[12]=chipId;
  const hash=createHash('sha256').update(data).digest('hex');
  const entry={id,board,label:id,chip:board==='esp32s3'?'ESP32-S3':'ESP32-C6',flashSize:board==='esp32s3'?8388608:4194304,ssid:id,password:'makerfire88',source:`firmware/${id}/source.zip`,pins:board==='esp32s3'?[7,8]:[19,20],files:[0,0x8000,0xe000,0x10000].map((address,index)=>({name:['bootloader','partitions','boot_app0','app'][index],address,size:32,sha256:hash,path:`firmware/${id}/${index}.bin`}))};
  return {entry,data};
}
const fetcher=data=>async()=>({ok:true,arrayBuffer:async()=>data.slice().buffer});

test('catalogue validates fixed boards, flash ranges, unique addresses and relative paths',()=>{
 const {entry}=fixture();assert.equal(validateCatalogue({schema:1,firmwares:[entry]}).firmwares[0].board,'esp32s3');
 for(const mutate of [e=>e.chip='ESP32-C6',e=>e.files[0].path='../secret',e=>e.files[3].address=0x8000,e=>e.files[3].size=e.flashSize]){
  const broken=structuredClone(entry);mutate(broken);assert.throws(()=>validateCatalogue({schema:1,firmwares:[broken]}));
 }
});
test('preparation verifies SHA-256 and image chip IDs before exposing writable data',async()=>{
 const {entry,data}=fixture();const ready=await prepareFirmware(entry,{fetcher:fetcher(data),baseUrl:'http://localhost/sub/'});
 assert.equal(ready.files.length,4);assert.equal(ready.files[3].address,0x10000);
 const broken=data.slice();broken[20]=1;await assert.rejects(prepareFirmware(entry,{fetcher:fetcher(broken),baseUrl:'http://localhost/sub/'}),/校验/);
 const chip=structuredClone(entry),other=data.slice();other[12]=13;chip.files.forEach(f=>f.sha256=createHash('sha256').update(other).digest('hex'));
 await assert.rejects(prepareFirmware(chip,{fetcher:fetcher(other),baseUrl:'http://localhost/sub/'}),/芯片/);
});
function fake(chip='ESP32-S3',{resetError=false,writeError=false}={}) {
 const calls=[];
 const transport={disconnect:async()=>calls.push('close')};
 const loader={chip:{CHIP_NAME:chip},main:async()=>calls.push('identify'),detectFlashSize:async()=>'8MB',writeFlash:async options=>{calls.push('write');assert.equal(options.eraseAll,false);assert.equal(typeof options.calculateMD5Hash,'function');options.reportProgress(3,1,2);if(writeError)throw Error('USB lost');},after:async()=>{calls.push('reset');if(resetError)throw Error('port re-enumerated');}};
 const runner=new BrowserFlasher({requestPort:async()=>({}),openLoader:async()=>({loader,transport})});return{runner,calls};
}
test('wrong chip is refused without writing and port is released',async()=>{
 const {entry,data}=fixture(),ready=await prepareFirmware(entry,{fetcher:fetcher(data),baseUrl:'http://localhost/'}),{runner,calls}=fake('ESP32-C6');
 await assert.rejects(runner.connect(ready),/不匹配/);assert.ok(!calls.includes('write'));assert.ok(calls.includes('close'));
});
test('write success is distinct from reset failure and never erases all flash',async()=>{
 const {entry,data}=fixture(),ready=await prepareFirmware(entry,{fetcher:fetcher(data),baseUrl:'http://localhost/'});
 for(const resetError of [false,true]){const{runner,calls}=fake('ESP32-S3',{resetError});await runner.connect(ready);const result=await runner.flash(ready);assert.equal(result.verified,true);assert.equal(result.needsReset,resetError);assert.ok(calls.includes('close'));}
});
test('USB write failure remains failure and never resets as if verified',async()=>{
 const{entry,data}=fixture(),ready=await prepareFirmware(entry,{fetcher:fetcher(data),baseUrl:'http://localhost/'}),{runner,calls}=fake('ESP32-S3',{writeError:true});await runner.connect(ready);await assert.rejects(runner.flash(ready),/USB lost/);assert.ok(!calls.includes('reset'));assert.ok(calls.includes('close'));
});
test('cancellation during serial release never opens a new transport afterwards',async()=>{
 const{entry,data}=fixture(),ready=await prepareFirmware(entry,{fetcher:fetcher(data),baseUrl:'http://localhost/'});let release;const calls=[];
 const runner=new BrowserFlasher({requestPort:async()=>({}),beforeConnect:()=>new Promise(r=>release=r),openLoader:async()=>{calls.push('opened');return{transport:{disconnect:async()=>calls.push('closed')},loader:{main:async()=>{}}};}});
 const pending=runner.connect(ready);await new Promise(r=>setImmediate(r));await runner.disconnect();release();await assert.rejects(pending,/取消/);assert.deepEqual(calls,[]);
});
test('late-created transport is closed without starting a canceled handshake',async()=>{
 const{entry,data}=fixture(),ready=await prepareFirmware(entry,{fetcher:fetcher(data),baseUrl:'http://localhost/'});let release;const calls=[];
 const runner=new BrowserFlasher({requestPort:async()=>({}),openLoader:()=>new Promise(r=>release=r)});
 const pending=runner.connect(ready);await new Promise(r=>setImmediate(r));await runner.disconnect();release({transport:{disconnect:async()=>calls.push('closed')},loader:{main:async()=>calls.push('handshake')}});await assert.rejects(pending,/取消/);assert.deepEqual(calls,['closed']);
});

test('a device opened late inside the handshake is closed after cancellation',async()=>{
 const{entry,data}=fixture(),ready=await prepareFirmware(entry,{fetcher:fetcher(data),baseUrl:'http://localhost/'});let release,isOpen=false;
 const runner=new BrowserFlasher({requestPort:async()=>({}),openLoader:async()=>({transport:{disconnect:async()=>{isOpen=false;}},loader:{main:async()=>{await new Promise(r=>release=r);isOpen=true;}}})});
 const pending=runner.connect(ready);await new Promise(r=>setImmediate(r));await runner.disconnect();release();await assert.rejects(pending,/取消/);assert.equal(isOpen,false);
});

test('a late handshake rejection also cleans up the locally owned transport',async()=>{
 const{entry,data}=fixture(),ready=await prepareFirmware(entry,{fetcher:fetcher(data),baseUrl:'http://localhost/'});let release,isOpen=false;
 const runner=new BrowserFlasher({requestPort:async()=>({}),openLoader:async()=>({transport:{disconnect:async()=>{isOpen=false;}},loader:{main:async()=>{await new Promise(r=>release=r);isOpen=true;throw Error('Late USB rejection');}}})});
 const pending=runner.connect(ready);await new Promise(r=>setImmediate(r));await runner.disconnect();release();await assert.rejects(pending,/Late USB rejection/);assert.equal(isOpen,false);
});

test('a timed-out handshake blocks retry until its late device open is cleaned up',async t=>{
 const{entry,data}=fixture(),ready=await prepareFirmware(entry,{fetcher:fetcher(data),baseUrl:'http://localhost/'});let release,isOpen=false;
 const runner=new BrowserFlasher({requestPort:async()=>({}),openLoader:async()=>({transport:{disconnect:async()=>{isOpen=false;}},loader:{main:async()=>{await new Promise(r=>release=r);isOpen=true;}}})});
 t.mock.timers.enable({apis:['setTimeout']});
 const pending=runner.connect(ready);await new Promise(r=>setImmediate(r));const rejected=assert.rejects(pending,/连接超时/);t.mock.timers.tick(45001);await rejected;
 await assert.rejects(runner.connect(ready),/握手仍在结束/);release();await new Promise(r=>setImmediate(r));assert.equal(isOpen,false);assert.equal(runner.pendingHandshake,null);
});
