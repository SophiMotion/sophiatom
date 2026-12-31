import {mkdir,readdir,readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import JSZip from 'jszip';
import {encodeWifiConfig,wifiConfigAddress} from '../src/wifiConfig.mjs';
const root=fileURLToPath(new URL('../',import.meta.url));
const sha=data=>createHash('sha256').update(data).digest('hex');
const boards=[{board:'esp32c6',id:'makerfire-c6',chip:'ESP32-C6',chipId:13,flashSize:4194304,pins:[19,20],ssid:'MakerFire-C6'},{board:'esp32s3',id:'makerfire-s3',chip:'ESP32-S3',chipId:9,flashSize:8388608,pins:[7,8],ssid:'MakerFire-S3'}];

export async function packageFirmware({buildC6=path.join(root,'.firmware-build/c6'),buildS3=path.join(root,'.firmware-build/s3')}={}) {
 const firmwares=[];
 for(const board of boards){
  const build=board.board==='esp32c6'?buildC6:buildS3;
  const options=JSON.parse(await readFile(path.join(build,'build.options.json'),'utf8'));
  if(!options.fqbn.startsWith(`esp32:esp32:XIAO_${board.board.toUpperCase()}`))throw Error('Build target does not match '+board.id);
  const directory=path.join(root,'public/firmware',board.id);await mkdir(directory,{recursive:true});
  const chunks=[['bootloader',0,`${board.id}.ino.bootloader.bin`],['partitions',0x8000,`${board.id}.ino.partitions.bin`],['boot_app0',0xe000,null],['app',0x10000,`${board.id}.ino.bin`]];
  const files=[];
  for(const[name,address,file]of chunks){
   const data=await readFile(file?path.join(build,file):path.join(root,'firmware/boot_app0.bin'));
   if([0,0x10000].includes(address)&&(data[0]!==0xe9||data.readUInt16LE(12)!==board.chipId))throw Error('Wrong image chip ID for '+board.id);
   await writeFile(path.join(directory,name+'.bin'),data);
   files.push({name,address,size:data.length,sha256:sha(data),path:`firmware/${board.id}/${name}.bin`});
  }
  const wifi=encodeWifiConfig({ssid:board.ssid,password:'makerfire88'}),address=wifiConfigAddress(board.board);
  // Confirm that the compiled partition table reserves precisely this sector.
  const partitions=await readFile(path.join(directory,'partitions.bin'));
  let matched=false;
  for(let offset=0;offset+32<=partitions.length;offset+=32)if(partitions.readUInt16LE(offset)===0x50aa&&partitions.subarray(offset+12,offset+28).toString().replace(/\0.*$/,'')==='makerwifi')matched=partitions[offset+2]===0x40&&partitions[offset+3]===0&&partitions.readUInt32LE(offset+4)===address&&partitions.readUInt32LE(offset+8)===4096;
  if(!matched)throw Error('Compiled Wi-Fi partition missing for '+board.id);
  await writeFile(path.join(directory,'wifi.bin'),wifi);
  files.push({name:'wifi',address,size:wifi.length,sha256:sha(wifi),path:`firmware/${board.id}/wifi.bin`});
  const zip=new JSZip(),source=zip.folder(board.id),sourceRoot=path.join(root,'firmware',board.id);
  async function add(relative=''){
   for(const item of await readdir(path.join(sourceRoot,relative),{withFileTypes:true})){
    if(['node_modules','build','firmware','.git'].includes(item.name))continue;
    const file=path.posix.join(relative,item.name);
    if(item.isDirectory())await add(file);else source.file(file,await readFile(path.join(sourceRoot,file)));
   }
  }
  await add();await writeFile(path.join(directory,'source.zip'),await zip.generateAsync({type:'nodebuffer',compression:'DEFLATE'}));
  const app=await readFile(path.join(directory,'app.bin'));
  if(!app.includes('MFMOVE01') || !app.includes('INFO WORKSHOP/1'))throw Error('Motion firmware not found for '+board.id);
  firmwares.push({...board,label:`MakerFire ${board.chip} 热点遥控 · USB 动作`,password:'makerfire88',source:`firmware/${board.id}/source.zip`,wifiConfig:{address,size:4096,format:'makerfire-wifi-v1'},motionFormat:'makerfire-motion-v1',files});
 }
 const catalogue={schema:1,firmwares};await writeFile(path.join(root,'public/firmware/catalog.json'),JSON.stringify(catalogue,null,2)+'\n');
 console.log('Packaged C6/S3 firmware, SHA-256 catalogue and matching source archives.');return catalogue;
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))await packageFirmware({buildC6:process.argv[2],buildS3:process.argv[3]});
