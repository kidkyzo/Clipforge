import type {
  EnhancePreset,
  FrameBorder,
  HookStyle,
  LayoutMode,
  MarqueeStyle,
  ReframeConfig,
  SubtitleStyle,
  TextWatermarkMode,
} from "./types";

export interface SubtitleStyleMeta {
  id: SubtitleStyle;
  label: string;
  tag?: string;
  bg: string;
  textColor: string;
  highlightColor: string;
  sampleBase: string;
  sampleHot: string;
  italic?: boolean;
  serif?: boolean;
  isTorn?: boolean;
  isGlitch?: boolean;
  isPolaroid?: boolean;
  isBracket?: boolean;
  isPill?: boolean;
  isBox?: boolean;
}

export const SUBTITLE_STYLES: SubtitleStyleMeta[] = [
  {
    id: "lime_box",
    label: "Lime Box",
    tag: "Viral",
    bg: "#121412",
    textColor: "#FFFFFF",
    highlightColor: "#B8FF00",
    sampleBase: "GILA",
    sampleHot: "CLUTCH!",
    isBox: true,
  },
  {
    id: "kertas_sobek",
    label: "Kertas Sobek",
    tag: "Hits",
    bg: "#F8F4E8",
    textColor: "#141413",
    highlightColor: "#E11D48",
    sampleBase: "AUTO",
    sampleHot: "VIRAL",
    isTorn: true,
  },
  {
    id: "viral_yellow",
    label: "Viral Kuning",
    bg: "#1F2024",
    textColor: "#FFFFFF",
    highlightColor: "#FFE500",
    sampleBase: "MOMEN",
    sampleHot: "EPIC",
  },
  {
    id: "glitch",
    label: "Glitch RGB",
    tag: "Hype",
    bg: "#0D0D12",
    textColor: "#FFFFFF",
    highlightColor: "#B8FF00",
    sampleBase: "BRO",
    sampleHot: "KACAU!",
    isGlitch: true,
  },
  {
    id: "estetik",
    label: "Estetik",
    bg: "#23211E",
    textColor: "#FAF7F2",
    highlightColor: "#F6D365",
    sampleBase: "Jujur",
    sampleHot: "relate",
    italic: true,
    serif: true,
  },
  {
    id: "polaroid",
    label: "Polaroid",
    bg: "#FFFFFF",
    textColor: "#18181B",
    highlightColor: "#0D7A5F",
    sampleBase: "Cerita",
    sampleHot: "nyata",
    isPolaroid: true,
  },
  {
    id: "split_tone",
    label: "Split Tone",
    bg: "#18181B",
    textColor: "#FFFFFF",
    highlightColor: "#FF8A00",
    sampleBase: "DUA",
    sampleHot: "WARNA",
  },
  {
    id: "bracket_focus",
    label: "Bracket [ ]",
    bg: "#141413",
    textColor: "#FFFFFF",
    highlightColor: "#B8FF00",
    sampleBase: "INI",
    sampleHot: "[GOKIL]",
    isBracket: true,
  },
  {
    id: "hormozi_pop",
    label: "Hormozi Pop",
    bg: "#141413",
    textColor: "#FFFFFF",
    highlightColor: "#00FF66",
    sampleBase: "NO",
    sampleHot: "LIMIT!",
  },
  {
    id: "red_alert",
    label: "Red Alert",
    bg: "#14080A",
    textColor: "#FFFFFF",
    highlightColor: "#FF2A3C",
    sampleBase: "AWAS",
    sampleHot: "PANIK!",
    isBox: true,
  },
  {
    id: "neon_cyan",
    label: "Neon Cyan",
    bg: "#0A141A",
    textColor: "#FFFFFF",
    highlightColor: "#00E5FF",
    sampleBase: "GG",
    sampleHot: "WP!",
  },
  {
    id: "karaoke_pill",
    label: "Karaoke Pill",
    bg: "#18181B",
    textColor: "#E5E7EB",
    highlightColor: "#00E5FF",
    sampleBase: "STEP",
    sampleHot: "BY STEP",
    isPill: true,
  },
  {
    id: "purple_hype",
    label: "Gaming Purple",
    bg: "#1E0B29",
    textColor: "#FFFFFF",
    highlightColor: "#C084FC",
    sampleBase: "RANK",
    sampleHot: "MYTHIC",
  },
  {
    id: "comic_pop",
    label: "Comic Pop",
    bg: "#1C1917",
    textColor: "#FFE83C",
    highlightColor: "#FF4DB8",
    sampleBase: "WKWK",
    sampleHot: "NGAKAK",
  },
  {
    id: "gold_luxury",
    label: "Gold Luxury",
    bg: "#14161F",
    textColor: "#F8F2E8",
    highlightColor: "#FFD54F",
    sampleBase: "HIGH",
    sampleHot: "VALUE",
    serif: true,
  },
  {
    id: "clean_white",
    label: "Putih Clean",
    bg: "#242422",
    textColor: "#FFFFFF",
    highlightColor: "#FFFFFF",
    sampleBase: "Bersih",
    sampleHot: "Minimal",
  },
];

