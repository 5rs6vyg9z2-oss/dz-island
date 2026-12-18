#include "../src/drivers/drivers.h"
#include <cassert>
#include <cstdio>
static bool online = false, battery = true, badChecksum = false;
static BYTE command;
bool HidDev::Open(const HidColl& c) { c_ = c; return true; }
void HidDev::Close() {}
void HidDev::Flush() {}
bool HidDev::Write(const std::vector<BYTE>& q, int) { command = q[1]; return true; }
int HidDev::Read(std::vector<BYTE>& r, int) {
 if(command == 4 && !battery) return -1;
 r.assign(17,0); r[0]=8; r[1]=command; r[6]= command==3 ? online : 100;
 if(command==4){r[8]=0x10;r[9]=0xae;}
 unsigned sum=0;for(int i=0;i<16;i++)sum+=r[i]; r[16]=BYTE(0x55-sum);
 if(badChecksum) {badChecksum=false;r[16]++;} else command=0;
 return 17;
}
std::wstring Hex4(USHORT v){wchar_t b[8];swprintf(b,8,L"%04X",v);return b;}
std::wstring HidProduct(const HidColl&){return L"2.4G Wireless Receiver";}
DeviceKind KindFromCollections(const std::vector<HidColl>&,USHORT,USHORT){return DeviceKind::Mouse;}
const wchar_t* GWolvesModelName(USHORT){return L"";}
bool GWolvesIsCable(USHORT){return false;}
PollContext Poll(){PollContext c;HidColl h;h.vid=0x3554;h.pid=0xf5d5;h.caps.UsagePage=0xff02;h.caps.Usage=2;h.caps.InputReportByteLength=h.caps.OutputReportByteLength=17;c.colls.push_back(h);PollKysona(c);return c;}
int main(){
 auto c=Poll();assert(c.out.size()==1);assert(!c.out[0].connected&&c.out[0].asleep&&c.out[0].percent==-1);
 online=true; c=Poll();assert(c.out.size()==1&&c.out[0].percent==100&&c.out[0].connected&&!c.out[0].asleep);assert(c.out[0].millivolts==4270);
 battery=false;c=Poll();assert(c.out.size()==1&&c.out[0].asleep&&c.out[0].percent==-1);
 battery=true;badChecksum=true;c=Poll();assert(c.out.size()==1&&c.out[0].percent==100);
 puts("Kysona receiver tests passed (offline discovery, wake, timeout, checksum)");
}
