/**
 * Normalizes any hour value cleanly into the [0, 24) range.
 */
export function normalizeHour(h: number): number {
  return ((h % 24) + 24) % 24;
}

/**
 * Returns the shortest signed hour offset from `from` to `to` within [-12, 12],
 * so midnight transitions (e.g. 22:00 -> 02:00) animate forward rather than backward.
 */
export function shortestHourDelta(from: number, to: number): number {
  let d = normalizeHour(to) - normalizeHour(from);
  if (d > 12) d -= 24;
  if (d < -12) d += 24;
  return d;
}

/**
 * Exponentially damps `current` toward `target` over frame delta `dt` (in seconds).
 * With default k = 1.85, 99% convergence takes ~2.5s regardless of framerate.
 */
export function stepHourDamp(
  current: number,
  target: number,
  dt: number,
  k = 1.85
): { hour: number; settled: boolean } {
  const normTarget = normalizeHour(target);
  const delta = shortestHourDelta(current, normTarget);
  if (Math.abs(delta) < 0.004 || dt <= 0) {
    return { hour: normTarget, settled: true };
  }
  const alpha = 1 - Math.exp(-k * Math.min(dt, 0.25));
  const next = normalizeHour(current + delta * alpha);
  const rem = Math.abs(shortestHourDelta(next, normTarget));
  if (rem < 0.004) {
    return { hour: normTarget, settled: true };
  }
  return { hour: next, settled: false };
}