export interface HookStyleMeta {
  id: HookStyle;
  label: string;
  bg: string;
  fg: string;
  accent?: string;
  desc: string;
}

export const HOOK_STYLES: HookStyleMeta[] = [
  { id: "lime_box", label: "Lime Box", bg: "#B8FF00", fg: "#111111", desc: "Kotak lime neon khas clipper" },
  { id: "kertas_sobek", label: "Kertas Sobek", bg: "#F8F4E8", fg: "#141413", accent: "#E11D48", desc: "Sobekan kertas + strip merah" },
  { id: "glitch", label: "Glitch RGB", bg: "#0E0E12", fg: "#FFFFFF", accent: "#00E5FF", desc: "Split merah-cyan ala gaming" },
  { id: "red_breaking", label: "Breaking Red", bg: "#E11D48", fg: "#FFFFFF", desc: "Merah urgensi untuk momen hype" },
  { id: "split_tape", label: "Split Tape", bg: "#141413", fg: "#FFFFFF", accent: "#B8FF00", desc: "Dua warna kontras putih & lime" },
  { id: "estetik", label: "Estetik", bg: "#1B1A18", fg: "#FAF7F2", desc: "Serif lembut untuk podcast/cerita" },
  { id: "polaroid", label: "Polaroid", bg: "#FFFFFF", fg: "#18181B", desc: "Kartu putih minimalis" },
  { id: "classic_dark", label: "Classic Dark", bg: "#141413", fg: "#FFE500", desc: "Kotak gelap teks kuning tebal" },
];

export const ENHANCE_PRESETS: {
  id: EnhancePreset;
  label: string;
  cssFilter: string;
  swatch: string;
}[] = [
  { id: "none", label: "Raw (Asli)", cssFilter: "none", swatch: "from-zinc-400 to-zinc-600" },
  { id: "gaming_hdr", label: "Gaming HDR", cssFilter: "brightness(1.03) contrast(1.16) saturate(1.32)", swatch: "from-lime-400 via-emerald-500 to-cyan-500" },
  { id: "viral_punch", label: "Viral Punch", cssFilter: "brightness(1.02) contrast(1.12) saturate(1.22)", swatch: "from-amber-400 to-rose-500" },
  { id: "aesthetic_warm", label: "Estetik Warm", cssFilter: "brightness(1.03) contrast(1.06) saturate(1.12) sepia(0.08)", swatch: "from-orange-300 to-amber-500" },
  { id: "dark_moody", label: "Dark Moody", cssFilter: "brightness(0.95) contrast(1.22) saturate(0.92)", swatch: "from-slate-700 to-indigo-950" },
];

