const encoder=new TextEncoder();
export const WIFI_RECORD_SIZE=4096;
export const wifiConfigAddress=board=>({esp32c6:0x3ef000,esp32s3:0x7ef000})[board];
export function validateWifiSettings({ssid,password}={}){
 if(typeof ssid!=='string'||!ssid.trim()||encoder.encode(ssid).length>32||/[\x00-\x1f\x7f]/.test(ssid))throw Error('Wi-Fi 名称需为 1–32 字节，不能包含换行或控制字符。');
 if(typeof password!=='string'||password.length<8||password.length>63||!/^[\x20-\x7e]+$/.test(password)||!password.trim())throw Error('Wi-Fi 密码需为 8–63 位英文、数字或符号。');
 return{ssid,password};
}
export function wifiCrc32(data){let crc=0xffffffff;for(const byte of data){crc^=byte;for(let bit=0;bit<8;bit++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);}return(crc^0xffffffff)>>>0;}
export function encodeWifiConfig(input){
 const{ssid,password}=validateWifiSettings(input),bytes=new Uint8Array(WIFI_RECORD_SIZE).fill(255),name=encoder.encode(ssid),pass=encoder.encode(password);
 bytes.fill(0,0,112);bytes.set(encoder.encode('MFWIFI01'));bytes[8]=name.length;bytes[9]=pass.length;bytes.set(name,12);bytes.set(pass,44);new DataView(bytes.buffer).setUint32(108,wifiCrc32(bytes.subarray(0,108)),true);return bytes;
}
export function decodeWifiConfig(bytes){
 if(!(bytes instanceof Uint8Array)||bytes.length<112)throw Error('Wi-Fi 配置长度无效。');
 const decoder=new TextDecoder('utf-8',{fatal:true}),view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
 if(decoder.decode(bytes.subarray(0,8))!=='MFWIFI01'||bytes[8]<1||bytes[8]>32||bytes[9]<8||bytes[9]>63||bytes[10]||bytes[11])throw Error('Wi-Fi 配置格式无效。');
 if(wifiCrc32(bytes.subarray(0,108))!==view.getUint32(108,true))throw Error('Wi-Fi 配置校验失败。');
 return validateWifiSettings({ssid:decoder.decode(bytes.subarray(12,12+bytes[8])),password:decoder.decode(bytes.subarray(44,44+bytes[9]))});
}
