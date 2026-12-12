import test from 'node:test';
import assert from 'node:assert/strict';
import {encodeWifiConfig,decodeWifiConfig,validateWifiSettings} from '../src/wifiConfig.mjs';
import {prepareFirmware,configureFirmwareWifi,BrowserFlasher} from '../src/browserFlash.mjs';
import {createHash} from 'node:crypto';
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');

test('SSID uses UTF-8 byte bounds and passwords enforce WPA byte limits',()=>{
 assert.deepEqual(validateWifiSettings({ssid:'小车第56组',password:'group56-pass'}),{ssid:'小车第56组',password:'group56-pass'});
 validateWifiSettings({ssid:'a'.repeat(32),password:'p'.repeat(63)});
 for(const ssid of ['', '   ','a'.repeat(33),'车'.repeat(11),'car\0name','car\nname'])assert.throws(()=>validateWifiSettings({ssid,password:'group56-pass'}));
 for(const password of ['1234567','p'.repeat(64),'1234567\n','中文密码1234','        '])assert.throws(()=>validateWifiSettings({ssid:'Group-56',password}));
});

async function prepared(board){
 const chip=board==='esp32c6'?'C6':'S3',id='makerfire-'+chip.toLowerCase(),address=board==='esp32c6'?0x3ef000:0x7ef000;
 const image=new Uint8Array(32);image[0]=0xe9;image[12]=board==='esp32c6'?13:9;
 const table=new Uint8Array(32),view=new DataView(table.buffer);view.setUint16(0,0x50aa,true);table[2]=0x40;view.setUint32(4,address,true);view.setUint32(8,4096,true);table.set(new TextEncoder().encode('makerwifi'),12);
 const defaults={ssid:'MakerFire-'+chip,password:'makerfire88'},data=[image,table,image,image,encodeWifiConfig(defaults)];
 const entry={id,board,chip:'ESP32-'+chip,flashSize:board==='esp32c6'?4194304:8388608,...defaults,source:`firmware/${id}/source.zip`,wifiConfig:{address,size:4096,format:'makerfire-wifi-v1'},files:[0,0x8000,0xe000,0x10000,address].map((address,i)=>({name:String(i),address,size:data[i].length,sha256:sha(data[i]),path:`firmware/${id}/${i}.bin`}))};
 const fetcher=async url=>({ok:true,arrayBuffer:async()=>data[Number(/(\d+)\.bin$/.exec(url.pathname)[1])].slice().buffer});
 return{packet:await prepareFirmware(entry,{fetcher,baseUrl:'http://localhost/site/'}),entry,data,fetcher};
}

test('both boards personalize only their dedicated sector, restore defaults and bind writes to the selected settings',async()=>{
 for(const board of ['esp32c6','esp32s3']){
  const{packet}=await prepared(board),settings={ssid:'MakerFire-56',password:'classroom56'},custom=await configureFirmwareWifi(packet,settings);
  assert.deepEqual(decodeWifiConfig(custom.files[4].data),settings);assert.notEqual(custom.key,packet.key);
  for(let i=0;i<4;i++)assert.deepEqual(custom.files[i],packet.files[i]);
  const reset=await configureFirmwareWifi(custom,{ssid:packet.entry.ssid,password:packet.entry.password});assert.equal(reset.key,packet.key);
  let written;
  const runner=new BrowserFlasher({requestPort:async()=>({}),openLoader:async()=>({transport:{disconnect:async()=>{}},loader:{chip:{CHIP_NAME:packet.entry.chip},main:async()=>{},detectFlashSize:async()=>'8MB',writeFlash:async options=>written=options.fileArray,after:async()=>{}}})});
  await runner.connect(custom);await assert.rejects(runner.flash(packet),/重新载入/);await runner.flash(custom);
  assert.equal(written.length,5);assert.deepEqual(decodeWifiConfig(written[4].data),settings);
 }
});
test('a config image is refused when the partition table points at another sector',async()=>{
 const{entry,data,fetcher}=await prepared('esp32c6');new DataView(data[1].buffer).setUint32(4,0x3ee000,true);entry.files[1].sha256=sha(data[1]);
 await assert.rejects(prepareFirmware(entry,{fetcher,baseUrl:'http://localhost/'}),/分区表/);
});
test('the bounded 4KiB record round trips and rejects corrupt or truncated data',()=>{
 const input={ssid:'Classroom-56',password:'my-password-56'},bytes=encodeWifiConfig(input);
 assert.equal(bytes.length,4096);assert.deepEqual(decodeWifiConfig(bytes),input);
 assert.equal(bytes[112],255);
 const bad=bytes.slice();bad[20]^=1;assert.throws(()=>decodeWifiConfig(bad),/校验/);
 assert.throws(()=>decodeWifiConfig(bytes.slice(0,100)));
});
