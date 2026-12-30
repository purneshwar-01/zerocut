/* Stage 1 (Director Brief) & Stage 2 (Live AI Director Progress).
   Fits comfortably inside locked 100vh Studio viewport using strict Paper & Ink tokens. */

import { useEffect, useRef, useState } from "react";
import { useStudio } from "./StudioApp";
import type { CaptionLanguage, DirectorVibe } from "@/lib/types";
import { fmtTime } from "@/lib/types";
import { hasActiveByok } from "@/lib/byok";
import { useAuth } from "@/lib/auth";

const CAPTION_LANGUAGES: Array<{ id: CaptionLanguage; label: string; hint?: string }> = [
  { id: "auto", label: "Auto", hint: "same as speech" },
  { id: "en", label: "English" },
  { id: "hinglish", label: "Hinglish" },
  { id: "hi", label: "Hindi" },
];

const VIBES: Array<{ id: DirectorVibe; label: string }> = [
  { id: "snappy", label: "Snappy" },
  { id: "clean", label: "Clean" },
  { id: "cinematic", label: "Cinematic" },
  { id: "calm", label: "Calm" },
];

const AUTO_APPLY_ITEMS: Array<{
  key: "cuts" | "captions" | "zooms" | "audio" | "broll";
  label: string;
}> = [
  { key: "cuts", label: "Cuts & Retakes" },
  { key: "captions", label: "Captions" },
  { key: "zooms", label: "Smart Zooms" },
  { key: "audio", label: "Audio Polish" },
  { key: "broll", label: "Auto B-Roll" },
];

const STAGE2_LABELS = [
  "Scanning audio energy & visual frames",
  "Transcribing speech",
  "Directing cuts, captions & zooms",
  "Building your edited timeline",
] as const;

