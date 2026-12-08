export interface CropBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type AspectRatio = "9:16" | "16:9" | "1:1" | "4:5";

export type SubtitleStyle =
  | "viral_yellow"
  | "lime_box"
  | "kertas_sobek"
  | "estetik"
  | "glitch"
  | "polaroid"
  | "split_tone"
  | "neon_cyan"
  | "hormozi_pop"
  | "red_alert"
  | "gold_luxury"
  | "comic_pop"
  | "bracket_focus"
  | "karaoke_pill"
  | "purple_hype"
  | "clean_white";

export type HookStyle =
  | "classic_dark"
  | "kertas_sobek"
  | "lime_box"
  | "estetik"
  | "glitch"
  | "polaroid"
  | "red_breaking"
  | "split_tape";

export type LayoutMode =
  | "split_screen"
  | "podcast_split"
  | "talking_head"
  | "center"
  | "blur_fit";

export type EnhancePreset =
  | "none"
  | "viral_punch"
  | "gaming_hdr"
  | "aesthetic_warm"
  | "dark_moody";

export type FrameBorder =
  | "none"
  | "neon_lime"
  | "neon_cyan"
  | "white_clean"
  | "polaroid"
  | "gold_glow";

export type MarqueeStyle =
  | "lime_dark"
  | "red_breaking"
  | "white_minimal"
  | "cyber_cyan";

export type TextWatermarkMode =
  | "static_corner"
  | "drifting"
  | "diagonal_subtle"
  | "center_subtle";

export interface ReframeConfig {
  aspect_ratio?: AspectRatio;
  mode: LayoutMode;
  facecam_box: CropBox;
  gameplay_box: CropBox;
  split_ratio: number;
  split_divider?: boolean;
  burn_subtitles: boolean;
  subtitle_style: SubtitleStyle;
  show_hook_banner?: boolean;
  hook_style?: HookStyle;
  hook_banner_text?: string;
  hook_banner_duration?: number;
  marquee_enabled?: boolean;
  marquee_text?: string;
  marquee_position?: "top" | "bottom";
  marquee_style?: MarqueeStyle;
  enhance_preset?: EnhancePreset;
  frame_border?: FrameBorder;
  use_watermark?: boolean;
  text_watermark_enabled?: boolean;
  text_watermark?: string;
  text_watermark_mode?: TextWatermarkMode;
  text_watermark_opacity?: number;
  anti_copyright_shield?: boolean;
}

export interface WatermarkConfig {
  enabled: boolean;
  x: number;
  y: number;
  scale: number;
  opacity: number;
}

export type TransitionType =
  | "none"
  | "fade"
  | "fadeblack"
  | "fadewhite"
  | "wipeleft"
  | "wiperight"
  | "slideleft"
  | "slideright"
  | "smoothleft"
  | "smoothright"
  | "zoomin"
  | "circleopen";

export type LayerTransitionInType = "none" | "fade" | "slideleft" | "slideright" | "slideup";
export type LayerTransitionOutType = "none" | "fade" | "slideleft" | "slideright" | "slidedown";

export interface EditorKeyframe {
  id: string;
  time: number;
  zoom: number;
  pan_x: number;
  pan_y: number;
  opacity: number;
  easing?: "linear" | "ease_in_out";
}

export interface EditorVideoSegment {
  id: string;
  source_start: number;
  source_end: number;
  speed: number;
  volume: number;
  mute: boolean;
  zoom: number;
  pan_x?: number;
  pan_y?: number;
  opacity?: number;
  transition_in?: TransitionType;
  transition_duration?: number;
  keyframes?: EditorKeyframe[];
}

export interface EditorOverlayClip {
  id: string;
  track: number; // 2 = V2, 3 = V3, ...
  timeline_start: number;
  source_start: number;
  source_end: number;
  speed: number;
  volume: number;
  mute: boolean;
  zoom: number;
  pan_x?: number;
  pan_y?: number;
  opacity?: number;
  fade_in?: number;
  fade_out?: number;
  transition_in?: LayerTransitionInType;
  transition_out?: LayerTransitionOutType;
  keyframes?: EditorKeyframe[];
}

export interface EditorTextOverlay {
  id: string;
  text: string;
  start: number;
  end: number;
  x: number;
  y: number;
  font_size: number;
  color: string;
  bg_color: string;
  bold: boolean;
}

