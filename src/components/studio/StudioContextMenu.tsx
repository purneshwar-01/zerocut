/* Editorial Paper & Ink Right-Click Context Menu for Studio Canvas & Timeline (V4.2).
   Viewport-clamped, lightweight, closes cleanly on outside click or Escape. */

import { useEffect } from "react";

export interface ContextMenuItem {
  label: string;
  shortcut?: string;
  danger?: boolean;
  onSelect: () => void;
}

export default function StudioContextMenu({
  pos,
  items,
  onClose,
}: {
  pos: { x: number; y: number } | null;
  items: ContextMenuItem[];
  onClose: () => void;
}) {
  useEffect(() => {
    if (!pos) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    const onClick = () => onClose();
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onClick);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onClick);
    };
  }, [pos, onClose]);

  if (!pos || items.length === 0) return null;

  const vw = typeof window !== "undefined" ? window.innerWidth : 1280;
  const vh = typeof window !== "undefined" ? window.innerHeight : 720;
  const left = Math.min(pos.x, Math.max(8, vw - 220));
  const top = Math.min(pos.y, Math.max(8, vh - items.length * 36 - 24));

  return (
    <div
      role="menu"
      onPointerDown={(e) => e.stopPropagation()}
      onContextMenu={(e) => e.preventDefault()}
      style={{ left, top }}
      className="fixed z-50 min-w-[200px] rounded-xl bg-panel border-2 border-line p-1.5 shadow-[4px_4px_0_0_#0b0a08]"
    >
      {items.map((item) => (
        <button
          key={item.label}
          type="button"
          role="menuitem"
          onClick={() => {
            item.onSelect();
            onClose();
          }}
          className={`w-full flex items-center justify-between gap-3 px-2.5 py-2 rounded-lg text-xs font-semibold text-left transition-colors ${
            item.danger
              ? "text-cut hover:bg-cut/15"
              : "text-cream hover:bg-panel2 hover:text-accent"
          }`}
        >
          <span>{item.label}</span>
          {item.shortcut && (
            <span className="font-mono text-[10px] text-dune-400">{item.shortcut}</span>
          )}
        </button>
      ))}
    </div>
  );
}
