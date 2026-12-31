// Integrate a differential drive from the timeline, not frame deltas. Scrubbing,
// pausing and replaying at a different refresh rate all yield the same pose.
export function wheelPose(segments, elapsed) {
  let leftAngle = 0, rightAngle = 0, yaw = 0, lateral = 0, forward = 0;
  const radius = .0165, track = .075;
  for (const step of segments) {
    const active = Math.max(0, Math.min(step.end, elapsed) - step.start) / 1000;
    if (!active) continue;
    const left = step.left * active * Math.PI * 2;
    const right = step.right * active * Math.PI * 2;
    leftAngle += left;
    rightAngle += right;
    const delta = (right - left) * radius / track;
    const half = delta / 2;
    const travel = (left + right) * radius * .5 * (half ? Math.sin(half) / half : 1);
    lateral -= Math.sin(yaw + half) * travel;
    forward += Math.cos(yaw + half) * travel;
    yaw += delta;
  }
  return {leftAngle, rightAngle, yaw, lateral, forward};
}
