import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "ZeroCut — AI video editing, ₹0 forever",
  description:
    "ZeroCut turns raw talking videos into tight, postable cuts. Auto-removes silences, filler words and retakes, adds captions, exports MP4 + SRT — 100% in your browser, free forever, no signup, no watermark.",
  icons: { icon: "/icon.svg" },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="antialiased">{children}</body>
    </html>
  );
}
