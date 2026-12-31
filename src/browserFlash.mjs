import SparkMD5 from 'spark-md5';
import {MOTION_FORMAT, writeMotionProgram} from './motionProgram.mjs';
import {encodeWifiConfig,decodeWifiConfig,wifiConfigAddress,validateWifiSettings} from './wifiConfig.mjs';

const BOARDS = {
  esp32c6: {id:'makerfire-c6',chip:'ESP32-C6',chipId:13,flashSize:4194304,pins:[19,20]},
  esp32s3: {id:'makerfire-s3',chip:'ESP32-S3',chipId:9,flashSize:8388608,pins:[7,8]},
};
const ADDRESSES = [0,0x8000,0xe000,0x10000];
const records = new WeakMap();
const hex = bytes => Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
const digest = async data => hex(new Uint8Array(await crypto.subtle.digest('SHA-256',data)));
const sizeBytes = value => {const match=/^(\d+)\s*(KB|MB)$/i.exec(value??'');return match?Number(match[1])*(match[2].toUpperCase()==='MB'?1048576:1024):0;};

export function validateCatalogue(value) {
  if(value?.schema!==1||!Array.isArray(value.firmwares)||!value.firmwares.length||value.firmwares.length>2)throw Error('固件目录格式无效。');
  const ids=new Set();
  const firmwares=value.firmwares.map(raw=>{
    const board=BOARDS[raw?.board];
    if(!board||raw.id!==board.id||raw.chip!==board.chip||raw.flashSize!==board.flashSize||ids.has(raw.id))throw Error('固件板型或芯片信息无效。');
    ids.add(raw.id);
    const wifi=raw.wifiConfig;
    if(raw.motionFormat && (!wifi || raw.motionFormat!==MOTION_FORMAT))throw Error('当前固件不支持动作编排。');
    if(wifi&&(wifi.address!==wifiConfigAddress(raw.board)||wifi.size!==4096||wifi.format!=='makerfire-wifi-v1'))throw Error('Wi-Fi 配置分区信息无效。');
    const addresses=wifi?[...ADDRESSES,wifi.address]:ADDRESSES;
    if(!Array.isArray(raw.files)||raw.files.length!==addresses.length)throw Error('固件片段数量无效。');
    const prefix=`firmware/${raw.id}/`;
    const allowedPath=path=>typeof path==='string'&&path.startsWith(prefix)&&/^[a-z0-9_.-]+$/i.test(path.slice(prefix.length));
    if(!allowedPath(raw.source)||!raw.source.endsWith('.zip'))throw Error('源码下载路径无效。');
    const files=raw.files.map(file=>{
      if(!file||!allowedPath(file.path)||!file.path.endsWith('.bin')||!Number.isSafeInteger(file.size)||file.size<=0||!/^[a-f0-9]{64}$/.test(file.sha256)||!addresses.includes(file.address)||file.address+file.size>board.flashSize||(wifi&&file.address===wifi.address&&file.size!==4096))throw Error('固件地址、长度、路径或校验信息无效。');
      return Object.freeze({name:String(file.name).slice(0,40),path:file.path,address:file.address,size:file.size,sha256:file.sha256});
    }).sort((a,b)=>a.address-b.address);
    for(let i=0;i<files.length;i++)if(files[i].address!==addresses[i]||(i&&files[i-1].address+files[i-1].size>files[i].address))throw Error('固件写入地址重复或重叠。');
    if(wifi)validateWifiSettings({ssid:raw.ssid,password:raw.password});
    return Object.freeze({id:raw.id,board:raw.board,chip:board.chip,chipId:board.chipId,flashSize:board.flashSize,pins:Object.freeze(board.pins),label:String(raw.label||raw.id).slice(0,80),ssid:String(raw.ssid||''),password:String(raw.password||''),source:raw.source,...(wifi&&{wifiConfig:Object.freeze({address:wifi.address,size:4096,format:wifi.format})}),motionFormat:raw.motionFormat,files:Object.freeze(files)});
  });
  return {schema:1,firmwares};
}

function assetUrl(relative,baseUrl) {
  const base=new URL(baseUrl),url=new URL(relative,base);
  if(url.origin!==base.origin||!url.pathname.startsWith(base.pathname))throw Error('固件资源路径超出当前站点。');
  return url;
}

