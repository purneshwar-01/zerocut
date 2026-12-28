/* Pure deterministic frame(t) motion math for ZeroCut captions & motion graphics.
   All animations are strictly pure functions of (t, start, end) so live preview
   and WebCodecs MP4 export produce 1:1 identical frames. */

export function clamp01(v: number): number {
  if (!isFinite(v)) return 0;
  return Math.max(0, Math.min(1, v));
}

export function easeOutCubic(x: number): number {
  const t = clamp01(x);
  return 1 - Math.pow(1 - t, 3);
}

export function easeOutExpo(x: number): number {
  const t = clamp01(x);
  return t >= 1 ? 1 : 1 - Math.pow(2, -10 * t);
}

export function easeOutBack(x: number, overshoot = 1.35): number {
  const t = clamp01(x);
  const c1 = overshoot;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
}

/** Smooth damped spring entrance in [0..~1.05] settling cleanly at 1.0. */
export function springIn(elapsed: number, duration = 0.36): number {
  if (elapsed <= 0) return 0;
  const t = clamp01(elapsed / Math.max(0.06, duration));
  if (t >= 1) return 1;
  // Critically-underdamped spring response
  const decay = Math.exp(-5.4 * t);
  return 1 - decay * Math.cos(Math.PI * 2.1 * t);
}

/** Smooth exit fade/scale multiplier during the final `duration` seconds. */
export function fadeOutTail(remaining: number, duration = 0.22): number {
  if (remaining <= 0) return 0;
  if (remaining >= duration) return 1;
  return easeOutCubic(remaining / Math.max(0.05, duration));
}

/** Staggered entrance progress for dot grids, numbered steps, and stacked items. */
export function staggerProgress(
  elapsed: number,
  index: number,
  step = 0.032,
  itemDuration = 0.24
): number {
  const local = elapsed - index * step;
  if (local <= 0) return 0;
  return easeOutBack(local / Math.max(0.06, itemDuration), 1.18);
}

/**
 * Format an animated numeric stat smoothly without width jitter.
 * Keeps currency/tight scale symbols attached ("13M", "$50K", "99%", "10x"),
 * while ALWAYS adding a space before word suffixes ("15 Years", "100 People").
 */
export function formatAnimatedStat(
  fromValue: number,
  toValue: number,
  progress: number,
  unit = ""
): string {
  const p = clamp01(progress);
  const current = fromValue + (toValue - fromValue) * easeOutExpo(p);
  const isFloat = !Number.isInteger(toValue) && Math.abs(toValue) < 100;
  const numStr = isFloat
    ? current.toFixed(1)
    : Math.round(current).toLocaleString("en-US");

  const u = unit.trim();
  if (!u) return numStr;
  if (u === "₹" || u === "$" || u === "€" || u === "£") {
    return `${u}${numStr}`;
  }
  // Single-letter multipliers (K, M, B, x) & punctuation symbols (%, +, °) stay tight
  if (/^[%°+]$/.test(u) || /^[kmbx]$/i.test(u)) {
    return `${numStr}${u}`;
  }
  // Word suffixes starting with a letter ALWAYS get a clean space ("15 Years", "100 People")
  if (/^[a-zA-Z]/.test(u)) {
    return `${numStr} ${u}`;
  }
  return `${numStr}${u}`;
}
