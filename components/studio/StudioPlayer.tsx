"use client";

/* Player with cut-aware playback: skips removed regions while playing,
   renders styled caption overlay, transport controls. */

import { useEffect, useRef } from "react";
import { useStudio } from "./StudioApp";
import { keepSegments, mergeCuts } from "@/lib/cuts";
import { fmtTime } from "@/lib/types";
import type { CaptionStyleName } from "@/lib/types";

export default function StudioPlayer() {
  const { s, videoRef, seek, togglePlay, setPlaying, setCurrentTime, addRegionCut } = useStudio();
  const rafRef = useRef(0);
  const lastUpdate = useRef(0);
  const stateRef = useRef(s);
  stateRef.current = s;

  // metadata
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    const onMeta = () => {
      if (v.duration && isFinite(v.duration)) {
        setCurrentTime(v.currentTime);
        const ev = new CustomEvent("zerocut:duration", { detail: v.duration });
        window.dispatchEvent(ev);
      }
    };
    v.addEventListener("loadedmetadata", onMeta);
    return () => v.removeEventListener("loadedmetadata", onMeta);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.videoUrl]);

  // cut-aware playback loop
  useEffect(() => {
    const loop = () => {
      const v = videoRef.current;
      const st = stateRef.current;
      if (v && !v.paused) {
        const t = v.currentTime;
        if (st.previewCuts && st.duration > 0) {
          const merged = mergeCuts(st.cuts);
          const inside = merged.find((c) => t >= c.start && t < c.end);
          if (inside) {
            v.currentTime = inside.end + 0.01;
          } else {
            const keeps = keepSegments(st.cuts, st.duration);
            const k = keeps.find((kk) => t >= kk.start && t < kk.end);
            if (!k && keeps.length > 0 && t > (keeps[0]?.start ?? 0)) {
              // fell past end of last kept region -> jump to next keep or end
              const next = keeps.find((kk) => kk.start > t);
              if (next) v.currentTime = next.start;
              else {
                v.pause();
                v.currentTime = keeps[keeps.length - 1]?.end ?? st.duration;
              }
            }
          }
        }
        const now = performance.now();
        if (now - lastUpdate.current > 40) {
          lastUpdate.current = now;
          setCurrentTime(v.currentTime);
        }
      }
      rafRef.current = requestAnimationFrame(loop);
    };
    rafRef.current = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(rafRef.current);
  }, [setCurrentTime, videoRef]);

  const activeCue = s.captionsOn ? s.captions.find((c) => s.currentTime >= c.start && s.currentTime < c.end) : undefined;
  const kept = keepSegments(s.cuts, s.duration);
  const outputTime = (() => {
    let acc = 0;
    for (const k of kept) {
      if (k.end <= s.currentTime) acc += k.end - k.start;
      else if (k.start < s.currentTime) acc += s.currentTime - k.start;
      else break;
    }
    return acc;
  })();
  const outputTotal = kept.reduce((a, k) => a + (k.end - k.start), 0);

  // jump prev/next cut boundary
  const jump = (dir: 1 | -1) => {
    const merged = mergeCuts(s.cuts);
    const t = videoRef.current?.currentTime ?? 0;
    if (dir === 1) {
      const c = merged.find((c) => c.start > t + 0.05);
      if (c) seek(c.start);
    } else {
      const c = [...merged].reverse().find((c) => c.end < t - 0.05);
      if (c) seek(c.start);
    }
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-black/40 min-w-0">
      <div className="flex-1 min-h-0 relative flex items-center justify-center bg-black">
        <video
          ref={videoRef}
          src={s.videoUrl ?? undefined}
          className="max-h-full max-w-full"
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onClick={togglePlay}
          playsInline
        />
        {activeCue && <CaptionOverlay cue={activeCue} style={s.settings.captionStyle} pos={s.settings.captionPos} sizePct={s.settings.captionSize} />}
      </div>
      <div className="shrink-0 h-14 flex items-center gap-2 px-3 border-t border-line bg-panel">
        <button onClick={togglePlay} className="w-9 h-9 rounded-full bg-white text-black font-bold hover:scale-105 transition-transform" title="Play/Pause (Space)">
          {s.playing ? "⏸" : "▶"}
        </button>
        <button onClick={() => jump(-1)} className="chip rounded-lg px-2.5 py-1.5 text-xs" title="Previous cut">
          ⏮ cut
        </button>
        <button onClick={() => jump(1)} className="chip rounded-lg px-2.5 py-1.5 text-xs" title="Next cut">
          cut ⏭
        </button>
        <span className="text-xs text-zinc-400 font-mono ml-1" title="source time">
          {fmtTime(s.currentTime, true)}
        </span>
        {s.previewCuts && (
          <span className="text-xs text-accent font-mono" title="output time with cuts applied">
            → out {fmtTime(outputTime, true)} / {fmtTime(outputTotal)}
          </span>
        )}
        <div className="flex-1" />
        <span className="hidden md:inline text-[11px] text-zinc-600">
          Space play · ←→ seek · Shift+←→ fine · C preview · D jump cut · Z undo · drag on timeline to cut
        </span>
      </div>
    </div>
  );
}

function CaptionOverlay({
  cue,
  style,
  pos,
  sizePct,
}: {
  cue: { text: string };
  style: CaptionStyleName;
  pos: "bottom" | "center" | "top";
  sizePct: number;
}) {
  const base = "absolute left-1/2 -translate-x-1/2 max-w-[86%] text-center pointer-events-none whitespace-pre-wrap";
  const posCls = pos === "bottom" ? "bottom-[6%]" : pos === "center" ? "top-1/2 -translate-y-1/2" : "top-[8%]";
  const fontSize = `calc(${sizePct} * 1vh * 0.55)`; // relative to player height
  const styles: Record<CaptionStyleName, React.CSSProperties> = {
    clean: {
      fontSize,
      fontWeight: 700,
      color: "#fff",
      background: "rgba(10,10,16,0.72)",
      padding: "0.35em 0.7em",
      borderRadius: "0.5em",
      lineHeight: 1.25,
    },
    karaoke: {
      fontSize,
      fontWeight: 800,
      color: "#fff",
      background: "linear-gradient(90deg, #7c5cff, #22d3ee)",
      padding: "0.3em 0.8em",
      borderRadius: "999px",
      lineHeight: 1.2,
    },
    pop: {
      fontSize,
      fontWeight: 900,
      color: "#fff",
      textTransform: "uppercase",
      textShadow: "0 0 6px rgba(0,0,0,0.9), 0 2px 0 #000, -2px 0 0 #7c5cff, 2px 0 0 #22d3ee",
      lineHeight: 1.15,
    },
    minimal: {
      fontSize,
      fontWeight: 600,
      color: "#fff",
      textShadow: "0 1px 3px rgba(0,0,0,0.95)",
      lineHeight: 1.3,
    },
  };
  return (
    <div className={`${base} ${posCls}`} style={styles[style]}>
      {cue.text}
    </div>
  );
}
