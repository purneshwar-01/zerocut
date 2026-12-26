/* Global currency localization helper (Sprint 1A).
   Detects India strictly via IANA timezone (Asia/Kolkata or Asia/Calcutta)
   with safe Global USD fallback. */

export interface PricingCopy {
  isIndia: boolean;
  currency: "INR" | "USD";
  zeroCutPrice: string;
  typicalEditorPrice: string;
  proMonthly: string;
  typicalMonthlyRange: string;
}

export function isIndiaLocale(): boolean {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return tz === "Asia/Kolkata" || tz === "Asia/Calcutta";
  } catch {
    return false;
  }
}

export function getPricingCopy(): PricingCopy {
  if (isIndiaLocale()) {
    return {
      isIndia: true,
      currency: "INR",
      zeroCutPrice: "₹0 free · ₹249/mo Pro",
      typicalEditorPrice: "₹1,600–₹7,500/mo",
      proMonthly: "₹249/mo",
      typicalMonthlyRange: "₹1,600–₹7,500 a month",
    };
  }
  return {
    isIndia: false,
    currency: "USD",
    zeroCutPrice: "$0 free · $9/mo Pro",
    typicalEditorPrice: "$19–$89/mo",
    proMonthly: "$9/mo",
    typicalMonthlyRange: "$19–$89 a month",
  };
}
