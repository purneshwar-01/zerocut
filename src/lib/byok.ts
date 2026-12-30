/* Optional BYOK key storage in localStorage (Advanced Settings only).
   Never sent anywhere except explicit request headers to the ZeroCut API worker. */

const STORAGE_KEY = "zerocut:byok:v1";

export interface ByokKeys {
  enabled: boolean;
  groqKey: string;
  geminiKey: string;
}

const EMPTY: ByokKeys = { enabled: false, groqKey: "", geminiKey: "" };

export function readByokKeys(): ByokKeys {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...EMPTY };
    const parsed = JSON.parse(raw) as Partial<ByokKeys>;
    return {
      enabled: parsed.enabled === true,
      groqKey: typeof parsed.groqKey === "string" ? parsed.groqKey.trim() : "",
      geminiKey: typeof parsed.geminiKey === "string" ? parsed.geminiKey.trim() : "",
    };
  } catch {
    return { ...EMPTY };
  }
}

export function saveByokKeys(keys: ByokKeys): void {
  const clean: ByokKeys = {
    enabled: keys.enabled,
    groqKey: keys.groqKey.trim(),
    geminiKey: keys.geminiKey.trim(),
  };
  try {
    if (!clean.enabled && !clean.groqKey && !clean.geminiKey) {
      localStorage.removeItem(STORAGE_KEY);
      return;
    }
    localStorage.setItem(STORAGE_KEY, JSON.stringify(clean));
  } catch {
    /* storage unavailable */
  }
}

export function clearByokKeys(): void {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    /* noop */
  }
}

/** True only when user explicitly enabled BYOK and supplied a Groq key (covers STT + Llama). */
export function hasActiveByok(keys?: ByokKeys): boolean {
  const k = keys ?? readByokKeys();
  return k.enabled && k.groqKey.length >= 10;
}