async function verifyBytes(entry,files) {
  await Promise.all(files.map(async(file,index)=>{
    const expected=entry.files[index];
    if(file.data.length!==expected.size||await digest(file.data)!==expected.sha256)throw Error(`${expected.name} 固件校验失败，请重新载入。`);
    if([0,0x10000].includes(expected.address)){
      const data=file.data;
      if(data.length<24||data[0]!==0xe9||(data[12]|data[13]<<8)!==entry.chipId)throw Error(`${expected.name} 镜像芯片与所选板型不匹配。`);
    }
  }));
  if(entry.wifiConfig){
    const table=files.find(file=>file.address===0x8000).data,view=new DataView(table.buffer,table.byteOffset,table.byteLength);let found=0;
    for(let offset=0;offset+32<=table.length;offset+=32)if(view.getUint16(offset,true)===0x50aa&&new TextDecoder().decode(table.subarray(offset+12,offset+28)).replace(/\0.*$/,'')==='makerwifi'){
      if(table[offset+2]!==0x40||table[offset+3]!==0||view.getUint32(offset+4,true)!==entry.wifiConfig.address||view.getUint32(offset+8,true)!==4096)throw Error('Wi-Fi 配置与分区表不匹配。');found++;
    }
    if(found!==1)throw Error('固件缺少唯一的 Wi-Fi 配置分区。');
    const wifi=decodeWifiConfig(files.find(file=>file.address===entry.wifiConfig.address).data);
    if(wifi.ssid!==entry.ssid||wifi.password!==entry.password)throw Error('Wi-Fi 配置与固件清单不匹配。');
  }
}

export async function configureFirmwareWifi(packet,settings,plan=packet?.entry?.motionPlan){
  if(!records.has(packet))throw Error('请先载入并校验固件。');
  if(!packet.entry.wifiConfig)throw Error('当前固件不支持网页 Wi-Fi 设置，请刷新页面载入新版固件。');
  const wifi=validateWifiSettings(settings),data=encodeWifiConfig(wifi);
  if(plan && packet.entry.motionFormat!==MOTION_FORMAT)throw Error('请刷新页面载入支持动作编排的固件。');
  const motionPlan=plan ? Object.freeze(writeMotionProgram(data,plan).map(Object.freeze)) : null;
  const sha256=await digest(data),address=packet.entry.wifiConfig.address;
  const entry=Object.freeze({...packet.entry,...wifi,motionPlan,files:Object.freeze(packet.entry.files.map(file=>file.address===address?Object.freeze({...file,sha256}):file))});
  const files=Object.freeze(packet.files.map(file=>file.address===address?Object.freeze({address,data}):file));
  const prepared=Object.freeze({...packet,entry,files,key:entry.id+':'+entry.files.map(file=>file.sha256).join(':')});records.set(prepared,entry);return prepared;
}

export async function prepareFirmware(raw,{fetcher=globalThis.fetch,baseUrl=new URL(import.meta.env?.BASE_URL??'./',globalThis.document?.baseURI??'http://localhost/').href}={}) {
  const entry=validateCatalogue({schema:1,firmwares:[raw]}).firmwares[0];
  const files=await Promise.all(entry.files.map(async file=>{
    const response=await fetcher(assetUrl(file.path,baseUrl),{cache:'no-store'});
    if(!response.ok)throw Error(`无法载入 ${file.name} 固件。`);
    return Object.freeze({address:file.address,data:new Uint8Array(await response.arrayBuffer())});
  }));
  await verifyBytes(entry,files);
  const packet=Object.freeze({entry,files:Object.freeze(files),totalBytes:files.reduce((n,f)=>n+f.data.length,0),key:entry.id+':'+entry.files.map(f=>f.sha256).join(':')});
  records.set(packet,entry);return packet;
}

async function defaultOpenLoader(port,terminal) {
  const {ESPLoader,Transport}=await import('esptool-js');
  const transport=new Transport(port,false);
  // Matching rates avoid closing/reopening native USB during the handshake.
  const loader=new ESPLoader({transport,baudrate:115200,romBaudrate:115200,terminal,debugLogging:false});
  return{loader,transport};
}
const deadline=(promise,ms,message)=>{let timer;return Promise.race([promise,new Promise((_,reject)=>timer=setTimeout(()=>reject(Error(message)),ms))]).finally(()=>clearTimeout(timer));};
async function releaseTransport(session,onLog) {
  try{await deadline(session.transport.disconnect(),5000,'串口关闭超时。');}catch(error){onLog(error.message);}
}

