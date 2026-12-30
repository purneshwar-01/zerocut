/* Capacitor Android Native Bridge (Phase 5).
   Graceful web fallbacks everywhere; Play Store billing is shown ONLY
   when running inside the Capacitor Android native container. */

export type PlaySubscriptionSku = "zerocut_pro_monthly" | "zerocut_pro_yearly";

export interface PlayPurchaseResult {
  ok: boolean;
  sku: PlaySubscriptionSku;
  purchaseToken?: string;
  cancelled?: boolean;
  error?: string;
}

interface CapacitorLike {
  isNativePlatform?: () => boolean;
  getPlatform?: () => string;
  Plugins?: {
    ZeroCutBilling?: {
      purchaseSubscription?: (opts: { sku: PlaySubscriptionSku }) => Promise<PlayPurchaseResult>;
    };
    ZeroCutMedia?: {
      isMediaCodecAvailable?: () => Promise<{ available: boolean }>;
    };
  };
}

function getCapacitor(): CapacitorLike | null {
  if (typeof window === "undefined") return null;
  const cap = (window as unknown as { Capacitor?: CapacitorLike }).Capacitor;
  return cap ?? null;
}

/** True strictly when running inside the Capacitor Android native app. */
export function isNativeAndroid(): boolean {
  const cap = getCapacitor();
  if (!cap) return false;
  try {
    return cap.isNativePlatform?.() === true && cap.getPlatform?.() === "android";
  } catch {
    return false;
  }
}

/** Invoke Google Play Billing on Android (typed stub until Play native plugin is attached). */
export async function purchasePlaySubscription(
  sku: PlaySubscriptionSku
): Promise<PlayPurchaseResult> {
  if (!isNativeAndroid()) {
    return {
      ok: false,
      sku,
      error: "Google Play Billing is only available inside the ZeroCut Android app.",
    };
  }
  const plugin = getCapacitor()?.Plugins?.ZeroCutBilling;
  if (!plugin?.purchaseSubscription) {
    return {
      ok: false,
      sku,
      error: "Google Play Billing is activating soon on Android.",
    };
  }
  try {
    return await plugin.purchaseSubscription({ sku });
  } catch (e) {
    return {
      ok: false,
      sku,
      error: e instanceof Error ? e.message : "Purchase failed",
    };
  }
}

/** Check whether hardware MediaCodec is available natively on Android (WebCodecs fallback on web). */
export async function isNativeMediaCodecAvailable(): Promise<boolean> {
  if (!isNativeAndroid()) {
    return typeof VideoEncoder !== "undefined" && typeof AudioEncoder !== "undefined";
  }
  const plugin = getCapacitor()?.Plugins?.ZeroCutMedia;
  if (!plugin?.isMediaCodecAvailable) {
    return typeof VideoEncoder !== "undefined";
  }
  try {
    const res = await plugin.isMediaCodecAvailable();
    return res.available === true;
  } catch {
    return false;
  }
}
