#pragma once
#include <stdint.h>
#include <stdlib.h>

namespace car {
constexpr uint32_t COMMAND_TIMEOUT_MS = 450;
struct Wheels { int left; int right; };
inline int bound(int n, int lo, int hi) { return n < lo ? lo : n > hi ? hi : n; }
inline Wheels mix(int throttle, int steer, int speed) {
  int left = bound(throttle, -100, 100) + bound(steer, -100, 100);
  int right = bound(throttle, -100, 100) - bound(steer, -100, 100);
  int scale = abs(left) > abs(right) ? abs(left) : abs(right);
  if (scale < 100) scale = 100;
  return {left * bound(speed, 0, 100) / scale, right * bound(speed, 0, 100) / scale};
}
struct ServoConfig {
  int leftNeutral = 1500;
  int rightNeutral = 1500;
  int maxDelta = 350;
  int deadband = 40;
  bool leftReverse = false;
  bool rightReverse = true;
};
inline int pulse(int speed, const ServoConfig &c, bool reverse, bool left = false) {
  int neutral = left ? c.leftNeutral : c.rightNeutral;
  speed = bound(speed, -100, 100);
  if (!speed) return neutral;
  int offset = c.deadband + (c.maxDelta - c.deadband) * abs(speed) / 100;
  int sign = speed > 0 ? 1 : -1;
  return bound(neutral + offset * sign * (reverse ? -1 : 1), 1000, 2000);
}
struct Lease {
  uint32_t token = 0, sequence = 0, lastCommand = 0;
  void claim(uint32_t next, uint32_t now) { token = next; sequence = 0; lastCommand = now; }
  bool timedOut(uint32_t now) const { return token && uint32_t(now - lastCommand) >= COMMAND_TIMEOUT_MS; }
  bool shouldStop(uint32_t now) const { return !token || timedOut(now); }
  void revoke() { token = 0; sequence = 0; }
  void expire(uint32_t now) { if (timedOut(now)) revoke(); }
  bool accept(uint32_t key, uint32_t seq, uint32_t now) {
    expire(now);
    if (!token || key != token || seq <= sequence) return false;
    sequence = seq; lastCommand = now; return true;
  }
};
}