export default function DirectorBrief() {
  const {
    s,
    setDirectorConfig,
    runDirectorAutoEdit,
    skipDirectorToStudio,
    changeVideoToUpload,
    openUpgrade,
  } = useStudio();
  const { plan, signInWithGoogle } = useAuth();
  const byokActive = hasActiveByok();

  const { directorConfig, telemetry, telemetryLoading, directorProgress } = s;
  const isDirecting = s.studioStage === "directing";
  const hasError = Boolean(directorProgress.error);
  const [elapsedSec, setElapsedSec] = useState(0);
  const feedEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isDirecting || hasError) {
      setElapsedSec(0);
      return;
    }
    const start = Date.now();
    const timer = window.setInterval(() => {
      const sec = Math.floor((Date.now() - start) / 1000);
      setElapsedSec(sec);
    }, 1000);
    return () => {
      clearInterval(timer);
    };
  }, [isDirecting, hasError]);

  useEffect(() => {
    if (isDirecting) {
      feedEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
    }
  }, [isDirecting, directorProgress.feed.length]);

  const langLabel =
    CAPTION_LANGUAGES.find((l) => l.id === directorConfig.captionLanguage)?.label ?? "Auto";

  const isLifetime = plan?.plan === "lifetime" || plan?.isLifetime === true;
  const creditsLeft = typeof plan?.credits === "number" ? plan.credits : null;
  const outOfCredits = !isLifetime && !byokActive && creditsLeft !== null && creditsLeft <= 0;
  const creditHint = isLifetime
    ? "Lifetime · Unlimited"
    : byokActive
      ? "BYOK active · 0 credits used"
      : creditsLeft !== null
        ? creditsLeft <= 0
          ? "0 free edits left"
          : `1 credit per AI edit · ${creditsLeft} left`
        : "1 credit per AI edit · 1 free on sign-in";

  const handleAutoEditClick = () => {
    if (outOfCredits) {
      openUpgrade("You've used your free AI edit. Upgrade to continue auto-editing.");
      return;
    }
    void runDirectorAutoEdit();
  };

  if (isDirecting) {
    return (
      <div className="flex-1 min-h-0 flex items-center justify-center p-4 lg:p-6 overflow-y-auto bg-ink">
        <style>{`@keyframes zc-dir-slide { 0% { transform: translateX(-100%); } 100% { transform: translateX(260%); } }`}</style>
        <div className="max-w-xl w-full bg-panel border-2 border-line rounded-2xl p-6 lg:p-8 shadow-[6px_6px_0_0_#0b0a08]">
          <div className="flex items-center justify-between gap-3 mb-6">
            <div>
              <div className="font-mono text-[10px] font-bold uppercase tracking-[0.22em] text-accent mb-1">
                AI Director
              </div>
              <h1 className="font-display font-extrabold text-xl lg:text-2xl text-cream tracking-tight">
                {hasError ? "Couldn't finish auto-edit" : "Directing your cut"}
              </h1>
            </div>
            <span className="chip rounded-full px-3 py-1 font-mono text-[10px] font-bold uppercase tracking-wider text-dune-300 shrink-0">
              {directorConfig.vibe} · {langLabel}
            </span>
          </div>

          {/* Vertical step timeline — NO fake progress percentages */}
          <ol className="relative space-y-5">
            {STAGE2_LABELS.map((label, idx) => {
              const st = directorProgress.steps[idx];
              const isLast = idx === STAGE2_LABELS.length - 1;
              return (
                <li key={label} className="relative flex items-start gap-3.5">
                  {!isLast && (
                    <span
                      className={`absolute left-[11px] top-7 bottom-[-16px] w-[2px] ${
                        st.status === "done" ? "bg-keep/60" : "bg-line"
                      }`}
                      aria-hidden="true"
                    />
                  )}
                  <span
                    className={`mt-0.5 w-6 h-6 rounded-full border-2 grid place-items-center shrink-0 transition-colors ${
                      st.status === "done"
                        ? "bg-keep border-keep text-ink"
                        : st.status === "active"
                          ? "bg-accent/20 border-accent"
                          : st.status === "error"
                            ? "bg-cut/20 border-cut text-cut"
                            : "bg-panel2 border-line"
                    }`}
                    aria-hidden="true"
                  >
                    {st.status === "done" && (
                      <svg viewBox="0 0 16 16" className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M3 8.5l3 3 7-7" />
                      </svg>
                    )}
                    {st.status === "active" && (
                      <span className="w-2.5 h-2.5 rounded-full bg-accent animate-pulse" />
                    )}
                    {st.status === "error" && (
                      <span className="text-[11px] font-bold leading-none">!</span>
                    )}
                  </span>

                  <div className="min-w-0 flex-1 pt-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`text-sm font-semibold ${
                          st.status === "pending"
                            ? "text-dune-500"
                            : st.status === "error"
                              ? "text-cut"
                              : "text-cream"
                        }`}
                      >
                        {label}
                      </span>
                      {idx === 1 && (
                        <span className="rounded px-1.5 py-0.5 bg-panel2 border border-line font-mono text-[10px] text-dune-300">
                          {langLabel}
                        </span>
                      )}
                    </div>
                    {st.detail && (
                      <p
                        className={`text-xs font-mono mt-1 ${
                          st.status === "done"
                            ? "text-keep"
                            : st.status === "error"
                              ? "text-cut/90"
                              : "text-dune-400"
                        }`}
                      >
                        {st.detail}
                      </p>
                    )}
                    {st.status === "active" && !hasError && (
                      <div className="mt-2.5 space-y-1.5">
                        <div className="relative h-1.5 w-full rounded-full bg-panel2 border border-line overflow-hidden">
                          <div
                            className="absolute inset-y-0 left-0 w-[38%] rounded-full bg-accent"
                            style={{ animation: "zc-dir-slide 1.6s ease-in-out infinite" }}
                          />
                        </div>
                        <div className="flex items-center justify-between gap-2 text-[11px] font-mono text-dune-400">
                          <span className="truncate">{directorProgress.activeSubStatus || st.detail || "Working…"}</span>
                          <span className="tabular-nums text-accent font-bold shrink-0">{elapsedSec}s</span>
                        </div>
                      </div>
                    )}
                  </div>
                </li>
              );
            })}
          </ol>

          {/* Live Director Counters Chip Row */}
          <div className="mt-5 pt-4 border-t border-line flex flex-wrap gap-1.5">
            {(
              [
                ["Cuts", directorProgress.counts.cuts, "text-cut border-cut/40"],
                ["Motion", directorProgress.counts.motion, "text-accent border-accent/40"],
                ["B-Roll", directorProgress.counts.broll, "text-gold border-gold/40"],
                ["Effects", directorProgress.counts.effects, "text-cream border-line"],
                ["Cam", directorProgress.counts.cam, "text-keep border-keep/40"],
              ] as const
            ).map(([label, val, cls]) => (
              <span
                key={label}
                className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 bg-ink border font-mono text-[10px] font-bold tabular-nums ${cls}`}
              >
                <span className="text-dune-400 font-normal">{label}</span>
                <span>{val}</span>
              </span>
            ))}
          </div>

          {/* Scrollable Live Real-Time Activity Feed */}
          {directorProgress.feed.length > 0 && (
            <div
              className="mt-3 max-h-40 overflow-y-auto rounded-xl bg-ink border border-line p-2.5 space-y-1 font-mono text-[10px]"
              role="log"
              aria-live="polite"
              aria-label="Live AI Director activity feed"
            >
              {directorProgress.feed.map((ev) => (
                <div key={ev.id} className="flex items-start gap-2 leading-snug">
                  <span className="text-dune-500 tabular-nums shrink-0">{ev.time}</span>
                  <span
                    className={
                      ev.tone === "done"
                        ? "text-keep"
                        : ev.tone === "accent"
                          ? "text-accent"
                          : ev.tone === "warn"
                            ? "text-gold"
                            : "text-dune-200"
                    }
                  >
                    {ev.message}
                  </span>
                </div>
              ))}
              <div ref={feedEndRef} />
            </div>
          )}

          {hasError && (
            <div className="mt-6 rounded-xl border-2 border-cut/60 bg-cut/10 p-4">
              <p className="text-xs text-cream leading-relaxed mb-3">{directorProgress.error}</p>
              <div className="flex flex-wrap gap-2.5">
                <button
                  type="button"
                  onClick={() => void runDirectorAutoEdit()}
                  className="btn-accent rounded-xl px-4 py-2 text-xs border-2 border-ink"
                >
                  Retry Auto-Edit
                </button>
                <button
                  type="button"
                  onClick={skipDirectorToStudio}
                  className="chip rounded-xl px-4 py-2 text-xs font-semibold hover:border-accent"
                >
                  Open in Manual Studio
                </button>
                {/session|sign in|expired|unauthoriz/i.test(directorProgress.error ?? "") && (
                  <button
                    type="button"
                    onClick={() => void signInWithGoogle("/studio")}
                    className="rounded-xl px-4 py-2 text-xs font-bold bg-cream text-ink border-2 border-ink hover:bg-accent transition-colors"
                  >
                    Sign in again
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  // Stage 1: Clean 2-column Director Brief card (fits inside 100vh without scrolling on desktop)
  const displayDur = telemetry?.duration || s.duration || 0;
  const frameCount = telemetry?.contactSheetBase64 ? 6 : 0;

  return (
    <div className="flex-1 min-h-0 flex items-center justify-center p-4 lg:p-6 overflow-y-auto bg-ink">
      <div className="max-w-4xl w-full bg-panel border-2 border-line rounded-2xl p-5 lg:p-7 shadow-[6px_6px_0_0_#0b0a08]">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-start">
          {/* Left Column: Preview thumbnail + file metadata + Change video */}
          <div className="md:col-span-5 flex flex-col gap-3">
            <div className="relative aspect-video w-full rounded-xl overflow-hidden bg-ink border-2 border-line flex items-center justify-center">
              {telemetry?.thumbnailDataUrl ? (
                <img
                  src={telemetry.thumbnailDataUrl}
                  alt={s.file?.name ?? "Video preview"}
                  className="w-full h-full object-contain bg-ink"
                />
              ) : (
                <div className="w-full h-full flex flex-col items-center justify-center gap-2 bg-panel2 animate-pulse">
                  <span className="w-8 h-8 rounded-full border-2 border-line border-t-accent animate-spin" />
                  <span className="font-mono text-[10px] text-dune-400">
                    {telemetryLoading ? "Scanning clip…" : "Preparing preview…"}
                  </span>
                </div>
              )}
              {displayDur > 0 && (
                <span className="absolute bottom-2 right-2 px-2 py-0.5 rounded bg-ink/90 border border-line font-mono text-[11px] font-bold text-cream tabular-nums">
                  {fmtTime(displayDur)}
                </span>
              )}
            </div>

            <div className="min-w-0">
              <div className="text-sm font-bold text-cream truncate" title={s.file?.name}>
                {s.file?.name ?? s.name}
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] font-mono text-dune-400">
                {outOfCredits ? (
                  <span className="text-gold">Clip ready · Manual editor available</span>
                ) : telemetryLoading ? (
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-accent animate-pulse" />
                    Scanning audio &amp; frames…
                  </span>
                ) : telemetry ? (
                  <span>
                    {telemetry.silenceGaps.length} pauses · {telemetry.energyPeaks.length} peaks · {frameCount} frames
                  </span>
                ) : (
                  <span>Ready to direct</span>
                )}
              </div>
            </div>

            <button
              type="button"
              onClick={changeVideoToUpload}
              className="self-start text-xs font-semibold text-dune-400 hover:text-cream underline underline-offset-4 transition-colors"
            >
              Change video
            </button>
          </div>

          {/* Right Column: Language, Vibe, Auto-Apply, Primary CTA */}
          <div className="md:col-span-7 flex flex-col gap-5">
            <div>
              <div className="font-mono text-[10px] font-bold uppercase tracking-[0.22em] text-accent mb-1">
                Director Brief
              </div>
              <h1 className="font-display font-extrabold text-2xl text-cream tracking-tight leading-tight">
                How should ZeroCut edit this?
              </h1>
            </div>

            {/* Caption Language */}
            <div>
              <div className="font-mono text-[10px] font-bold uppercase tracking-widest text-dune-400 mb-2">
                Caption language
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2" role="radiogroup" aria-label="Caption language">
                {CAPTION_LANGUAGES.map((lang) => {
                  const selected = directorConfig.captionLanguage === lang.id;
                  return (
                    <button
                      key={lang.id}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      title={lang.hint ?? lang.label}
                      onClick={() => setDirectorConfig({ captionLanguage: lang.id })}
                      className={`rounded-xl px-2.5 py-2 border-2 text-center transition-colors ${
                        selected
                          ? "bg-cream text-ink border-cream font-bold"
                          : "bg-panel2 text-dune-300 border-line hover:border-dune-500 hover:text-cream"
                      }`}
                    >
                      <div className="text-xs font-bold leading-tight">{lang.label}</div>
                      {lang.hint && (
                        <div className={`text-[9px] font-mono mt-0.5 leading-tight ${selected ? "text-ink/70" : "text-dune-500"}`}>
                          {lang.hint}
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Edit Vibe */}
            <div>
              <div className="font-mono text-[10px] font-bold uppercase tracking-widest text-dune-400 mb-2">
                Edit vibe
              </div>
              <div className="grid grid-cols-4 gap-2" role="radiogroup" aria-label="Edit vibe">
                {VIBES.map((v) => {
                  const selected = directorConfig.vibe === v.id;
                  return (
                    <button
                      key={v.id}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      onClick={() => setDirectorConfig({ vibe: v.id })}
                      className={`rounded-xl px-2 py-2 border-2 text-xs font-bold transition-colors ${
                        selected
                          ? "bg-accent text-ink border-accent"
                          : "bg-panel2 text-dune-300 border-line hover:border-dune-500 hover:text-cream"
                      }`}
                    >
                      {v.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Auto-Apply Toggles */}
            <div>
              <div className="font-mono text-[10px] font-bold uppercase tracking-widest text-dune-400 mb-2">
                Auto-apply
              </div>
              <div className="flex flex-wrap gap-2">
                {AUTO_APPLY_ITEMS.map((item) => {
                  const active = directorConfig.autoApply[item.key];
                  return (
                    <button
                      key={item.key}
                      type="button"
                      aria-pressed={active}
                      onClick={() =>
                        setDirectorConfig({
                          autoApply: {
                            ...directorConfig.autoApply,
                            [item.key]: !active,
                          },
                        })
                      }
                      className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold border transition-colors ${
                        active
                          ? "bg-keep/15 text-keep border-keep/60"
                          : "bg-panel2 text-dune-500 border-line hover:text-dune-300"
                      }`}
                    >
                      <span className="text-[11px] leading-none">{active ? "✓" : "+"}</span>
                      {item.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Primary CTA + Secondary Skip */}
            <div className="pt-1 flex flex-col items-center gap-2.5">
              <button
                type="button"
                onClick={handleAutoEditClick}
                className="w-full rounded-xl bg-accent text-ink border-2 border-ink font-display font-extrabold text-sm py-3.5 shadow-[4px_4px_0_0_#0b0a08] hover:translate-y-[-1px] active:translate-y-[1px] transition-transform flex items-center justify-center gap-2"
              >
                <span aria-hidden="true">✦</span>
                {outOfCredits ? "Upgrade to Auto-Edit" : "Auto-Edit Video"}
              </button>
              <div className="w-full flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <span className={`font-mono ${isLifetime ? "text-keep font-bold" : outOfCredits ? "text-gold font-bold" : "text-dune-500"}`}>
                  {creditHint}
                </span>
                <button
                  type="button"
                  onClick={skipDirectorToStudio}
                  className="text-dune-300 hover:text-cream font-semibold transition-colors"
                >
                  Skip AI &amp; edit manually →
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
