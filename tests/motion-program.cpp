// Host-only test. Supply a 160-byte record generated from DEFAULT_PLAN.
#include "../firmware/makerfire-c6/motion_program.h"
#include <assert.h>
#include <stdio.h>
int main(int argc, char **argv) {
  assert(argc == 2);
  FILE *record = fopen(argv[1], "rb");
  uint8_t bytes[car::MOTION_LENGTH];
  assert(record && fread(bytes, 1, sizeof(bytes), record) == sizeof(bytes));
  fclose(record);
  car::UsbMotion usb;
  car::Wheels w{0, 0};
  car::Lease lease;
  auto send = [&](const char *cmd, uint32_t t) { return usb.command(cmd, t, w, lease); };
  assert(!usb.active() && !usb.program.count);
  assert(usb.program.load(bytes, sizeof(bytes)));
  assert(usb.program.count == 3);
  assert(!strcmp(send("RUN", 0), "ERR STOP_REQUIRED"));
  assert(!usb.active() && !w.left && !w.right);
  send("ARM", 0);
  send("RUN", 2000);
  assert(!usb.active());
  send("ARM", 2100);
  send("RUN", 2150);
  assert(w.left == 40 && w.right == 40);
  usb.tick(2500, w);
  assert(!usb.active() && !w.left && !w.right);
  assert(!strcmp(usb.notice, "STOP TIMEOUT"));
  send("ARM", 3000);
  send("RUN", 3000);
  for (unsigned ms = 0; ms < 3100; ms += 100) {
    send("KEEPALIVE", 3000 + ms);
    assert(usb.active());
    assert(w.left == (ms >= 1500 && ms < 2100 ? -40 : 40));
    assert(w.right == 40);
  }
  usb.tick(6100, w);
  assert(!usb.active() && !w.left && !w.right && !strcmp(usb.notice, "STOP RUN_DONE"));
  send("DRIVE -32 70", 7000);
  assert(w.left == -32 && w.right == 70);
  send("DRIVE 200 25", 7001);
  assert(!usb.active() && !w.left && !w.right);
  send("DRIVE 15 0", 7500);
  usb.tick(7750,w);
  assert(!usb.active() && !w.left && !w.right);
  lease.claim(99, 8000);
  assert(!strcmp(send("DRIVE 50 20", 8100), "ERR WIFI_BUSY"));
  assert(!usb.active());
  send("STOP", 8150);
  assert(!lease.token && !w.left && !w.right);
  send("ARM", 8300);
  send("RUN", 8300);
  send("STOP", 8301);
  assert(!usb.active() && !w.left && !w.right);
  bytes[29] ^= 1;
  assert(!usb.program.load(bytes, sizeof(bytes)) && !usb.program.count);
  send("ARM", 8400);
  send("RUN", 8410);
  assert(!usb.active() && !w.left && !w.right);
  puts("Motion decoder / ARM / timing / lease / E-stop / watchdog passed.");
}
