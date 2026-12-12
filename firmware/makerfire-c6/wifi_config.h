#pragma once
#include <stdint.h>
#include <stddef.h>
#include <string.h>

namespace car {
struct WifiCredentials { char ssid[33]; char password[64]; };
inline uint32_t wifiCrc32(const uint8_t *p,size_t size) {
 uint32_t crc=0xffffffffu;
 for(size_t i=0;i<size;++i){crc^=p[i];for(int bit=0;bit<8;++bit)crc=(crc>>1)^((crc&1)?0xedb88320u:0u);}
 return crc^0xffffffffu;
}
inline bool validWifiName(const uint8_t *p,size_t size) {
 bool nonspace=false;
 for(size_t i=0;i<size;){
  uint8_t c=p[i++];if(c<32||c==127)return false;if(c!=' ')nonspace=true;
  if(c<128)continue;
  unsigned count;uint32_t cp,min;
  if(c>=0xc2&&c<=0xdf){count=1;cp=c&31;min=0x80;}
  else if(c>=0xe0&&c<=0xef){count=2;cp=c&15;min=0x800;}
  else if(c>=0xf0&&c<=0xf4){count=3;cp=c&7;min=0x10000;}
  else return false;
  if(i+count>size)return false;
  while(count--){c=p[i++];if((c&0xc0)!=0x80)return false;cp=(cp<<6)|(c&63);}
  if(cp<min||cp>0x10ffff||(cp>=0xd800&&cp<=0xdfff))return false;
 }
 return nonspace;
}
inline bool decodeWifiRecord(const uint8_t *p,size_t size,WifiCredentials &out) {
 if(size<112||memcmp(p,"MFWIFI01",8)||p[8]<1||p[8]>32||p[9]<8||p[9]>63||p[10]||p[11])return false;
 uint32_t expected=uint32_t(p[108])|(uint32_t(p[109])<<8)|(uint32_t(p[110])<<16)|(uint32_t(p[111])<<24);
 if(wifiCrc32(p,108)!=expected||!validWifiName(p+12,p[8]))return false;
 bool nonspace=false;
 for(size_t i=0;i<p[9];++i){uint8_t c=p[44+i];if(c<32||c>126)return false;if(c!=' ')nonspace=true;}
 if(!nonspace)return false;
 WifiCredentials result{};memcpy(result.ssid,p+12,p[8]);memcpy(result.password,p+44,p[9]);out=result;return true;
}
}
