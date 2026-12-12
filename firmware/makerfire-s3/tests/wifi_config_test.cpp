#include "../wifi_config.h"
#include <assert.h>
#include <fstream>
#include <vector>
#include <string>
int main(int argc,char **argv){
 assert(argc==4);std::ifstream input(argv[1],std::ios::binary);std::vector<uint8_t> bytes((std::istreambuf_iterator<char>(input)),{});
 car::WifiCredentials config{};assert(car::decodeWifiRecord(bytes.data(),bytes.size(),config));
 assert(std::string(config.ssid)==argv[2]);assert(std::string(config.password)==argv[3]);
 auto old=config;bytes[30]^=1;assert(!car::decodeWifiRecord(bytes.data(),bytes.size(),config));assert(memcmp(&old,&config,sizeof(config))==0);
 assert(!car::decodeWifiRecord(bytes.data(),100,config));
 return 0;
}
