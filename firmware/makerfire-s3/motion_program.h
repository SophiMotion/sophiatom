#pragma once
#include "drive_core.h"
#include "wifi_config.h"

// Independent of Arduino so the exact parser, timing and watchdog can be host-tested.
namespace car {
constexpr size_t MOTION_OFFSET = 256;
constexpr size_t MOTION_LENGTH = 160;
constexpr size_t MAX_ACTIONS = 36;
struct MotionStep { Wheels speeds; uint16_t ms; };
struct MotionProgram {
  MotionStep steps[MAX_ACTIONS]{};
  uint8_t count = 0;

  bool load(const uint8_t *p, size_t len) {
    count = 0;
    if (len != MOTION_LENGTH || memcmp(p, "MFMOVE01", 8) || p[8] > MAX_ACTIONS ||
        p[9] || p[10] || p[11]) return false;
    const uint32_t expected = p[156] | (uint32_t(p[157]) << 8) |
        (uint32_t(p[158]) << 16) | (uint32_t(p[159]) << 24);
    if (wifiCrc32(p, 156) != expected) return false;
    uint32_t total = 0;
    for (size_t i = 0; i < p[8]; ++i) {
      const uint8_t *row = p + 12 + 4 * i;
      const int left = int8_t(row[0]), right = int8_t(row[1]);
      const uint16_t ms = row[2] | (uint16_t(row[3]) << 8);
      total += ms;
      if (abs(left) > 100 || abs(right) > 100 || ms < 50 || ms > 10000 || total > 45000) return false;
      steps[i] = {{left, right}, ms};
    }
    count = p[8];
    return true;
  }
};

struct UsbMotion {
  MotionProgram program;
  enum Mode { Idle, Armed, Live, Running } mode = Idle;
  uint32_t last = 0, started = 0;
  uint8_t index = 0;
  const char *notice = nullptr;
  bool active() const { return mode != Idle; }
  void stop(Wheels &w, const char *reason = nullptr) {
    mode = Idle;
    w = {0, 0};
    notice = reason;
  }
  // Called every 10 ms by the independent motor task even if the HTTP loop stalls.
  void tick(uint32_t now, Wheels &w) {
    if (!active()) return;
    const uint32_t limit = mode == Armed ? 2000 : mode == Live ? 250 : 350;
    if (uint32_t(now - last) >= limit) { stop(w, "STOP TIMEOUT"); return; }
    if (mode != Running) return;
    while (index < program.count && uint32_t(now - started) >= program.steps[index].ms) {
      started += program.steps[index].ms;
      ++index;
    }
    if (index == program.count) stop(w, "STOP RUN_DONE");
    else w = program.steps[index].speeds;
  }
  static bool parseDrive(const char *line, Wheels &out) {
    if (strncmp(line, "DRIVE ", 6)) return false;
    const char *cursor = line + 6;
    for (int i = 0; i < 2; ++i) {
      bool negative = *cursor == '-';
      if (negative) ++cursor;
      if (*cursor < '0' || *cursor > '9') return false;
      int speed = 0;
      while (*cursor >= '0' && *cursor <= '9') {
        speed = speed * 10 + (*cursor++ - '0');
        if (speed > 100) return false;
      }
      if (*cursor != (i ? '\0' : ' ')) return false;
      if (i == 0) ++cursor;
      (i == 0 ? out.left : out.right) = negative ? -speed : speed;
    }
    return true;
  }

  // A Wi-Fi lease and USB motion never own the motors at the same time.
  const char *command(const char *line, uint32_t now, Wheels &w, Lease &lease) {
    tick(now, w);
    if (!strcmp(line, "PING")) return "READY SERVO-CAR/1";
    if (!strcmp(line, "INFO")) return program.count ? "INFO WORKSHOP/1" : "INFO LIVE/1";
    if (!strcmp(line, "STOP")) {
      stop(w);
      lease.revoke();
      return "OK STOP";
    }
    if (lease.timedOut(now)) { w = {0, 0}; lease.revoke(); }
    if (lease.token) return "ERR WIFI_BUSY";
    if (!strcmp(line, "KEEPALIVE")) {
      if (mode != Running) return "STOP IDLE";
      last = now;
      return nullptr;
    }
    if (!strcmp(line, "ARM") && !active() && program.count) {
      last = now;
      mode = Armed;
      return "OK ARM";
    }
    if (!strcmp(line, "RUN") && mode == Armed && program.count) {
      started = last = now;
      mode = Running;
      index = 0;
      tick(now, w);
      return "OK RUN";
    }
    Wheels speeds{};
    if ((mode == Idle || mode == Live) && parseDrive(line, speeds)) {
      last = now;
      mode = speeds.left || speeds.right ? Live : Idle;
      w = speeds;
      return nullptr;
    }
    stop(w);
    return "ERR STOP_REQUIRED";
  }
};
}

