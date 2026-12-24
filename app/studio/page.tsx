import type { Metadata } from "next";
import StudioApp from "@/components/studio/StudioApp";

export const metadata: Metadata = {
  title: "ZeroCut Studio — free AI video editor",
  description: "Auto-cut silences, filler words and retakes. Free, private, browser-based.",
};

export default function StudioPage() {
  return <StudioApp />;
}