export interface EditorColorAdjust {
  brightness: number;
  contrast: number;
  saturation: number;
  preset: "none" | "vivid" | "cinematic" | "warm" | "bw";
}

export interface EditorAudioSettings {
  ext_start: number;
  ext_volume: number;
  bgm_start: number;
  bgm_volume: number;
  orig_volume: number;
  fade_in: number;
  fade_out: number;
}

export interface EditorTimelineConfig {
  enabled: boolean;
  segments: EditorVideoSegment[];
  video_layers?: EditorOverlayClip[];
  text_overlays: EditorTextOverlay[];
  color: EditorColorAdjust;
  audio: EditorAudioSettings;
  subtitle_x?: number;
  subtitle_y_margin: number;
  subtitle_size: number;
  subtitle_width?: number;
  subtitle_scale_y?: number;
  hook_banner_x?: number;
  hook_banner_y?: number;
  hook_banner_size?: number;
}

export interface TranscriptWord {
  word: string;
  start: number;
  end: number;
}

export interface TranscriptSegment {
  id: number;
  segment_index: number;
  start_time: number;
  end_time: number;
  text: string;
  words: TranscriptWord[];
}

export interface ClipItem {
  id: string;
  project_id: string;
  title: string;
  reason: string;
  hook_text: string;
  category?: string;
  caption_text?: string;
  safety_status?: "safe" | "warning";
  safety_notes?: string;
  start_time: number;
  end_time: number;
  viral_score: number;
  audio_hype_score: number;
  transcript_score: number;
  heatmap_score: number;
  ext_audio_path: string | null;
  ext_audio_url: string | null;
  ext_audio_source: "none" | "upload" | "elevenlabs" | "edge_tts";
  ext_audio_script: string;
  ext_audio_voice: string;
  ext_audio_offset: number;
  ext_audio_volume: number;
  orig_audio_volume: number;
  auto_ducking: boolean;
  ducking_level: number;
  bgm_path?: string | null;
  bgm_url?: string | null;
  bgm_volume?: number;
  post_url?: string;
  post_views?: number;
  claim_status?: "draft" | "posted" | "submitted" | "approved" | "rejected";
  reframe: ReframeConfig;
  editor_config?: EditorTimelineConfig | null;
  export_path: string | null;
  export_url: string | null;
  export_mtime?: number;
  export_status: "idle" | "rendering" | "done" | "error";
  export_error: string | null;
  selected: boolean;
  created_at: string;
  updated_at: string;
}

export interface JobInfo {
  id: string;
  project_id: string;
  job_type: string;
  status: "queued" | "running" | "completed" | "error";
  progress: number;
  message: string;
  result: Record<string, unknown>;
  error: string | null;
  created_at: string;
  updated_at: string;
}

export interface ProjectSummary {
  id: string;
  title: string;
  source_type: "youtube" | "upload";
  source_url: string | null;
  channel_name: string | null;
  video_url: string | null;
  thumbnail_url: string | null;
  watermark_url?: string | null;
  watermark_config?: WatermarkConfig;
  campaign_name?: string;
  campaign_hashtags?: string;
  campaign_brief?: string;
  campaign_cpm?: number;
  campaign_min_views?: number;
  campaign_payout_mode?: "per_video" | "akumulasi";
  duration: number;
  width: number;
  height: number;
  status: string;
  error_message: string | null;
  clip_count?: number;
  exported_count?: number;
  transcript_count?: number;
  created_at: string;
  updated_at: string;
}

export interface ProjectDetail extends ProjectSummary {
  audio_url: string | null;
  heatmap: { start_time: number; end_time: number; value: number }[];
  audio_peaks: { t: number; v: number }[];
  transcript: TranscriptSegment[];
  clips: ClipItem[];
  jobs: JobInfo[];
}

export interface ReframePreset {
  id: string;
  name: string;
  config: ReframeConfig;
  created_at: string;
}

export interface SystemInfo {
  gpu_name: string | null;
  cuda_available: boolean;
  nvenc_available: boolean;
  ffmpeg_available: boolean;
  ytdlp_available: boolean;
}

export interface VoiceOption {
  id: string;
  name: string;
  lang?: string;
  preview_url?: string;
}