export class BrowserFlasher {
  constructor({requestPort=()=>{
    if(!globalThis.navigator?.serial||!globalThis.isSecureContext)throw Error('请用桌面 Chrome 或 Edge，通过 HTTPS 或 localhost 打开。');
    return navigator.serial.requestPort();
  },openLoader=defaultOpenLoader,beforeConnect=async()=>{},onLog=()=>{},onProgress=()=>{}}={}) {
    Object.assign(this,{requestPort,openLoader,beforeConnect,onLog,onProgress});this.session=null;this.busy=false;this.generation=0;
  }
  async connect(packet) {
    if(!records.has(packet))throw Error('请先载入并校验固件。');
    if(this.pendingHandshake)throw Error('上一次 USB 握手仍在结束，请稍候重试。');
    if(this.busy||this.session)throw Error('请先断开当前烧录连接。');
    // Keep requestPort within the button's user activation, before any await.
    const selected=this.requestPort();const generation=++this.generation;this.busy=true;
    try{
      const port=await selected;if(generation!==this.generation)throw Error('已取消连接。');
      await this.beforeConnect();
      if(generation!==this.generation)throw Error('已取消连接。');
      const terminal={clean:()=>{},write:text=>this.onLog(String(text)),writeLine:text=>this.onLog(String(text)),writeln:text=>this.onLog(String(text))};
      const session={...await this.openLoader(port,terminal),key:packet.key};
      if(generation!==this.generation){await releaseTransport(session,this.onLog);throw Error('已取消连接。');}
      this.session=session;
      // Web Serial device.open() cannot be aborted. Retain local ownership so
      // a handshake that completes after cancellation/timeout closes its port.
      const handshake=Promise.resolve().then(()=>{
        if(generation!==this.generation)throw Error('已取消连接。');
        return session.loader.main();
      }).finally(async()=>{
        try{if(generation!==this.generation||this.session!==session)await releaseTransport(session,this.onLog);}
        finally{if(this.pendingHandshake===handshake)this.pendingHandshake=null;}
      });
      this.pendingHandshake=handshake;
      await deadline(handshake,45000,'连接超时。请短按 RST；仍失败时按住 BOOT 插入 USB 后重试。');
      if(generation!==this.generation)throw Error('已取消连接。');
      if(session.loader.chip?.CHIP_NAME!==packet.entry.chip)throw Error(`芯片不匹配：固件为 ${packet.entry.chip}，设备为 ${session.loader.chip?.CHIP_NAME||'未知'}。未执行烧录。`);
      if(session.loader.secureDownloadMode)throw Error('设备处于安全下载模式，无法完成本页面要求的写入校验。');
      const actual=sizeBytes(await session.loader.detectFlashSize());
      if(generation!==this.generation)throw Error('已取消连接。');
      if(actual<packet.entry.flashSize)throw Error('设备 Flash 容量不足或无法确认，未执行烧录。');
      return{chip:session.loader.chip.CHIP_NAME,flashSize:actual};
    }catch(error){await this.disconnect();throw error;}
    finally{this.busy=false;}
  }
  async flash(packet) {
    const session=this.session;
    if(this.busy||!records.has(packet)||!session||session.key!==packet.key)throw Error('请重新载入固件并连接对应芯片。');
    this.busy=true;
    try{
      await verifyBytes(records.get(packet),packet.files);
      if(this.session!==session)throw Error('烧录连接已关闭。');
      const prefix=packet.files.map((_,i)=>packet.files.slice(0,i).reduce((n,f)=>n+f.data.length,0));
      await deadline(session.loader.writeFlash({
        fileArray:packet.files,flashMode:'keep',flashFreq:'keep',flashSize:'keep',eraseAll:false,compress:true,
        calculateMD5Hash:data=>SparkMD5.ArrayBuffer.hash(data.buffer.slice(data.byteOffset,data.byteOffset+data.byteLength)),
        reportProgress:(index,written,total)=>this.onProgress(Math.min(.99,(prefix[index]+packet.files[index].data.length*Math.min(1,written/Math.max(1,total)))/packet.totalBytes)),
      }),300000,'烧录超时，请检查 USB 连接后重新烧录。');
      if(this.session!==session)throw Error('烧录连接已关闭，请重新核对写入结果。');
      let needsReset=false;
      try{await session.loader.after('hard_reset');}catch(error){needsReset=true;this.onLog('写入校验完成，但 USB 复位未完成：'+error.message);}
      this.onProgress(1);return{verified:true,needsReset};
    }finally{await this.disconnect();this.busy=false;}
  }
  async disconnect() {
    ++this.generation;const session=this.session;this.session=null;
    if(session)await releaseTransport(session,this.onLog);
  }
}
