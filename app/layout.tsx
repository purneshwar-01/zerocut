import type { Metadata } from "next";
import { Bricolage_Grotesque, Inter, JetBrains_Mono } from "next/font/google";
import "./globals.css";

const bricolage = Bricolage_Grotesque({
  subsets: ["latin"],
  variable: "--font-bricolage",
  display: "swap",
});

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

const jb = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-jb",
  display: "swap",
});

export const metadata: Metadata = {
  title: "ZeroCut — AI video editing, ₹0 forever",
  description:
    "ZeroCut turns raw talking videos into tight, postable cuts. Auto-removes silences, filler words and retakes, adds captions, exports MP4 + SRT — 100% in your browser, free forever, no signup, no watermark.",
  icons: { icon: "/icon.svg" },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${bricolage.variable} ${inter.variable} ${jb.variable}`}>
      <body className="antialiased">{children}</body>
    </html>
  );
}
