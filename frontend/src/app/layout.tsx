import type { Metadata } from "next";
import { Bricolage_Grotesque, DM_Sans, IBM_Plex_Mono } from "next/font/google";
import "./globals.css";

const bricolage = Bricolage_Grotesque({
  variable: "--font-display",
  subsets: ["latin"],
  weight: ["500", "600", "700", "800"],
  display: "swap",
});

const dmSans = DM_Sans({
  variable: "--font-sans",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  display: "swap",
});

const ibmPlexMono = IBM_Plex_Mono({
  variable: "--font-mono",
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  display: "swap",
});

export const metadata: Metadata = {
  title: "ClipForge Studio — Local GPU Video Clipper & 9:16 Suite",
  description:
    "Platform produksi klip lokal berbasis GPU untuk streamer & kreator: Video-to-Text CUDA, Auto-Clip, Voiceover Auto-Ducking, dan Auto-Reframe 9:16 NVENC.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="id">
      <body
        className={`${bricolage.variable} ${dmSans.variable} ${ibmPlexMono.variable} font-sans antialiased min-h-screen bg-[#F5F4F0] text-[#141413] selection:bg-[#0D7A5F]/20 selection:text-[#141413]`}
      >
        {children}
      </body>
    </html>
  );
}