export const FRAME_BORDERS: { id: FrameBorder; label: string; color: string }[] = [
  { id: "none", label: "Tanpa Frame", color: "transparent" },
  { id: "neon_lime", label: "Neon Lime", color: "#B8FF00" },
  { id: "neon_cyan", label: "Neon Cyan", color: "#00E5FF" },
  { id: "gold_glow", label: "Gold Glow", color: "#FFD54F" },
  { id: "white_clean", label: "Putih Clean", color: "#FFFFFF" },
  { id: "polaroid", label: "Polaroid", color: "#FAF8F5" },
];

export const MARQUEE_STYLES: { id: MarqueeStyle; label: string; bg: string; fg: string }[] = [
  { id: "lime_dark", label: "Lime Neon", bg: "#B8FF00", fg: "#111111" },
  { id: "red_breaking", label: "Breaking Red", bg: "#E11D48", fg: "#FFFFFF" },
  { id: "white_minimal", label: "Putih Clean", bg: "#F8F8F6", fg: "#141413" },
  { id: "cyber_cyan", label: "Cyber Cyan", bg: "#0B1218", fg: "#00E5FF" },
];

export const TEXT_WM_MODES: { id: TextWatermarkMode; label: string; desc: string }[] = [
  { id: "drifting", label: "Melayang (Anti-Crop)", desc: "Bergerak pelan anti-crop & anti-reupload" },
  { id: "static_corner", label: "Pojok Kanan Atas", desc: "Rapi & tidak mengganggu wajah" },
  { id: "diagonal_subtle", label: "Diagonal Halus", desc: "Miring samar di tengah layar" },
  { id: "center_subtle", label: "Garis Split Tengah", desc: "Tepat di garis pembatas facecam/konten" },
];

export interface StylePackPreset {
  id: string;
  name: string;
  category: "Gaming" | "Podcast" | "Talking Head";
  badge: string;
  accent: string;
  desc: string;
  patch: Partial<ReframeConfig>;
  /** If true, keeps the user's calibrated facecam/gameplay boxes instead of resetting them */
  preserveCropBoxes?: boolean;
}

