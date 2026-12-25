/* Low-End Hardware & Mobile OOM Guardrails (Phase 4).
   Detects device tier via navigator.deviceMemory, hardwareConcurrency,
   and mobile viewport/UA to prevent browser tab crashes and overheating. */

export type DeviceTier = "budget_mobile" | "mid" | "desktop";

export interface DeviceProfile {
  tier: DeviceTier;
  isMobile: boolean;
  memoryGb: number | null;
  cores: number;
  maxExportEdge: number; // px max dimension (e.g. 1080 on budget mobile, 1280/1920/3840 desktop)
  maxExportFps: number;
  recommendedMaxMin: number; // non-blocking tip threshold
  hardMaxMin: number; // strict local export duration guard
  allow4k: boolean;
  note: string;
}

interface NavigatorWithMemory extends Navigator {
  deviceMemory?: number;
}

export function detectDeviceProfile(isPro = false): DeviceProfile {
  if (typeof navigator === "undefined" || typeof window === "undefined") {
    return {
      tier: "desktop",
      isMobile: false,
      memoryGb: 8,
      cores: 4,
      maxExportEdge: isPro ? 3840 : 1280,
      maxExportFps: 30,
      recommendedMaxMin: 15,
      hardMaxMin: 20,
      allow4k: isPro,
      note: "",
    };
  }

  const nav = navigator as NavigatorWithMemory;
  const memoryGb = typeof nav.deviceMemory === "number" ? nav.deviceMemory : null;
  const cores = typeof nav.hardwareConcurrency === "number" ? nav.hardwareConcurrency : 4;
  const ua = navigator.userAgent || "";
  const isMobileUa = /Android|iPhone|iPad|iPod|Mobile|Opera Mini|IEMobile/i.test(ua);
  const isSmallViewport = window.innerWidth <= 900;
  const isMobile = isMobileUa || (isSmallViewport && cores <= 6);

  // Budget Mobile: <= 4GB RAM or mobile device
  if (isMobile || (memoryGb !== null && memoryGb <= 4)) {
    return {
      tier: "budget_mobile",
      isMobile,
      memoryGb,
      cores,
      maxExportEdge: 1080,
      maxExportFps: 30,
      recommendedMaxMin: 5,
      hardMaxMin: 10,
      allow4k: false,
      note: "Mobile / ≤4 GB device detected: local export capped at 1080p @ 30fps. 1–5 min clips run best; 10+ min and 4K exports are reserved for future Pro Cloud Render to prevent OOM crashes or overheating.",
    };
  }

  // Desktop / Laptop >= 8GB RAM
  if (memoryGb !== null && memoryGb >= 8) {
    return {
      tier: "desktop",
      isMobile: false,
      memoryGb,
      cores,
      maxExportEdge: isPro ? 3840 : 1920,
      maxExportFps: 30,
      recommendedMaxMin: 15,
      hardMaxMin: 20,
      allow4k: isPro,
      note: isPro
        ? "Desktop Pro ready: up to 20 min local export (4K supported)."
        : "Desktop ready: smooth local exports up to 20 min (1080p @ 30fps).",
    };
  }

  // Mid-tier (unknown memory, non-mobile, e.g. Safari desktop / Firefox)
  return {
    tier: "mid",
    isMobile: false,
    memoryGb,
    cores,
    maxExportEdge: isPro ? 1920 : 1280,
    maxExportFps: 30,
    recommendedMaxMin: 12,
    hardMaxMin: 20,
    allow4k: false,
    note: "Local export supports up to 20 min at 30fps CFR.",
  };
}

export function checkExportDurationGuard(
  durationSec: number,
  profile: DeviceProfile
): { allowed: boolean; warning: string | null } {
  const mins = durationSec / 60;
  if (mins > profile.hardMaxMin) {
    return {
      allowed: false,
      warning:
        profile.tier === "budget_mobile"
          ? `This output is ${mins.toFixed(1)} min — local export on mobile / ≤4 GB devices is capped at ${profile.hardMaxMin} min to prevent crashes. Trim it down or wait for Pro Cloud Render.`
          : `This output is ${mins.toFixed(1)} min — local browser export is capped at ${profile.hardMaxMin} min to prevent memory exhaustion. Trim into smaller parts.`,
    };
  }
  if (mins > profile.recommendedMaxMin) {
    return {
      allowed: true,
      warning: `Recommended clip length for this device is 1–${profile.recommendedMaxMin} min (current: ${mins.toFixed(1)} min). Keep this tab active during export.`,
    };
  }
  return { allowed: true, warning: null };
}
