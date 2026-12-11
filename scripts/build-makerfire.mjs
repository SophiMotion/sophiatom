import {spawnSync} from 'node:child_process';
import {existsSync} from 'node:fs';
import {mkdir} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {packageFirmware} from './package-firmware.mjs';
const root=fileURLToPath(new URL('../',import.meta.url));
const cli=process.env.ARDUINO_CLI||(['F:/arduinoide/Arduino IDE/resources/app/lib/backend/resources/arduino-cli.exe',path.join(process.env.ProgramFiles||'','Arduino IDE/resources/app/lib/backend/resources/arduino-cli.exe')].find(existsSync))||'arduino-cli';
for(const chip of ['c6','s3']){
 const build=path.join(root,'.firmware-build',chip);await mkdir(build,{recursive:true});
 const result=spawnSync(cli,['compile','--fqbn',`esp32:esp32:XIAO_ESP32${chip.toUpperCase()}`,'--jobs','6','--build-path',build,path.join(root,'firmware',`makerfire-${chip}`)],{stdio:'inherit',windowsHide:true});
 if(result.error)throw Error('找不到 Arduino CLI；请安装工具链或设置 ARDUINO_CLI 为可执行文件路径。',{cause:result.error});
 if(result.status!==0)process.exit(result.status||1);
}
await packageFirmware();
