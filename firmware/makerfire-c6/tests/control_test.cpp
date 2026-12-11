#include "../drive_core.h"
#include <cassert>
#include <iostream>
int main() {
  using namespace car;
  auto f = mix(100, 0, 45); assert(f.left == 45 && f.right == 45);
  auto b = mix(-100, 0, 100); assert(b.left == -100 && b.right == -100);
  auto r = mix(0, 100, 60); assert(r.left == 60 && r.right == -60);
  auto arc = mix(100, 100, 100); assert(arc.left == 100 && arc.right == 0);
  ServoConfig c; assert(pulse(0, c, false) == 1500);
  assert(pulse(100, c, false) == 1850 && pulse(100, c, true) == 1150);
  assert(pulse(-100, c, false) == 1150);
  c.leftNeutral = 1492; assert(pulse(0, c, false, true) == 1492);
  Lease l;
  assert(!l.accept(99, 1, 0));
  l.claim(99, 10); assert(l.accept(99, 1, 20));
  assert(!l.accept(99, 1, 30) && !l.accept(99, 0, 40));
  assert(l.accept(99, 3, 50)); assert(!l.accept(99, 2, 60));
  assert(!l.timedOut(499)); assert(l.timedOut(500));
  l.expire(500); assert(!l.accept(99, 4, 501));
  l.claim(100, 0xfffffff0u); assert(l.accept(100, 1, 0xfffffff0u));
  assert(!l.timedOut(0x10u)); assert(l.timedOut(0x200u));
  l.claim(101, 100); assert(l.accept(101, 2, 120));
  l.revoke(); assert(!l.accept(101, 3, 130));
  assert(l.shouldStop(130));
  l.claim(102, 200); assert(l.accept(102, 1, 201));
  assert(!l.accept(102, 2, 651)); assert(l.shouldStop(651));
  std::cout << "PASS: mixing, servo pulse, stale sequence, lease timeout, millis rollover\n";
}
