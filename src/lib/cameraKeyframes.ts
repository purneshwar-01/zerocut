/* Deterministic Smooth Camera Keyframes Engine (ZeroCut V4.0A).
   Replaces jarring instant zoom jumps with eased cubic-bezier / spring choreography:
   - Gradual hook push-in (1.00x -> 1.12x over first 2.5s)
   - Subtle organic breathing drift
   - Face-anchored smooth pan (0.25s eased transition) across Virtual 3-Cam switches
   - Crisp pull-back on punchlines / emphasis beats
   Pure functions of timestamp `tSec` — 1:1 parity between preview & WebCodecs export. */

import type { CameraSegment, MotionGraphicItem } from "./types";
import { clamp01, easeInOutCubic, easeOutExpo, spring } from "./motionPhysics";

export interface CameraKeyframeState {
  scale: number;
  panX: number; // normalized fraction of frame width (-0.25..0.25)
  panY: number; // normalized fraction of frame height (-0.15..0.15)
  focusRackBlur: number; // subtle px rack-focus blur (0..4)
}

export interface CameraKeyframeOptions {
  durationSec?: number;
  cameraSegments?: CameraSegment[];
  motionGraphics?: MotionGraphicItem[];
  enableHookPush?: boolean;
  enableBreathing?: boolean;
  punchlineTimes?: number[];
}

/** Smooth cubic-bezier(0.22, 1, 0.36, 1) ease-out approximation for camera glides. */
export function easeCinemaOut(x: number): number {
  const t = clamp01(x);
  return 1 - Math.pow(1 - t, 3.4);
}

/**
 * Compute smooth camera transform state at `sourceTime`.
 * Guarantees strictly finite values and keeps scale >= 1.0 so edges never show black gaps.
 */
export function evaluateCameraKeyframe(
  sourceTime: number,
  opts: CameraKeyframeOptions = {}
): CameraKeyframeState {
  const t = Number.isFinite(sourceTime) ? Math.max(0, sourceTime) : 0;
  const enableHookPush = opts.enableHookPush !== false;
  const enableBreathing = opts.enableBreathing !== false;

  let scale = 1.0;
  let panX = 0;
  let panY = 0;
  let focusRackBlur = 0;

  // 1) Hook gradual push-in: 1.00x -> 1.12x over first 2.5s, easing gently back by 4.0s
  if (enableHookPush) {
    if (t < 2.5) {
      scale += 0.12 * easeCinemaOut(t / 2.5);
    } else if (t < 4.2) {
      scale += 0.12 * (1 - 0.55 * easeInOutCubic((t - 2.5) / 1.7));
    } else {
      scale += 0.054;
    }
  }

  // 2) Subtle organic breathing slow drift (gentle ±0.8% scale + micro sway)
  if (enableBreathing) {
    const breath = Math.sin(t * 0.85) * 0.008;
    scale += breath;
    panX += Math.sin(t * 0.42) * 0.003;
    panY += Math.cos(t * 0.35) * 0.002;
  }

  // 3) Face-anchored 0.25s eased pan/zoom blend on Virtual 3-Cam boundaries
  const segs = opts.cameraSegments;
  if (segs && segs.length > 0) {
    let idx = -1;
    for (let i = 0; i < segs.length; i++) {
      if (t >= segs[i].start && t <= segs[i].end) {
        idx = i;
        break;
      }
    }
    if (idx > 0) {
      const cur = segs[idx];
      const prev = segs[idx - 1];
      const dt = t - cur.start;
      const panDur = 0.25;
      if (dt >= 0 && dt < panDur) {
        const p = easeCinemaOut(dt / panDur);
        const dx = (cur.focusX - prev.focusX) * 0.08;
        const dy = (cur.focusY - prev.focusY) * 0.04;
        panX += (1 - p) * -dx;
        panY += (1 - p) * -dy;
        // Brief micro optical dip on switch
        scale *= 1 + (1 - p) * 0.02;
      }
    }
  }

  // 4) Crisp pull-back on punchlines / motion graphic slams
  const mgs = opts.motionGraphics ?? [];
  for (let i = 0; i < mgs.length; i++) {
    const m = mgs[i];
    const dt = t - m.start;
    if (m.kind === "viewfinder_shot" && dt >= 0 && t <= m.end) {
      // Subtle focus-rack settle in the opening 0.45s of viewfinder_shot
      const rack = 1 - easeOutExpo(dt / 0.45);
      focusRackBlur = Math.max(focusRackBlur, rack * 3.5);
      scale += 0.05 * easeCinemaOut(Math.min(1, dt / Math.max(0.5, m.end - m.start)));
    } else if (m.kind === "stamp_verdict" && dt >= 0 && dt < 0.65) {
      // Quick pull-back snap on stamp verdict hit
      const sp = spring(dt, { stiffness: 360, damping: 20, mass: 1 });
      scale = Math.max(1.0, scale - 0.045 * Math.min(1, sp) * (1 - dt / 0.65));
    }
  }

  const punchTimes = opts.punchlineTimes ?? [];
  for (let i = 0; i < punchTimes.length; i++) {
    const dt = t - punchTimes[i];
    if (dt >= 0 && dt < 0.8) {
      const env = Math.sin(clamp01(dt / 0.8) * Math.PI);
      scale = Math.max(1.0, scale - 0.035 * env);
    }
  }

  return {
    scale: Number.isFinite(scale) ? Math.max(1.0, Math.min(1.28, scale)) : 1.0,
    panX: Number.isFinite(panX) ? Math.max(-0.18, Math.min(0.18, panX)) : 0,
    panY: Number.isFinite(panY) ? Math.max(-0.12, Math.min(0.12, panY)) : 0,
    focusRackBlur: Number.isFinite(focusRackBlur) ? Math.max(0, Math.min(4, focusRackBlur)) : 0,
  };
}
