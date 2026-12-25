/* Local Brand Kit persistence (localStorage).
   Stores custom caption accent color, font weight preset, and watermark toggle. */

import type { BrandFontWeight } from "./types";

const STORAGE_KEY = "zerocut:brandkit:v1";

export interface BrandKit {
  brandAccent: string;
  brandFontWeight: BrandFontWeight;
  hideWatermark: boolean;
}

export const DEFAULT_BRAND_KIT: BrandKit = {
  brandAccent: "#ff5a1f",
  brandFontWeight: "bold",
  hideWatermark: false,
};

export const BRAND_ACCENT_SWATCHES = [
  { label: "Accent", hex: "#ff5a1f" },
  { label: "Gold", hex: "#e8a33d" },
  { label: "Keep", hex: "#43a55c" },
  { label: "Cream", hex: "#faf7ee" },
  { label: "Cut", hex: "#e5484d" },
];

export function readBrandKit(): BrandKit {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_BRAND_KIT };
    const parsed = JSON.parse(raw) as Partial<BrandKit>;
    const weight =
      parsed.brandFontWeight === "normal" ||
      parsed.brandFontWeight === "bold" ||
      parsed.brandFontWeight === "black"
        ? parsed.brandFontWeight
        : DEFAULT_BRAND_KIT.brandFontWeight;
    const accent =
      typeof parsed.brandAccent === "string" && /^#[0-9a-fA-F]{6}$/.test(parsed.brandAccent)
        ? parsed.brandAccent
        : DEFAULT_BRAND_KIT.brandAccent;
    return {
      brandAccent: accent,
      brandFontWeight: weight,
      hideWatermark: parsed.hideWatermark === true,
    };
  } catch {
    return { ...DEFAULT_BRAND_KIT };
  }
}

export function saveBrandKit(kit: BrandKit): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(kit));
  } catch {
    /* storage unavailable */
  }
}
