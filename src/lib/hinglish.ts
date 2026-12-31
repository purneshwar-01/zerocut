/* Deterministic zero-Devanagari Romanized Hinglish transliterator (ZeroCut V5.1).
   Guarantees 0 Devanagari characters (/[\u0900-\u097F]/) in Hinglish mode while
   preserving English/Latin tokens (e.g. "Epicron", "AI", "SaaS") verbatim. */

export const DEVANAGARI_RE = /[\u0900-\u097F]/;

const WORD_MAP: Record<string, string> = {
  "बताइये": "bataiye",
  "बताइए": "bataiye",
  "बताओ": "batao",
  "कि": "ki",
  "आप": "aap",
  "आपका": "aapka",
  "आपकी": "aapki",
  "आपके": "aapke",
  "कौन": "kaun",
  "है": "hain",
  "हैं": "hain",
  "हूँ": "hoon",
  "हूं": "hoon",
  "हो": "ho",
  "था": "tha",
  "थे": "the",
  "थी": "thi",
  "और": "aur",
  "पूछना": "poochna",
  "पूछ": "pooch",
  "जैसे": "jaise",
  "एक": "ek",
  "मैं": "main",
  "मैंने": "maine",
  "मेरा": "mera",
  "मेरी": "meri",
  "मेरे": "mere",
  "हम": "hum",
  "हमारा": "humara",
  "हमारी": "humari",
  "हमारे": "humare",
  "यह": "yeh",
  "ये": "ye",
  "वह": "woh",
  "वो": "wo",
  "क्या": "kya",
  "क्यों": "kyun",
  "क्योंकि": "kyunki",
  "कैसे": "kaise",
  "कब": "kab",
  "कहाँ": "kahan",
  "कहां": "kahan",
  "नहीं": "nahi",
  "नही": "nahi",
  "तो": "toh",
  "भी": "bhi",
  "ही": "hi",
  "से": "se",
  "में": "mein",
  "मे": "me",
  "पर": "par",
  "को": "ko",
  "का": "ka",
  "की": "ki",
  "के": "ke",
  "ने": "ne",
  "करना": "karna",
  "करते": "karte",
  "करता": "karta",
  "करती": "karti",
  "कर": "kar",
  "किया": "kiya",
  "हुआ": "hua",
  "हुई": "hui",
  "हुए": "hue",
  "होता": "hota",
  "होती": "hoti",
  "होते": "hote",
  "होगा": "hoga",
  "रहा": "raha",
  "रही": "rahi",
  "रहे": "rahe",
  "गया": "gaya",
  "गई": "gayi",
  "गये": "gaye",
  "बहुत": "bahut",
  "अगर": "agar",
  "लेकिन": "lekin",
  "मगर": "magar",
  "अब": "ab",
  "जब": "jab",
  "तब": "tab",
  "सब": "sab",
  "सभी": "sabhi",
  "कुछ": "kuch",
  "जो": "jo",
  "इस": "is",
  "उस": "us",
  "इसके": "iske",
  "उसके": "uske",
  "अपना": "apna",
  "अपनी": "apni",
  "अपने": "apne",
  "साथ": "saath",
  "लिए": "liye",
  "वाला": "wala",
  "वाली": "wali",
  "वाले": "wale",
  "बात": "baat",
  "लोग": "log",
  "लोगों": "logon",
  "समय": "samay",
  "काम": "kaam",
  "साल": "saal",
  "आज": "aaj",
  "कल": "kal",
  "यहाँ": "yahan",
  "वहाँ": "wahan",
  "चाहिए": "chahiye",
  "सकता": "sakta",
  "सकते": "sakte",
  "सकती": "sakti",
  "मिल": "mil",
  "रहा है": "raha hai",
  "अच्छा": "accha",
  "बड़ा": "bada",
  "छोटा": "chhota",
  "पहला": "pehle",
  "पहले": "pehle",
  "बाद": "baad",
  "फिर": "phir",
  "मतलब": "matlab",
  "कंपनी": "company",
  "शुरू": "shuru",
  "बनाया": "banaya",
  "बनाते": "banate",
  "देखो": "dekho",
  "सुनो": "suno",
};