export const STYLE_PACKS: StylePackPreset[] = [
  {
    id: "gaming-lime-viral",
    name: "Gaming Lime Viral",
    category: "Gaming",
    badge: "Favorit Clipper",
    accent: "#B8FF00",
    desc: "Split Facecam + Lime Box + Gaming HDR + Frame Neon Lime",
    preserveCropBoxes: true,
    patch: {
      aspect_ratio: "9:16",
      mode: "split_screen",
      split_divider: true,
      burn_subtitles: true,
      subtitle_style: "lime_box",
      show_hook_banner: true,
      hook_style: "lime_box",
      enhance_preset: "gaming_hdr",
      frame_border: "neon_lime",
      anti_copyright_shield: true,
    },
  },
  {
    id: "gaming-kertas-sobek",
    name: "Kertas Sobek Viral",
    category: "Gaming",
    badge: "Signature",
    accent: "#F8F4E8",
    desc: "Split Facecam + Hook & Subtitle Kertas Sobek + Viral Punch",
    preserveCropBoxes: true,
    patch: {
      aspect_ratio: "9:16",
      mode: "split_screen",
      split_divider: true,
      burn_subtitles: true,
      subtitle_style: "kertas_sobek",
      show_hook_banner: true,
      hook_style: "kertas_sobek",
      enhance_preset: "viral_punch",
      frame_border: "none",
      anti_copyright_shield: true,
    },
  },
  {
    id: "gaming-glitch-hype",
    name: "Glitch Streamer Hype",
    category: "Gaming",
    badge: "Chaos / Horor",
    accent: "#00E5FF",
    desc: "Split Facecam + Glitch RGB + Frame Cyan + Marquee Atas",
    preserveCropBoxes: true,
    patch: {
      aspect_ratio: "9:16",
      mode: "split_screen",
      split_divider: true,
      burn_subtitles: true,
      subtitle_style: "glitch",
      show_hook_banner: true,
      hook_style: "glitch",
      marquee_enabled: true,
      marquee_position: "top",
      marquee_style: "cyber_cyan",
      enhance_preset: "gaming_hdr",
      frame_border: "neon_cyan",
      anti_copyright_shield: true,
    },
  },
  {
    id: "gaming-rage-breaking",
    name: "Gaming Clutch / Rage",
    category: "Gaming",
    badge: "Esports",
    accent: "#E11D48",
    desc: "Split Facecam + Breaking Red Hook + Red Alert + Marquee",
    preserveCropBoxes: true,
    patch: {
      aspect_ratio: "9:16",
      mode: "split_screen",
      split_divider: true,
      burn_subtitles: true,
      subtitle_style: "red_alert",
      show_hook_banner: true,
      hook_style: "red_breaking",
      marquee_enabled: true,
      marquee_position: "top",
      marquee_style: "red_breaking",
      enhance_preset: "gaming_hdr",
      frame_border: "none",
      anti_copyright_shield: true,
    },
  },
  {
    id: "podcast-dual-estetik",
    name: "Podcast 2-Speaker",
    category: "Podcast",
    badge: "3-in-1",
    accent: "#F6D365",
    desc: "Stack 2 Speaker 50/50 + Caption Estetik + Warna Hangat",
    preserveCropBoxes: false,
    patch: {
      aspect_ratio: "9:16",
      mode: "podcast_split",
      facecam_box: { x: 0.02, y: 0.06, w: 0.46, h: 0.88 },
      gameplay_box: { x: 0.52, y: 0.06, w: 0.46, h: 0.88 },
      split_ratio: 0.5,
      split_divider: true,
      burn_subtitles: true,
      subtitle_style: "estetik",
      show_hook_banner: true,
      hook_style: "estetik",
      marquee_enabled: false,
      enhance_preset: "aesthetic_warm",
      frame_border: "none",
      anti_copyright_shield: true,
    },
  },
  {
    id: "talking-head-polaroid",
    name: "Talking Head Polaroid",
    category: "Talking Head",
    badge: "3-in-1",
    accent: "#FFFFFF",
    desc: "Kartu Polaroid + Blur Backdrop + Caption Polaroid Clean",
    preserveCropBoxes: true,
    patch: {
      aspect_ratio: "9:16",
      mode: "talking_head",
      burn_subtitles: true,
      subtitle_style: "polaroid",
      show_hook_banner: true,
      hook_style: "polaroid",
      marquee_enabled: false,
      enhance_preset: "aesthetic_warm",
      frame_border: "polaroid",
      anti_copyright_shield: true,
    },
  },
];

export function getSubtitleStyleMeta(style: SubtitleStyle | string | undefined): SubtitleStyleMeta {
  return SUBTITLE_STYLES.find((s) => s.id === style) || SUBTITLE_STYLES[2];
}

export function getHookStyleMeta(style: HookStyle | string | undefined): HookStyleMeta {
  return HOOK_STYLES.find((s) => s.id === style) || HOOK_STYLES[7];
}

export function getEnhanceCssFilter(preset: EnhancePreset | string | undefined): string {
  return ENHANCE_PRESETS.find((e) => e.id === preset)?.cssFilter || "none";
}

export const LAYOUT_MODE_LIST: {
  id: LayoutMode;
  title: string;
  desc: string;
  tag: string;
}[] = [
  { id: "split_screen", title: "Gaming Split", desc: "Facecam + Gameplay", tag: "Gaming" },
  { id: "podcast_split", title: "Podcast 2-Cam", desc: "2 Speaker Bertumpuk", tag: "Podcast" },
  { id: "talking_head", title: "Talking Head", desc: "Kartu Frame + Blur", tag: "Monolog" },
  { id: "center", title: "Full 9:16", desc: "Crop Tengah Penuh", tag: "Full" },
  { id: "blur_fit", title: "16:9 + Blur", desc: "Utuh + Latar Blur", tag: "Fit" },
];