const INDEP_VOWELS: Record<string, string> = {
  "अ": "a", "आ": "aa", "इ": "i", "ई": "ee", "उ": "u", "ऊ": "oo",
  "ऋ": "ri", "ए": "e", "ऐ": "ai", "ओ": "o", "औ": "au", "ऑ": "o", "ऍ": "e",
};

const MATRAS: Record<string, string> = {
  "ा": "a", "ि": "i", "ी": "i", "ु": "u", "ू": "u",
  "ृ": "ri", "े": "e", "ै": "ai", "ो": "o", "ौ": "au", "ॉ": "o", "ॅ": "e",
};

const CONSONANTS: Record<string, string> = {
  "क": "k", "ख": "kh", "ग": "g", "घ": "gh", "ङ": "ng",
  "च": "ch", "छ": "chh", "ज": "j", "झ": "jh", "ञ": "ny",
  "ट": "t", "ठ": "th", "ड": "d", "ढ": "dh", "ण": "n",
  "त": "t", "थ": "th", "द": "d", "ध": "dh", "न": "n",
  "प": "p", "फ": "ph", "ब": "b", "भ": "bh", "म": "m",
  "य": "y", "र": "r", "ल": "l", "व": "v", "श": "sh",
  "ष": "sh", "स": "s", "ह": "h", "ळ": "l",
  "क़": "q", "ख़": "kh", "ग़": "gh", "ज़": "z", "ड़": "d", "ढ़": "dh", "फ़": "f",
};

const DIGITS: Record<string, string> = {
  "०": "0", "१": "1", "२": "2", "३": "3", "४": "4",
  "५": "5", "६": "6", "७": "7", "८": "8", "९": "9",
};

function transliterateSyllables(word: string): string {
  let out = "";
  const chars = Array.from(word);
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    const next = chars[i + 1] ?? "";
    const pair = ch + next;
    if (next === "़" && CONSONANTS[pair]) {
      i++;
      const after = chars[i + 1] ?? "";
      out += CONSONANTS[pair];
      if (after === "्") { i++; }
      else if (MATRAS[after]) { out += MATRAS[after]; i++; }
      else if (after && DEVANAGARI_RE.test(after) && after !== "।" && after !== "॥") { out += "a"; }
      continue;
    }
    if (CONSONANTS[ch]) {
      out += CONSONANTS[ch];
      if (next === "्") {
        i++; // virama suppresses inherent schwa
      } else if (MATRAS[next]) {
        out += MATRAS[next];
        i++;
      } else if (next === "ं" || next === "ँ") {
        out += "an";
        i++;
      } else if (next && DEVANAGARI_RE.test(next) && next !== "।" && next !== "॥") {
        out += "a";
      }
      continue;
    }
    if (INDEP_VOWELS[ch]) { out += INDEP_VOWELS[ch]; continue; }
    if (MATRAS[ch]) { out += MATRAS[ch]; continue; }
    if (ch === "ं" || ch === "ँ") { out += "n"; continue; }
    if (ch === "ः") { out += "h"; continue; }
    if (ch === "्" || ch === "़") continue;
    if (ch === "।" || ch === "॥") { out += "."; continue; }
    if (DIGITS[ch]) { out += DIGITS[ch]; continue; }
    if (!DEVANAGARI_RE.test(ch)) out += ch;
  }
  return out;
}

/** Deterministically transliterate any Devanagari tokens inside `text` to Roman Hinglish. */
export function transliterateDevanagariToHinglish(text: string): string {
  if (!text || !DEVANAGARI_RE.test(text)) return text;
  const converted = text.replace(/[\u0900-\u097F]+/g, (tok) => {
    const exact = WORD_MAP[tok];
    if (exact) return exact;
    return transliterateSyllables(tok);
  });
  // Hard safety guarantee: strip any stray combining mark in U+0900..U+097F
  return converted.replace(/[\u0900-\u097F]/g, "").replace(/\s{2,}/g, " ").trim();
}

export function enforceHinglishWords<T extends { word: string }>(words: T[]): T[] {
  let changed = false;
  const out = words.map((w) => {
    if (!DEVANAGARI_RE.test(w.word)) return w;
    changed = true;
    const roman = transliterateDevanagariToHinglish(w.word);
    return { ...w, word: roman || w.word.replace(/[\u0900-\u097F]/g, "") };
  });
  return changed ? out.filter((w) => w.word.length > 0) : words;
}
