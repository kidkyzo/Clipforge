"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeftRight,
  ArrowUp,
  AudioLines,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Eye,
  EyeOff,
  Film,
  Flame,
  Gauge,
  HelpCircle,
  Layers,
  Loader2,
  Lock,
  Maximize2,
  Minimize2,
  Move,
  Palette,
  Pause,
  Play,
  Plus,
  Redo2,
  RotateCcw,
  Scissors,
  ShieldCheck,
  SkipBack,
  SkipForward,
  Sliders,
  Sparkles,
  Subtitles,
  Trash2,
  Type,
  Undo2,
  Unlock,
  Video,
  Volume2,
  VolumeX,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { API_BASE, api, formatTime, mediaUrl, parseTimeInput } from "@/lib/api";
import {
  FRAME_BORDERS,
  HOOK_STYLES,
  MARQUEE_STYLES,
  SUBTITLE_STYLES,
  getEnhanceCssFilter,
  getHookStyleMeta,
  getSubtitleStyleMeta,
} from "@/lib/styleCatalog";
import { ExternalAudioPanel } from "@/components/ExternalAudioPanel";
import type {
  AspectRatio,
  ClipItem,
  EditorColorAdjust,
  EditorKeyframe,
  EditorOverlayClip,
  EditorTextOverlay,
  EditorTimelineConfig,
  EditorVideoSegment,
  HookStyle,
  LayerTransitionInType,
  LayerTransitionOutType,
  ProjectDetail,
  ReframeConfig,
  SubtitleStyle,
  TranscriptSegment,
  TransitionType,
  WatermarkConfig,
} from "@/lib/types";

interface Props {
  project: ProjectDetail;
  clip: ClipItem;
  reframe: ReframeConfig;
  isBusy: boolean;
  onSelectClip: (clipId: string) => void;
  onLoadFullVideo?: () => Promise<unknown>;
  onClipUpdated: (updated: ClipItem) => void;
  onReframeChange: (next: ReframeConfig) => void;
  onWatermarkConfigChange?: (next: WatermarkConfig) => void;
  onRenderWithEditor: (clipId: string, editorCfg: EditorTimelineConfig) => Promise<void>;
  onOpenSettings?: () => void;
}

type InspectorTab = "clip" | "text" | "color" | "subtitle" | "audio";
type LeftPanelTab = "clips" | "text_presets" | "transcript";
type CanvasSelection =
  | { kind: "none" }
  | { kind: "video" }
  | { kind: "layer_clip"; id: string }
  | { kind: "keyframe"; segId: string; kfId: string }
  | { kind: "hook" }
  | { kind: "subtitle" }
  | { kind: "watermark" }
  | { kind: "text"; id: string }
  | { kind: "audio_ext" }
  | { kind: "audio_bgm" }
  | { kind: "color_effect" };

interface ComputedSegment extends EditorVideoSegment {
  tlStart: number;
  tlEnd: number;
  tlDuration: number;
  trOverlap: number;
}

const TRANSITION_PRESETS: { id: TransitionType; label: string; short: string }[] = [
  { id: "none", label: "Tanpa (Cut)", short: "Cut" },
  { id: "fade", label: "Cross Dissolve", short: "Fade" },
  { id: "fadeblack", label: "Dip to Black", short: "Black" },
  { id: "fadewhite", label: "Flash White", short: "Flash" },
  { id: "smoothleft", label: "Whip Kiri", short: "Whip ←" },
  { id: "smoothright", label: "Whip Kanan", short: "Whip →" },
  { id: "slideleft", label: "Slide Kiri", short: "Slide ←" },
  { id: "slideright", label: "Slide Kanan", short: "Slide →" },
  { id: "wipeleft", label: "Wipe Kiri", short: "Wipe ←" },
  { id: "wiperight", label: "Wipe Kanan", short: "Wipe →" },
  { id: "zoomin", label: "Zoom In", short: "Zoom" },
  { id: "circleopen", label: "Circle Iris", short: "Iris" },
];

const LAYER_TR_IN_OPTIONS: { id: LayerTransitionInType; label: string }[] = [
  { id: "fade", label: "Fade Dissolve" },
  { id: "slideleft", label: "Slide dari Kanan" },
  { id: "slideright", label: "Slide dari Kiri" },
  { id: "slideup", label: "Slide dari Bawah" },
  { id: "none", label: "Tanpa (Hard Cut)" },
];

const LAYER_TR_OUT_OPTIONS: { id: LayerTransitionOutType; label: string }[] = [
  { id: "fade", label: "Fade Dissolve" },
  { id: "slideleft", label: "Slide ke Kiri" },
  { id: "slideright", label: "Slide ke Kanan" },
  { id: "slidedown", label: "Slide ke Bawah" },
  { id: "none", label: "Tanpa (Hard Cut)" },
];

const COLOR_PRESETS: {
  id: EditorColorAdjust["preset"];
  label: string;
  css: string;
  swatch: string;
}[] = [
  { id: "none", label: "Original", css: "", swatch: "from-zinc-700 to-zinc-800" },
  { id: "vivid", label: "Vivid Pop", css: "brightness(1.06) contrast(1.14) saturate(1.38)", swatch: "from-amber-400 to-rose-500" },
  { id: "cinematic", label: "Cinematic", css: "brightness(0.96) contrast(1.18) saturate(0.88)", swatch: "from-sky-700 to-slate-900" },
  { id: "warm", label: "Warm Glow", css: "brightness(1.04) contrast(1.06) saturate(1.18) sepia(0.16)", swatch: "from-orange-400 to-amber-700" },
  { id: "bw", label: "B&W Drama", css: "contrast(1.22) grayscale(1)", swatch: "from-zinc-300 to-zinc-900" },
];

const TEXT_COLOR_SWATCHES = ["#FFFFFF", "#FACC15", "#38BDF8", "#FB7185", "#4ADE80", "#F97316"];
const TEXT_BG_SWATCHES = [
  { label: "Hitam", value: "#000000" },
  { label: "Kuning", value: "#EAB308" },
  { label: "Merah", value: "#DC2626" },
  { label: "Biru", value: "#2563EB" },
  { label: "Transparan", value: "transparent" },
];

function uid(prefix: string) {
  return `${prefix}_${Math.random().toString(36).slice(2, 9)}`;
}

export function createInitialEditorConfig(clip: ClipItem): EditorTimelineConfig {
  if (clip.editor_config && clip.editor_config.segments?.length > 0) {
    return {
      ...clip.editor_config,
      enabled: true,
      segments: clip.editor_config.segments.map((s) => ({
        ...s,
        opacity: s.opacity ?? 1.0,
        transition_in: s.transition_in ?? "none",
        transition_duration: s.transition_duration ?? 0.4,
        keyframes: s.keyframes ?? [],
      })),
      video_layers: (clip.editor_config.video_layers || []).map((lv) => ({
        ...lv,
        track: Math.max(2, lv.track || 2),
        opacity: lv.opacity ?? 1.0,
        fade_in: lv.fade_in ?? 0.35,
        fade_out: lv.fade_out ?? 0.35,
        transition_in: lv.transition_in ?? "fade",
        transition_out: lv.transition_out ?? "fade",
        keyframes: lv.keyframes ?? [],
      })),
      subtitle_x: clip.editor_config.subtitle_x ?? 0.5,
      subtitle_width: clip.editor_config.subtitle_width ?? 0.84,
      subtitle_scale_y: clip.editor_config.subtitle_scale_y ?? 100,
      hook_banner_x: clip.editor_config.hook_banner_x ?? 0.5,
      hook_banner_y: clip.editor_config.hook_banner_y ?? 0.18,
      hook_banner_size: clip.editor_config.hook_banner_size ?? 46,
    };
  }
  return {
    enabled: true,
    segments: [
      {
        id: uid("seg"),
        source_start: Number(clip.start_time.toFixed(2)),
        source_end: Number(Math.max(clip.start_time + 2, clip.end_time).toFixed(2)),
        speed: 1.0,
        volume: 1.0,
        mute: false,
        zoom: 1.0,
        pan_x: 0.0,
        pan_y: 0.0,
        opacity: 1.0,
        transition_in: "none",
        transition_duration: 0.4,
        keyframes: [],
      },
    ],
    video_layers: [],
    text_overlays: [],
    color: {
      brightness: 0,
      contrast: 1.0,
      saturation: 1.0,
      preset: "none",
    },
    audio: {
      ext_start: clip.ext_audio_offset ?? 0,
      ext_volume: clip.ext_audio_volume ?? 1.0,
      bgm_start: 0,
      bgm_volume: clip.bgm_volume ?? 0.18,
      orig_volume: clip.orig_audio_volume ?? 1.0,
      fade_in: 0,
      fade_out: 0,
    },
    subtitle_x: 0.5,
    subtitle_y_margin: 390,
    subtitle_size: 62,
    subtitle_width: 0.84,
    subtitle_scale_y: 100,
    hook_banner_x: 0.5,
    hook_banner_y: 0.18,
    hook_banner_size: 46,
  };
}

const ASPECT_VIEWPORT: Record<
  AspectRatio,
  {
    outW: number;
    outH: number;
    canvasW: number;
    canvasH: number;
    boxW: number;
    boxH: number;
    label: string;
    tag: string;
  }
> = {
  "9:16": {
    outW: 1080,
    outH: 1920,
    canvasW: 720,
    canvasH: 1280,
    boxW: 242,
    boxH: 430,
    label: "9:16",
    tag: "Shorts",
  },
  "16:9": {
    outW: 1920,
    outH: 1080,
    canvasW: 1280,
    canvasH: 720,
    boxW: 468,
    boxH: 263,
    label: "16:9",
    tag: "Long-Form",
  },
  "1:1": {
    outW: 1080,
    outH: 1080,
    canvasW: 960,
    canvasH: 960,
    boxW: 356,
    boxH: 356,
    label: "1:1",
    tag: "Square",
  },
  "4:5": {
    outW: 1080,
    outH: 1350,
    canvasW: 864,
    canvasH: 1080,
    boxW: 312,
    boxH: 390,
    label: "4:5",
    tag: "IG Feed",
  },
};

function evaluateSegmentTransform(
  seg: EditorVideoSegment | null | undefined,
  localTime: number
): { zoom: number; panX: number; panY: number; opacity: number } {
  if (!seg) return { zoom: 1, panX: 0, panY: 0, opacity: 1 };
  const kfs = seg.keyframes;
  if (!kfs || kfs.length === 0) {
    return {
      zoom: Math.max(0.5, Math.min(2.5, seg.zoom || 1)),
      panX: seg.pan_x || 0,
      panY: seg.pan_y || 0,
      opacity: seg.opacity ?? 1,
    };
  }
  const sorted = [...kfs].sort((a, b) => a.time - b.time);
  if (sorted.length === 1 || localTime <= sorted[0].time) {
    const k = sorted[0];
    return { zoom: k.zoom, panX: k.pan_x, panY: k.pan_y, opacity: k.opacity };
  }
  const last = sorted[sorted.length - 1];
  if (localTime >= last.time) {
    return { zoom: last.zoom, panX: last.pan_x, panY: last.pan_y, opacity: last.opacity };
  }
  for (let i = 0; i < sorted.length - 1; i++) {
    const a = sorted[i];
    const b = sorted[i + 1];
    if (localTime >= a.time && localTime <= b.time) {
      const dt = Math.max(0.0001, b.time - a.time);
      let p = Math.max(0, Math.min(1, (localTime - a.time) / dt));
      if (a.easing === "ease_in_out") {
        p = p * p * (3 - 2 * p);
      }
      return {
        zoom: a.zoom + (b.zoom - a.zoom) * p,
        panX: a.pan_x + (b.pan_x - a.pan_x) * p,
        panY: a.pan_y + (b.pan_y - a.pan_y) * p,
        opacity: a.opacity + (b.opacity - a.opacity) * p,
      };
    }
  }
  return { zoom: last.zoom, panX: last.pan_x, panY: last.pan_y, opacity: last.opacity };
}

const BASE_RENDER_FONT_PX = 24; // always above Chrome/Edge minimum font-size setting

/**
 * Renders text using a fixed 24px base font + GPU CSS scale() so Chrome/Edge's
 * browser "Minimum font size" setting (e.g. 14-16px) NEVER blocks shrinking text!
 */
function ScaledPreviewText({
  text,
  targetFontPx,
  scaleY = 1,
  boxWidthPx,
  maxWidthPx,
  className = "",
  style,
}: {
  text: string;
  targetFontPx: number;
  scaleY?: number;
  boxWidthPx?: number;
  maxWidthPx?: number;
  className?: string;
  style?: React.CSSProperties;
}) {
  const innerRef = useRef<HTMLDivElement>(null);
  const [dims, setDims] = useState<{ w: number; h: number }>({ w: 40, h: 20 });

  const s = Math.max(0.08, targetFontPx / BASE_RENDER_FONT_PX);
  const sy = Math.max(0.4, scaleY);

  useLayoutEffect(() => {
    const el = innerRef.current;
    if (!el) return;
    setDims({ w: el.offsetWidth, h: el.offsetHeight });
  }, [text, s, boxWidthPx, maxWidthPx]);

  const scaledW = boxWidthPx ?? Math.max(18, dims.w * s);
  const scaledH = Math.max(10, dims.h * s * sy);

  return (
    <div
      style={{
        width: `${scaledW}px`,
        height: `${scaledH}px`,
      }}
      className="relative overflow-visible pointer-events-none"
    >
      <div
        ref={innerRef}
        style={{
          ...style,
          fontSize: `${BASE_RENDER_FONT_PX}px`,
          width: boxWidthPx ? `${(boxWidthPx / s).toFixed(1)}px` : "max-content",
          maxWidth: maxWidthPx ? `${(maxWidthPx / s).toFixed(1)}px` : undefined,
          transform: `translate(-50%, -50%) scale(${s.toFixed(4)}, ${(s * sy).toFixed(4)})`,
          transformOrigin: "center center",
        }}
        className={`absolute left-1/2 top-1/2 leading-tight text-center break-words ${className}`}
      >
        {text}
      </div>
    </div>
  );
}

function drawCoverImage(
  ctx: CanvasRenderingContext2D,
  video: HTMLVideoElement,
  sx: number,
  sy: number,
  sw: number,
  sh: number,
  dx: number,
  dy: number,
  dw: number,
  dh: number,
  panX = 0,
  panY = 0
) {
  const srcRatio = sw / Math.max(1, sh);
  const dstRatio = dw / Math.max(1, dh);
  let cx = sx;
  let cy = sy;
  let cw = sw;
  let ch = sh;
  if (srcRatio > dstRatio) {
    cw = sh * dstRatio;
    const maxShiftX = Math.max(0, (sw - cw) / 2);
    cx = sx + (sw - cw) / 2 - panX * maxShiftX * 2;
    cx = Math.max(sx, Math.min(sx + sw - cw, cx));
  } else {
    ch = sw / dstRatio;
    const maxShiftY = Math.max(0, (sh - ch) / 2);
    cy = sy + (sh - ch) / 2 - panY * maxShiftY * 2;
    cy = Math.max(sy, Math.min(sy + sh - ch, cy));
  }
  ctx.drawImage(video, cx, cy, cw, ch, dx, dy, dw, dh);
}

function computeFitPxPerSec(durationSec: number) {
  const safeDur = Math.max(1, durationSec);
  // Fit the whole clip/full video comfortably inside ~860px, capped at 26px/s for short clips
  return Math.max(0.05, Math.min(26, Number((860 / safeDur).toFixed(3))));
}

function pickTickStep(pxPerSec: number) {
  const candidates = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600];
  for (const step of candidates) {
    if (step * pxPerSec >= 76) return step;
  }
  return 3600;
}

export function ProVideoEditor({
  project,
  clip,
  reframe,
  isBusy,
  onSelectClip,
  onLoadFullVideo,
  onClipUpdated,
  onReframeChange,
  onWatermarkConfigChange,
  onRenderWithEditor,
  onOpenSettings,
}: Props) {
  const activeRatio: AspectRatio = (reframe.aspect_ratio as AspectRatio) || "9:16";
  const vp = ASPECT_VIEWPORT[activeRatio] || ASPECT_VIEWPORT["9:16"];
  const fontScale = Math.min(vp.outW, vp.outH) / 1080;
  const stageContainerRef = useRef<HTMLDivElement>(null);
  const [stageAvail, setStageAvail] = useState<{ w: number; h: number }>({ w: 760, h: 430 });
  const [previewZoomMode, setPreviewZoomMode] = useState<"fit" | number>("fit");
  const [isExpandedPreview, setIsExpandedPreview] = useState(false);

  const stageBox = useMemo(() => {
    const padX = 16;
    const padY = 12;
    const availW = Math.max(180, stageAvail.w - padX);
    const availH = Math.max(160, stageAvail.h - padY);
    const targetRatio = vp.outW / vp.outH;
    let fitW = availW;
    let fitH = fitW / targetRatio;
    if (fitH > availH) {
      fitH = availH;
      fitW = fitH * targetRatio;
    }
    const mult = previewZoomMode === "fit" ? 1 : previewZoomMode;
    return {
      w: Math.max(120, Math.round(fitW * mult)),
      h: Math.max(120, Math.round(fitH * mult)),
    };
  }, [stageAvail, vp.outW, vp.outH, previewZoomMode]);

  const previewScaleRatio = (stageBox.h / vp.outH) * fontScale;
  const [editor, setEditor] = useState<EditorTimelineConfig>(() => createInitialEditorConfig(clip));
  const [historyPast, setHistoryPast] = useState<EditorTimelineConfig[]>([]);
  const [historyFuture, setHistoryFuture] = useState<EditorTimelineConfig[]>([]);

  const [selectedSegId, setSelectedSegId] = useState<string | null>(
    () => createInitialEditorConfig(clip).segments[0]?.id ?? null
  );
  const [canvasSel, setCanvasSel] = useState<CanvasSelection>({ kind: "none" });
  const [inlineEditTarget, setInlineEditTarget] = useState<
    { kind: "hook" } | { kind: "text"; id: string } | null
  >(null);
  const [snapGuides, setSnapGuides] = useState<{ x: boolean; y: boolean }>({ x: false, y: false });
  const [localWmCfg, setLocalWmCfg] = useState<WatermarkConfig>(
    project.watermark_config || { enabled: true, x: 0.5, y: 0.13, scale: 0.28, opacity: 0.9 }
  );

  const [inspectorTab, setInspectorTab] = useState<InspectorTab>("clip");
  const [leftTab, setLeftTab] = useState<LeftPanelTab>("clips");
  const [showAddSegmentForm, setShowAddSegmentForm] = useState(false);
  const [showShortcutsPopover, setShowShortcutsPopover] = useState(false);

  // Playback & timeline state
  const [playhead, setPlayhead] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [pxPerSec, setPxPerSec] = useState(() =>
    computeFitPxPerSec(Math.max(1, clip.end_time - clip.start_time))
  );
  const [workspaceHeight, setWorkspaceHeight] = useState(520);
  const [timelineViewportWidth, setTimelineViewportWidth] = useState(1400);
  const [draggingKfId, setDraggingKfId] = useState<string | null>(null);
  const [showSafeZone, setShowSafeZone] = useState(false);
  const [saveState, setSaveState] = useState<"saved" | "saving" | "dirty">("saved");
  const [statusToast, setStatusToast] = useState("");
  const [showRenderedPreview, setShowRenderedPreview] = useState(false);
  const [loadingFullVideo, setLoadingFullVideo] = useState(false);
  const [trackCtrl, setTrackCtrl] = useState({
    textHidden: false,
    textLocked: false,
    videoHidden: false,
    videoMuted: false,
    videoLocked: false,
    subLocked: false,
    audioMuted: false,
    audioLocked: false,
  });
  const [videoTrackCount, setVideoTrackCount] = useState<number>(() => {
    const init = createInitialEditorConfig(clip);
    const maxTrack = (init.video_layers || []).reduce((m, c) => Math.max(m, c.track || 2), 2);
    return Math.max(2, Math.min(6, maxTrack));
  });
  const [layerTrackCtrl, setLayerTrackCtrl] = useState<
    Record<number, { hidden?: boolean; muted?: boolean; locked?: boolean }>
  >({});
  const [transitionPickerSegId, setTransitionPickerSegId] = useState<string | null>(null);

  const anyLayerTrackModified = Object.values(layerTrackCtrl).some(
    (c) => c.hidden || c.muted || c.locked
  );

  const anyTrackModified =
    trackCtrl.textHidden ||
    trackCtrl.textLocked ||
    trackCtrl.videoHidden ||
    trackCtrl.videoMuted ||
    trackCtrl.videoLocked ||
    trackCtrl.subLocked ||
    trackCtrl.audioMuted ||
    trackCtrl.audioLocked ||
    anyLayerTrackModified ||
    !reframe.burn_subtitles;

  // Add segment from source form
  const [addStartInput, setAddStartInput] = useState("00:00");
  const [addEndInput, setAddEndInput] = useState("00:10");
  const [transcriptQuery, setTranscriptQuery] = useState("");

  // Refs
  const videoRef = useRef<HTMLVideoElement>(null);
  const overlayVideoRef = useRef<HTMLVideoElement>(null);
  const extAudioRef = useRef<HTMLAudioElement>(null);
  const bgmAudioRef = useRef<HTMLAudioElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stageOverlayRef = useRef<HTMLDivElement>(null);
  const timelineTracksRef = useRef<HTMLDivElement>(null);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const wmSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastClipIdRef = useRef<string>(clip.id);
  const playheadRef = useRef(0);
  playheadRef.current = playhead;

  useEffect(() => {
    if (project.watermark_config) setLocalWmCfg(project.watermark_config);
  }, [project.watermark_config]);

  // Keep timeline viewport width synced so ruler & tracks always span 100% of screen width (never cut off!)
  useEffect(() => {
    const el = timelineTracksRef.current;
    if (!el) return;
    const syncW = () => {
      const w = Math.round(el.clientWidth);
      if (w > 100) setTimelineViewportWidth(w);
    };
    syncW();
    const ro = new ResizeObserver(syncW);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Keep preview stage dimensions synced dynamically so 16:9 / 9:16 / 1:1 / 4:5 always fill the monitor cleanly!
  useEffect(() => {
    const el = stageContainerRef.current;
    if (!el) return;
    const syncStage = () => {
      const w = Math.round(el.clientWidth);
      const h = Math.round(el.clientHeight);
      if (w > 100 && h > 100) setStageAvail({ w, h });
    };
    syncStage();
    const ro = new ResizeObserver(syncStage);
    ro.observe(el);
    return () => ro.disconnect();
  }, [isExpandedPreview, showRenderedPreview]);

  // Reset editor cleanly when switching to a different clip
  useEffect(() => {
    if (lastClipIdRef.current !== clip.id) {
      lastClipIdRef.current = clip.id;
      const init = createInitialEditorConfig(clip);
      setEditor(init);
      setHistoryPast([]);
      setHistoryFuture([]);
      setSelectedSegId(init.segments[0]?.id ?? null);
      setCanvasSel({ kind: "none" });
      setInlineEditTarget(null);
      setTransitionPickerSegId(null);
      const maxTr = (init.video_layers || []).reduce((m, c) => Math.max(m, c.track || 2), 2);
      setVideoTrackCount(Math.max(2, Math.min(6, maxTr)));
      setLayerTrackCtrl({});
      setPlayhead(0);
      setIsPlaying(false);
      setSaveState("saved");
      setShowRenderedPreview(false);
      const initDur = init.segments.reduce(
        (acc, s) => acc + Math.max(0.2, (s.source_end - s.source_start) / Math.max(0.5, s.speed || 1)),
        0
      );
      setPxPerSec(computeFitPxPerSec(initDur));
    }
  }, [clip]);

  const selectedTextId = canvasSel.kind === "text" ? canvasSel.id : null;
  const selectedLayerClipId = canvasSel.kind === "layer_clip" ? canvasSel.id : null;

  const videoLayers = useMemo(() => editor.video_layers || [], [editor.video_layers]);

  const visibleOverlayTracks = useMemo(() => {
    const maxUsed = videoLayers.reduce((m, c) => Math.max(m, c.track || 2), 2);
    const topTrack = Math.max(2, Math.min(6, Math.max(videoTrackCount, maxUsed)));
    const list: number[] = [];
    for (let t = topTrack; t >= 2; t--) list.push(t);
    return list;
  }, [videoTrackCount, videoLayers]);

  // Compute timeline layout for every V1 video segment (including xfade transition overlap)
  const computedSegments: ComputedSegment[] = useMemo(() => {
    let cursor = 0;
    return editor.segments.map((s, idx) => {
      const spd = Math.max(0.5, Math.min(2.0, s.speed || 1.0));
      const dur = Math.max(0.2, (s.source_end - s.source_start) / spd);
      let trOverlap = 0;
      if (idx > 0 && s.transition_in && s.transition_in !== "none") {
        const reqTd = Math.max(0.1, Math.min(2.0, s.transition_duration ?? 0.4));
        trOverlap = Math.max(0.1, Math.min(reqTd, cursor * 0.45, dur * 0.45));
      }
      const tlStart = Math.max(0, cursor - trOverlap);
      const tlEnd = tlStart + dur;
      const item: ComputedSegment = {
        ...s,
        tlStart,
        tlEnd,
        tlDuration: dur,
        trOverlap,
      };
      cursor = tlEnd;
      return item;
    });
  }, [editor.segments]);

  const totalDuration = useMemo(() => {
    const last = computedSegments[computedSegments.length - 1];
    return Math.max(0.5, last ? last.tlEnd : 1.0);
  }, [computedSegments]);

  const activeSegmentAtPlayhead = useMemo(() => {
    if (computedSegments.length === 0) return null;
    // Prefer the incoming segment during an xfade overlap so the playhead tracks the arriving cut
    for (let i = computedSegments.length - 1; i >= 0; i--) {
      const s = computedSegments[i];
      if (playhead >= s.tlStart && playhead < s.tlEnd) return s;
    }
    return computedSegments[computedSegments.length - 1];
  }, [computedSegments, playhead]);

  const selectedSegment = useMemo(
    () => computedSegments.find((s) => s.id === selectedSegId) || computedSegments[0] || null,
    [computedSegments, selectedSegId]
  );

  const selectedLayerClip = useMemo(
    () => videoLayers.find((c) => c.id === selectedLayerClipId) || null,
    [videoLayers, selectedLayerClipId]
  );

  const selectedText = useMemo(
    () => editor.text_overlays.find((t) => t.id === selectedTextId) || null,
    [editor.text_overlays, selectedTextId]
  );

  // Persist editor_config with 500ms debounce
  const scheduleSave = useCallback(
    (nextCfg: EditorTimelineConfig) => {
      setSaveState("dirty");
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      saveTimerRef.current = setTimeout(async () => {
        saveTimerRef.current = null;
        setSaveState("saving");
        try {
          const updated = await api.updateClip(clip.id, { editor_config: nextCfg });
          onClipUpdated(updated);
          setSaveState("saved");
        } catch {
          setSaveState("dirty");
        }
      }, 500);
    },
    [clip.id, onClipUpdated]
  );

  useEffect(() => {
    return () => {
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      if (wmSaveTimerRef.current) clearTimeout(wmSaveTimerRef.current);
    };
  }, []);

  const commitChange = useCallback(
    (updater: (prev: EditorTimelineConfig) => EditorTimelineConfig, recordHistory = true) => {
      setEditor((prev) => {
        const next = updater(prev);
        if (recordHistory) {
          setHistoryPast((h) => [...h.slice(-29), prev]);
          setHistoryFuture([]);
        }
        scheduleSave(next);
        return next;
      });
    },
    [scheduleSave]
  );

  const handleUndo = useCallback(() => {
    setHistoryPast((past) => {
      if (past.length === 0) return past;
      const previous = past[past.length - 1];
      setHistoryFuture((f) => [editor, ...f.slice(0, 29)]);
      setEditor(previous);
      scheduleSave(previous);
      return past.slice(0, -1);
    });
  }, [editor, scheduleSave]);

  const handleRedo = useCallback(() => {
    setHistoryFuture((future) => {
      if (future.length === 0) return future;
      const next = future[0];
      setHistoryPast((p) => [...p.slice(-29), editor]);
      setEditor(next);
      scheduleSave(next);
      return future.slice(1);
    });
  }, [editor, scheduleSave]);

  const flashToast = (msg: string) => {
    setStatusToast(msg);
    setTimeout(() => setStatusToast(""), 2200);
  };

  // --- Video & Canvas Preview Sync ---
  const mapPlayheadToSource = useCallback(
    (tlTime: number): { seg: ComputedSegment; srcTime: number } | null => {
      if (computedSegments.length === 0) return null;
      const clamped = Math.max(0, Math.min(totalDuration - 0.01, tlTime));
      let seg = computedSegments[computedSegments.length - 1];
      for (let i = computedSegments.length - 1; i >= 0; i--) {
        if (clamped >= computedSegments[i].tlStart && clamped < computedSegments[i].tlEnd) {
          seg = computedSegments[i];
          break;
        }
      }
      const srcTime = seg.source_start + (clamped - seg.tlStart) * (seg.speed || 1.0);
      return { seg, srcTime: Math.min(seg.source_end, Math.max(seg.source_start, srcTime)) };
    },
    [computedSegments, totalDuration]
  );

  // Sync secondary hidden <video> element for live V2/V3 layer compositing & V1 xfade transition preview
  const syncSecondaryVideo = useCallback(
    (tlTime: number, playing: boolean) => {
      const ovVid = overlayVideoRef.current;
      if (!ovVid) return;

      // Priority 1: topmost active visible overlay clip on V2/V3/...
      const activeLayers = videoLayers
        .filter((lv) => {
          if (layerTrackCtrl[lv.track]?.hidden) return false;
          const dur = Math.max(0.1, (lv.source_end - lv.source_start) / Math.max(0.5, lv.speed || 1));
          return tlTime >= lv.timeline_start && tlTime <= lv.timeline_start + dur;
        })
        .sort((a, b) => a.track - b.track);

      if (activeLayers.length > 0) {
        const topOv = activeLayers[activeLayers.length - 1];
        const spd = Math.max(0.5, Math.min(2.0, topOv.speed || 1));
        const targetT = Math.min(
          topOv.source_end,
          Math.max(topOv.source_start, topOv.source_start + (tlTime - topOv.timeline_start) * spd)
        );
        if (Math.abs(ovVid.currentTime - targetT) > (playing ? 0.28 : 0.04)) {
          ovVid.currentTime = targetT;
        }
        ovVid.playbackRate = spd;
        if (playing && ovVid.paused) {
          ovVid.play().catch(() => {});
        } else if (!playing && !ovVid.paused) {
          ovVid.pause();
        }
        return;
      }

      // Priority 2: outgoing segment during an active V1 transition overlap
      for (let i = computedSegments.length - 1; i >= 1; i--) {
        const s = computedSegments[i];
        if (s.trOverlap > 0.05 && tlTime >= s.tlStart && tlTime < s.tlStart + s.trOverlap) {
          const prevSeg = computedSegments[i - 1];
          const spd = Math.max(0.5, Math.min(2.0, prevSeg.speed || 1));
          const targetT = Math.min(
            prevSeg.source_end,
            Math.max(prevSeg.source_start, prevSeg.source_start + (tlTime - prevSeg.tlStart) * spd)
          );
          if (Math.abs(ovVid.currentTime - targetT) > (playing ? 0.25 : 0.04)) {
            ovVid.currentTime = targetT;
          }
          ovVid.playbackRate = spd;
          if (playing && ovVid.paused) {
            ovVid.play().catch(() => {});
          } else if (!playing && !ovVid.paused) {
            ovVid.pause();
          }
          return;
        }
      }

      if (!ovVid.paused) ovVid.pause();
    },
    [videoLayers, layerTrackCtrl, computedSegments]
  );

  // Sync External Audio (Voiceover / Uploaded MP3) & BGM <audio> elements in real time!
  const syncExternalAudios = useCallback(
    (tlTime: number, playing: boolean) => {
      const extEl = extAudioRef.current;
      if (extEl) {
        const extStart = editor.audio.ext_start || 0;
        const extVol = Math.max(0, Math.min(1, editor.audio.ext_volume ?? 1));
        extEl.muted = trackCtrl.audioMuted || extVol < 0.01;
        extEl.volume = extVol;
        if (playing && clip.ext_audio_url && tlTime >= extStart) {
          const targetT = Math.max(0, tlTime - extStart);
          const hasEnd = Number.isFinite(extEl.duration) && extEl.duration > 0.1;
          if (hasEnd && targetT >= extEl.duration - 0.05) {
            if (!extEl.paused) extEl.pause();
          } else {
            if (Math.abs(extEl.currentTime - targetT) > 0.28) {
              try {
                extEl.currentTime = targetT;
              } catch {
                // ignore until metadata loads
              }
            }
            if (extEl.paused) {
              extEl.play().catch(() => {});
            }
          }
        } else {
          if (!extEl.paused) extEl.pause();
          if (!playing && clip.ext_audio_url && extEl.readyState >= 1) {
            const targetT = Math.max(0, tlTime - extStart);
            const hasEnd = Number.isFinite(extEl.duration) && extEl.duration > 0.1;
            const clampedT = hasEnd ? Math.min(extEl.duration, targetT) : targetT;
            if (Math.abs(extEl.currentTime - clampedT) > 0.08) {
              try {
                extEl.currentTime = clampedT;
              } catch {
                // ignore
              }
            }
          }
        }
      }

      const bgmEl = bgmAudioRef.current;
      if (bgmEl) {
        const bgmStart = editor.audio.bgm_start || 0;
        const bgmVol = Math.max(0, Math.min(1, editor.audio.bgm_volume ?? 0.18));
        bgmEl.muted = trackCtrl.audioMuted || bgmVol < 0.01;
        bgmEl.volume = bgmVol;
        if (playing && clip.bgm_url && tlTime >= bgmStart) {
          const rawT = Math.max(0, tlTime - bgmStart);
          const hasDur = Number.isFinite(bgmEl.duration) && bgmEl.duration > 0.1;
          const targetT = hasDur ? rawT % bgmEl.duration : rawT;
          if (Math.abs(bgmEl.currentTime - targetT) > 0.32) {
            try {
              bgmEl.currentTime = targetT;
            } catch {
              // ignore
            }
          }
          if (bgmEl.paused) {
            bgmEl.play().catch(() => {});
          }
        } else {
          if (!bgmEl.paused) bgmEl.pause();
          if (!playing && clip.bgm_url && bgmEl.readyState >= 1) {
            const rawT = Math.max(0, tlTime - bgmStart);
            const hasDur = Number.isFinite(bgmEl.duration) && bgmEl.duration > 0.1;
            const targetT = hasDur ? rawT % bgmEl.duration : rawT;
            if (Math.abs(bgmEl.currentTime - targetT) > 0.08) {
              try {
                bgmEl.currentTime = targetT;
              } catch {
                // ignore
              }
            }
          }
        }
      }
    },
    [
      clip.ext_audio_url,
      clip.bgm_url,
      editor.audio.ext_start,
      editor.audio.ext_volume,
      editor.audio.bgm_start,
      editor.audio.bgm_volume,
      trackCtrl.audioMuted,
    ]
  );

  const seekTimeline = useCallback(
    (tlTime: number) => {
      const clamped = Math.max(0, Math.min(totalDuration, tlTime));
      setPlayhead(clamped);
      const mapped = mapPlayheadToSource(clamped);
      const vid = videoRef.current;
      if (vid && mapped) {
        vid.currentTime = mapped.srcTime;
        vid.playbackRate = mapped.seg.speed || 1.0;
        vid.muted = trackCtrl.videoMuted || mapped.seg.mute;
        vid.volume = Math.max(0, Math.min(1, mapped.seg.volume * (editor.audio.orig_volume ?? 1)));
      }
      syncSecondaryVideo(clamped, false);
      syncExternalAudios(clamped, false);
    },
    [
      totalDuration,
      mapPlayheadToSource,
      editor.audio.orig_volume,
      trackCtrl.videoMuted,
      syncSecondaryVideo,
      syncExternalAudios,
    ]
  );

  // Instant audio mute & volume sync while playing or paused (V1 + External Audio + BGM)
  useEffect(() => {
    const vid = videoRef.current;
    if (vid) {
      vid.muted = trackCtrl.videoMuted || Boolean(activeSegmentAtPlayhead?.mute);
      const segVol = activeSegmentAtPlayhead?.volume ?? 1;
      vid.volume = Math.max(0, Math.min(1, segVol * (editor.audio.orig_volume ?? 1)));
    }
    const extEl = extAudioRef.current;
    if (extEl) {
      const extVol = Math.max(0, Math.min(1, editor.audio.ext_volume ?? 1));
      extEl.muted = trackCtrl.audioMuted || extVol < 0.01;
      extEl.volume = extVol;
    }
    const bgmEl = bgmAudioRef.current;
    if (bgmEl) {
      const bgmVol = Math.max(0, Math.min(1, editor.audio.bgm_volume ?? 0.18));
      bgmEl.muted = trackCtrl.audioMuted || bgmVol < 0.01;
      bgmEl.volume = bgmVol;
    }
  }, [
    trackCtrl.videoMuted,
    trackCtrl.audioMuted,
    activeSegmentAtPlayhead?.mute,
    activeSegmentAtPlayhead?.volume,
    editor.audio.orig_volume,
    editor.audio.ext_volume,
    editor.audio.bgm_volume,
  ]);

  // Draw current frame onto 9:16 preview canvas (matching FFmpeg output pixel-for-pixel!)
  const drawFrame = useCallback(() => {
    const canvas = canvasRef.current;
    const vid = videoRef.current;
    if (!canvas || !vid || vid.readyState < 2) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const W = canvas.width;
    const H = canvas.height;
    const tlNow = playheadRef.current;

    ctx.save();
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, W, H);

    // Build shared CSS color grading + raw-to-edited enhance filter
    const presetMeta = COLOR_PRESETS.find((p) => p.id === editor.color.preset);
    const enhanceCss = getEnhanceCssFilter(reframe.enhance_preset);
    const bVal = 1 + (editor.color.brightness || 0) * 1.6;
    const cVal = editor.color.contrast || 1;
    const sVal = editor.color.preset === "bw" ? 0 : editor.color.saturation ?? 1;
    const filterParts: string[] = [];
    if (enhanceCss && enhanceCss !== "none") filterParts.push(enhanceCss);
    if (presetMeta?.css) filterParts.push(presetMeta.css);
    if (Math.abs(bVal - 1) > 0.01) filterParts.push(`brightness(${bVal.toFixed(2)})`);
    if (Math.abs(cVal - 1) > 0.01) filterParts.push(`contrast(${cVal.toFixed(2)})`);
    if (editor.color.preset !== "bw" && Math.abs(sVal - 1) > 0.01) {
      filterParts.push(`saturate(${sVal.toFixed(2)})`);
    }
    const baseFilterStr = filterParts.length > 0 ? filterParts.join(" ") : "none";

    // Helper: draw any reframed video layer with zoom, pan, extra slide offset, and alpha
    const drawReframedSource = (
      srcVid: HTMLVideoElement,
      zoomVal: number,
      panXVal: number,
      panYVal: number,
      alphaVal: number,
      extraOffX = 0,
      extraOffY = 0
    ) => {
      if (alphaVal <= 0.005 || srcVid.readyState < 2) return;
      const svw = srcVid.videoWidth || 1920;
      const svh = srcVid.videoHeight || 1080;
      ctx.save();
      ctx.filter = baseFilterStr;
      ctx.globalAlpha = Math.max(0, Math.min(1, alphaVal));
      const z = Math.max(0.5, Math.min(2.5, zoomVal));
      const tx = panXVal * W + extraOffX;
      const ty = panYVal * H + extraOffY;
      if (Math.abs(tx) > 0.5 || Math.abs(ty) > 0.5 || Math.abs(z - 1.0) > 0.002) {
        ctx.translate(W / 2 + tx, H / 2 + ty);
        ctx.scale(z, z);
        ctx.translate(-W / 2, -H / 2);
      }

      if (reframe.mode === "split_screen" || reframe.mode === "podcast_split") {
        const topH = Math.round(H * reframe.split_ratio);
        const botH = H - topH;
        const fc = reframe.facecam_box;
        const gp = reframe.gameplay_box;
        drawCoverImage(ctx, srcVid, fc.x * svw, fc.y * svh, fc.w * svw, fc.h * svh, 0, 0, W, topH);
        drawCoverImage(ctx, srcVid, gp.x * svw, gp.y * svh, gp.w * svw, gp.h * svh, 0, topH, W, botH);
      } else if (reframe.mode === "talking_head") {
        ctx.save();
        ctx.filter = `${baseFilterStr === "none" ? "" : baseFilterStr + " "}blur(18px) brightness(0.85)`;
        drawCoverImage(ctx, srcVid, 0, 0, svw, svh, -20, -20, W + 40, H + 40);
        ctx.restore();
        const cardW = Math.round(W * 0.86);
        const cardH = Math.round(H * 0.56);
        const fb = reframe.frame_border || "none";
        const padLR = fb === "polaroid" ? Math.round(W * 0.024) : Math.round(W * 0.011);
        const padTop = padLR;
        const padBot = fb === "polaroid" ? Math.round(H * 0.048) : padLR;
        const frameColor =
          fb === "polaroid"
            ? "#FAF8F5"
            : fb === "neon_lime"
              ? "#B8FF00"
              : fb === "neon_cyan"
                ? "#00E5FF"
                : fb === "gold_glow"
                  ? "#FFD54F"
                  : "#FFFFFF";
        const fx = Math.round((W - (cardW + padLR * 2)) / 2);
        const fy = Math.round((H - (cardH + padTop + padBot)) / 2);
        ctx.fillStyle = frameColor;
        ctx.fillRect(fx, fy, cardW + padLR * 2, cardH + padTop + padBot);
        drawCoverImage(ctx, srcVid, 0, 0, svw, svh, fx + padLR, fy + padTop, cardW, cardH);
      } else if (reframe.mode === "blur_fit") {
        ctx.save();
        ctx.filter = `${baseFilterStr === "none" ? "" : baseFilterStr + " "}blur(16px)`;
        drawCoverImage(ctx, srcVid, 0, 0, svw, svh, -20, -20, W + 40, H + 40);
        ctx.restore();
        const fitScale = Math.min(W / svw, H / svh);
        const fgW = Math.round(svw * fitScale);
        const fgH = Math.round(svh * fitScale);
        ctx.drawImage(
          srcVid,
          0,
          0,
          svw,
          svh,
          Math.round((W - fgW) / 2),
          Math.round((H - fgH) / 2),
          fgW,
          fgH
        );
      } else {
        const coverScale = Math.max(W / svw, H / svh);
        const covW = svw * coverScale;
        const covH = svh * coverScale;
        ctx.drawImage(srcVid, 0, 0, svw, svh, (W - covW) / 2, (H - covH) / 2, covW, covH);
      }
      ctx.restore();
    };

    // 1. Draw V1 Main Video Track (with live V1 transition effect when inside overlap!)
    if (!trackCtrl.videoHidden) {
      const curSeg = activeSegmentAtPlayhead;
      const curIdx = curSeg ? computedSegments.findIndex((s) => s.id === curSeg.id) : -1;
      const localT = curSeg ? Math.max(0, tlNow - curSeg.tlStart) : 0;
      const tr = evaluateSegmentTransform(curSeg, localT);

      const inTransition =
        curSeg &&
        curIdx > 0 &&
        curSeg.trOverlap > 0.05 &&
        curSeg.transition_in &&
        curSeg.transition_in !== "none" &&
        tlNow >= curSeg.tlStart &&
        tlNow < curSeg.tlStart + curSeg.trOverlap;

      if (inTransition && curSeg) {
        const p = Math.max(0, Math.min(1, (tlNow - curSeg.tlStart) / curSeg.trOverlap));
        const prevSeg = computedSegments[curIdx - 1];
        const prevTr = evaluateSegmentTransform(prevSeg, Math.max(0, tlNow - prevSeg.tlStart));
        const ovVid = overlayVideoRef.current;
        const prevVid = ovVid && ovVid.readyState >= 2 ? ovVid : vid;
        const tType = curSeg.transition_in || "fade";

        if (tType === "fade") {
          drawReframedSource(prevVid, prevTr.zoom, prevTr.panX, prevTr.panY, prevTr.opacity * (1 - p));
          drawReframedSource(vid, tr.zoom, tr.panX, tr.panY, tr.opacity * p);
        } else if (tType === "fadeblack" || tType === "fadewhite") {
          if (p < 0.5) {
            drawReframedSource(prevVid, prevTr.zoom, prevTr.panX, prevTr.panY, prevTr.opacity * (1 - p * 2));
          } else {
            drawReframedSource(vid, tr.zoom, tr.panX, tr.panY, tr.opacity * ((p - 0.5) * 2));
          }
          const flashAlpha = 1 - Math.abs(p - 0.5) * 2;
          ctx.fillStyle = tType === "fadewhite" ? `rgba(255,255,255,${flashAlpha.toFixed(3)})` : `rgba(0,0,0,${flashAlpha.toFixed(3)})`;
          ctx.fillRect(0, 0, W, H);
        } else if (tType === "slideleft" || tType === "smoothleft") {
          drawReframedSource(prevVid, prevTr.zoom, prevTr.panX, prevTr.panY, prevTr.opacity, -p * W, 0);
          drawReframedSource(vid, tr.zoom, tr.panX, tr.panY, tr.opacity, (1 - p) * W, 0);
        } else if (tType === "slideright" || tType === "smoothright") {
          drawReframedSource(prevVid, prevTr.zoom, prevTr.panX, prevTr.panY, prevTr.opacity, p * W, 0);
          drawReframedSource(vid, tr.zoom, tr.panX, tr.panY, tr.opacity, -(1 - p) * W, 0);
        } else if (tType === "wipeleft" || tType === "wiperight") {
          drawReframedSource(prevVid, prevTr.zoom, prevTr.panX, prevTr.panY, prevTr.opacity);
          ctx.save();
          ctx.beginPath();
          if (tType === "wipeleft") {
            ctx.rect(W * (1 - p), 0, W * p, H);
          } else {
            ctx.rect(0, 0, W * p, H);
          }
          ctx.clip();
          drawReframedSource(vid, tr.zoom, tr.panX, tr.panY, tr.opacity);
          ctx.restore();
        } else if (tType === "circleopen") {
          drawReframedSource(prevVid, prevTr.zoom, prevTr.panX, prevTr.panY, prevTr.opacity);
          ctx.save();
          ctx.beginPath();
          const maxR = Math.hypot(W / 2, H / 2);
          ctx.arc(W / 2, H / 2, maxR * p, 0, Math.PI * 2);
          ctx.clip();
          drawReframedSource(vid, tr.zoom, tr.panX, tr.panY, tr.opacity);
          ctx.restore();
        } else if (tType === "zoomin") {
          drawReframedSource(prevVid, prevTr.zoom * (1 + p * 0.35), prevTr.panX, prevTr.panY, prevTr.opacity * (1 - p));
          drawReframedSource(vid, tr.zoom * (0.85 + p * 0.15), tr.panX, tr.panY, tr.opacity * p);
        } else {
          drawReframedSource(vid, tr.zoom, tr.panX, tr.panY, tr.opacity);
        }
      } else {
        drawReframedSource(vid, tr.zoom, tr.panX, tr.panY, tr.opacity);
      }
    }

    // 2. Composite Multi-Layer Video Tracks (V2, V3, ...) bottom-to-top!
    const ovVidEl = overlayVideoRef.current;
    const activeLayers = videoLayers
      .filter((lv) => {
        if (layerTrackCtrl[lv.track]?.hidden) return false;
        const dur = Math.max(0.1, (lv.source_end - lv.source_start) / Math.max(0.5, lv.speed || 1));
        return tlNow >= lv.timeline_start && tlNow <= lv.timeline_start + dur;
      })
      .sort((a, b) => a.track - b.track);

    for (const lv of activeLayers) {
      const spd = Math.max(0.5, Math.min(2.0, lv.speed || 1));
      const ovDur = Math.max(0.1, (lv.source_end - lv.source_start) / spd);
      const localT = Math.max(0, tlNow - lv.timeline_start);
      const fi = Math.min(Math.max(0, lv.fade_in ?? 0.35), ovDur * 0.48);
      const fo = Math.min(Math.max(0, lv.fade_out ?? 0.35), ovDur * 0.48);
      const trIn = lv.transition_in || "fade";
      const trOut = lv.transition_out || "fade";

      let alpha = Math.max(0, Math.min(1, lv.opacity ?? 1));
      let offX = 0;
      let offY = 0;
      if (fi > 0.03 && localT < fi && trIn !== "none") {
        const p = Math.max(0, Math.min(1, localT / fi));
        alpha *= p;
        if (trIn === "slideleft") offX = (1 - p) * W;
        else if (trIn === "slideright") offX = -(1 - p) * W;
        else if (trIn === "slideup") offY = (1 - p) * H;
      }
      if (fo > 0.03 && localT > ovDur - fo && trOut !== "none") {
        const p = Math.max(0, Math.min(1, (localT - (ovDur - fo)) / fo));
        alpha *= 1 - p;
        if (trOut === "slideleft") offX = -p * W;
        else if (trOut === "slideright") offX = p * W;
        else if (trOut === "slidedown") offY = p * H;
      }

      const layerVid = ovVidEl && ovVidEl.readyState >= 2 ? ovVidEl : vid;
      drawReframedSource(layerVid, lv.zoom || 1, lv.pan_x || 0, lv.pan_y || 0, alpha, offX, offY);
    }

    // Optional canvas frame border preview
    const borderMeta = FRAME_BORDERS.find((b) => b.id === (reframe.frame_border || "none"));
    if (borderMeta && borderMeta.id !== "none" && !(borderMeta.id === "polaroid" && reframe.mode === "talking_head")) {
      ctx.save();
      ctx.filter = "none";
      const bw = Math.max(4, Math.round(W * 0.012));
      ctx.strokeStyle = borderMeta.color;
      ctx.lineWidth = bw;
      ctx.strokeRect(bw / 2, bw / 2, W - bw, H - bw);
      ctx.restore();
    }

    ctx.restore();

    // Live Fade In / Fade Out simulation
    const fi = editor.audio.fade_in || 0;
    const fo = editor.audio.fade_out || 0;
    let fadeAlpha = 0;
    if (fi > 0.05 && tlNow < fi) {
      fadeAlpha = Math.max(0, 1 - tlNow / fi);
    } else if (fo > 0.05 && tlNow > totalDuration - fo) {
      fadeAlpha = Math.max(0, 1 - (totalDuration - tlNow) / fo);
    }
    if (fadeAlpha > 0.01) {
      ctx.fillStyle = `rgba(0,0,0,${Math.min(1, fadeAlpha).toFixed(3)})`;
      ctx.fillRect(0, 0, W, H);
    }
  }, [
    reframe,
    editor.color,
    editor.audio.fade_in,
    editor.audio.fade_out,
    activeSegmentAtPlayhead,
    computedSegments,
    videoLayers,
    layerTrackCtrl,
    totalDuration,
    trackCtrl.videoHidden,
  ]);

  // Playback animation loop across multiple edited segments
  useEffect(() => {
    const vid = videoRef.current;
    if (!vid) return;

    let rafId = 0;
    if (isPlaying) {
      const mapped = mapPlayheadToSource(playheadRef.current);
      if (mapped) {
        if (Math.abs(vid.currentTime - mapped.srcTime) > 0.22) {
          vid.currentTime = mapped.srcTime;
        }
        vid.playbackRate = mapped.seg.speed || 1.0;
        vid.muted = trackCtrl.videoMuted || mapped.seg.mute;
        vid.volume = Math.max(0, Math.min(1, mapped.seg.volume * (editor.audio.orig_volume ?? 1)));
        vid.play().catch(() => setIsPlaying(false));
        syncExternalAudios(playheadRef.current, true);
      }

      const tick = () => {
        const curMapped = mapPlayheadToSource(playheadRef.current);
        if (!curMapped) {
          setIsPlaying(false);
          return;
        }
        const seg = curMapped.seg;
        const spd = seg.speed || 1.0;
        const srcNow = vid.currentTime;
        const segIdx = computedSegments.findIndex((s) => s.id === seg.id);
        const nextSeg = computedSegments[segIdx + 1];
        const nextTriggerTime = nextSeg ? nextSeg.tlStart : seg.tlEnd;
        const curTlEst = seg.tlStart + Math.max(0, srcNow - seg.source_start) / spd;
        if (srcNow >= seg.source_end - 0.04 || (nextSeg && curTlEst >= nextTriggerTime - 0.02 && nextSeg.trOverlap > 0.05)) {
          if (nextSeg) {
            setPlayhead(nextSeg.tlStart);
            vid.currentTime = nextSeg.source_start;
            vid.playbackRate = nextSeg.speed || 1.0;
            vid.muted = trackCtrl.videoMuted || nextSeg.mute;
            vid.volume = Math.max(0, Math.min(1, nextSeg.volume * (editor.audio.orig_volume ?? 1)));
            syncSecondaryVideo(nextSeg.tlStart, true);
            syncExternalAudios(nextSeg.tlStart, true);
          } else {
            vid.pause();
            overlayVideoRef.current?.pause();
            extAudioRef.current?.pause();
            bgmAudioRef.current?.pause();
            setIsPlaying(false);
            setPlayhead(0);
            return;
          }
        } else {
          const clampedTl = Math.min(totalDuration, curTlEst);
          setPlayhead(clampedTl);
          syncSecondaryVideo(clampedTl, true);
          syncExternalAudios(clampedTl, true);
        }
        drawFrame();
        rafId = requestAnimationFrame(tick);
      };
      rafId = requestAnimationFrame(tick);
      return () => {
        cancelAnimationFrame(rafId);
        extAudioRef.current?.pause();
        bgmAudioRef.current?.pause();
      };
    } else {
      vid.pause();
      overlayVideoRef.current?.pause();
      extAudioRef.current?.pause();
      bgmAudioRef.current?.pause();
      drawFrame();
    }
  }, [
    isPlaying,
    computedSegments,
    mapPlayheadToSource,
    totalDuration,
    drawFrame,
    editor.audio.orig_volume,
    trackCtrl.videoMuted,
    syncSecondaryVideo,
    syncExternalAudios,
  ]);

  useEffect(() => {
    if (!isPlaying) {
      syncSecondaryVideo(playhead, false);
      drawFrame();
    }
  }, [playhead, reframe, editor.color, editor.segments, editor.video_layers, isPlaying, drawFrame, syncSecondaryVideo]);

  // Live remapped subtitle preview at current playhead
  const activeSubtitlePreview = useMemo<{ text: string; isGuide: boolean }>(() => {
    if (!reframe.burn_subtitles || !activeSegmentAtPlayhead) return { text: "", isGuide: false };
    const mapped = mapPlayheadToSource(playhead);
    if (!mapped) return { text: "", isGuide: false };
    const srcT = mapped.srcTime;
    const hit = project.transcript.find((s) => srcT >= s.start_time && srcT <= s.end_time);
    if (hit) {
      if (hit.words && hit.words.length > 0) {
        const idx = hit.words.findIndex((w) => srcT >= w.start && srcT <= w.end);
        const center = idx >= 0 ? idx : 0;
        const chunkIdx = Math.floor(center / 4) * 4;
        return {
          text: hit.words
            .slice(chunkIdx, chunkIdx + 4)
            .map((w) => w.word)
            .join(" ")
            .toUpperCase(),
          isGuide: false,
        };
      }
      return { text: hit.text.slice(0, 42).toUpperCase(), isGuide: false };
    }

    // Never show placeholder text during playback or outside subtitle editing mode
    const isEditingSubtitle =
      !isPlaying && (canvasSel.kind === "subtitle" || inspectorTab === "subtitle");
    if (!isEditingSubtitle) return { text: "", isGuide: false };

    // Use nearest real transcript line from this clip as a positioning guide when paused on silence
    const nearestInClip =
      project.transcript.find(
        (s) => s.end_time >= activeSegmentAtPlayhead.source_start && s.start_time <= activeSegmentAtPlayhead.source_end
      ) || project.transcript[0];
    if (nearestInClip) {
      const sample =
        nearestInClip.words && nearestInClip.words.length > 0
          ? nearestInClip.words
              .slice(0, 4)
              .map((w) => w.word)
              .join(" ")
          : nearestInClip.text.slice(0, 36);
      return { text: sample.toUpperCase(), isGuide: true };
    }
    return { text: "SUBTITLE POSITION", isGuide: true };
  }, [
    reframe.burn_subtitles,
    activeSegmentAtPlayhead,
    mapPlayheadToSource,
    playhead,
    project.transcript,
    isPlaying,
    canvasSel.kind,
    inspectorTab,
  ]);
  const activeSubtitleText = activeSubtitlePreview.text;

  // --- Segment & Overlay Mutators ---
  const handleUpdateSegment = useCallback(
    (id: string, patch: Partial<EditorVideoSegment>, record = true) => {
      commitChange(
        (prev) => ({
          ...prev,
          segments: prev.segments.map((s) => (s.id === id ? { ...s, ...patch } : s)),
        }),
        record
      );
    },
    [commitChange]
  );

  // --- CapCut-Style Keyframe Animation Helpers ---
  const selectedSegLocalTime = useMemo(() => {
    if (!selectedSegment) return 0;
    return Number(
      Math.max(0, Math.min(selectedSegment.tlDuration, playhead - selectedSegment.tlStart)).toFixed(2)
    );
  }, [selectedSegment, playhead]);

  const selectedSegKeyframes = useMemo(() => {
    return [...(selectedSegment?.keyframes || [])].sort((a, b) => a.time - b.time);
  }, [selectedSegment]);

  const activeKeyframe = useMemo(() => {
    return (
      selectedSegKeyframes.find((k) => Math.abs(k.time - selectedSegLocalTime) <= 0.16) || null
    );
  }, [selectedSegKeyframes, selectedSegLocalTime]);

  const liveTransform = useMemo(
    () => evaluateSegmentTransform(selectedSegment, selectedSegLocalTime),
    [selectedSegment, selectedSegLocalTime]
  );

  // Source cover ratio vs output viewport (e.g. 16:9 on 9:16 => widthRatio ~3.16, safe pan up to ±1.08!)
  const centerPanMetrics = useMemo(() => {
    const srcW = project.width || 1920;
    const srcH = project.height || 1080;
    const coverScale = Math.max(vp.outW / srcW, vp.outH / srcH);
    const widthRatio = (srcW * coverScale) / vp.outW;
    const heightRatio = (srcH * coverScale) / vp.outH;
    const z = Math.max(0.5, Math.min(2.5, liveTransform.zoom || 1));
    const maxSafePanX = Math.max(0, (widthRatio * z - 1) / 2);
    const maxSafePanY = Math.max(0, (heightRatio * z - 1) / 2);
    const sliderMaxX = Number(
      Math.min(2.0, Math.max(1.0, Math.ceil((maxSafePanX + 0.12) * 10) / 10)).toFixed(2)
    );
    const sliderMaxY = Number(
      Math.min(2.0, Math.max(1.0, Math.ceil((maxSafePanY + 0.12) * 10) / 10)).toFixed(2)
    );
    return { widthRatio, heightRatio, maxSafePanX, maxSafePanY, sliderMaxX, sliderMaxY };
  }, [project.width, project.height, vp.outW, vp.outH, liveTransform.zoom]);

  const handleSetSegmentTransform = useCallback(
    (
      segId: string,
      localTime: number,
      patch: Partial<{ zoom: number; pan_x: number; pan_y: number; opacity: number }>,
      record = true
    ) => {
      commitChange(
        (prev) => ({
          ...prev,
          segments: prev.segments.map((s) => {
            if (s.id !== segId) return s;
            const kfs = s.keyframes || [];
            if (kfs.length === 0) {
              return { ...s, ...patch };
            }
            const t = Number(Math.max(0, localTime).toFixed(2));
            const cur = evaluateSegmentTransform(s, t);
            const existingIdx = kfs.findIndex((k) => Math.abs(k.time - t) <= 0.16);
            if (existingIdx >= 0) {
              const nextKfs = kfs.map((k, i) =>
                i === existingIdx ? { ...k, ...patch } : k
              );
              return { ...s, keyframes: nextKfs };
            }
            const newKf: EditorKeyframe = {
              id: uid("kf"),
              time: t,
              zoom: Number((patch.zoom ?? cur.zoom).toFixed(3)),
              pan_x: Number((patch.pan_x ?? cur.panX).toFixed(3)),
              pan_y: Number((patch.pan_y ?? cur.panY).toFixed(3)),
              opacity: Number((patch.opacity ?? cur.opacity).toFixed(3)),
              easing: "ease_in_out",
            };
            return {
              ...s,
              keyframes: [...kfs, newKf].sort((a, b) => a.time - b.time),
            };
          }),
        }),
        record
      );
    },
    [commitChange]
  );

  const handleToggleKeyframe = useCallback(() => {
    if (!selectedSegment) return;
    if (trackCtrl.videoLocked) {
      flashToast("Track V1 Video terkunci — buka kunci untuk mengatur keyframe.");
      return;
    }
    if (activeKeyframe) {
      commitChange((prev) => ({
        ...prev,
        segments: prev.segments.map((s) =>
          s.id === selectedSegment.id
            ? { ...s, keyframes: (s.keyframes || []).filter((k) => k.id !== activeKeyframe.id) }
            : s
        ),
      }));
      flashToast("Keyframe dihapus.");
      return;
    }
    const newKf: EditorKeyframe = {
      id: uid("kf"),
      time: selectedSegLocalTime,
      zoom: Number(liveTransform.zoom.toFixed(3)),
      pan_x: Number(liveTransform.panX.toFixed(3)),
      pan_y: Number(liveTransform.panY.toFixed(3)),
      opacity: Number(liveTransform.opacity.toFixed(3)),
      easing: "ease_in_out",
    };
    commitChange((prev) => ({
      ...prev,
      segments: prev.segments.map((s) =>
        s.id === selectedSegment.id
          ? { ...s, keyframes: [...(s.keyframes || []), newKf].sort((a, b) => a.time - b.time) }
          : s
      ),
    }));
    flashToast(`Keyframe ditambahkan di ${formatTime(selectedSegment.tlStart + selectedSegLocalTime)}`);
  }, [selectedSegment, activeKeyframe, selectedSegLocalTime, liveTransform, commitChange, trackCtrl.videoLocked]);

  const handleJumpKeyframe = useCallback(
    (dir: -1 | 1) => {
      if (!selectedSegment || selectedSegKeyframes.length === 0) return;
      const curT = selectedSegLocalTime;
      const target =
        dir < 0
          ? [...selectedSegKeyframes].reverse().find((k) => k.time < curT - 0.12)
          : selectedSegKeyframes.find((k) => k.time > curT + 0.12);
      if (target) {
        seekTimeline(selectedSegment.tlStart + target.time);
      }
    },
    [selectedSegment, selectedSegKeyframes, selectedSegLocalTime, seekTimeline]
  );

  const handleToggleKeyframeEasing = useCallback(() => {
    if (!selectedSegment || selectedSegKeyframes.length === 0) return;
    const nextEasing: "linear" | "ease_in_out" =
      (activeKeyframe?.easing || selectedSegKeyframes[0]?.easing || "ease_in_out") === "ease_in_out"
        ? "linear"
        : "ease_in_out";
    commitChange((prev) => ({
      ...prev,
      segments: prev.segments.map((s) => {
        if (s.id !== selectedSegment.id) return s;
        return {
          ...s,
          keyframes: (s.keyframes || []).map((k) =>
            activeKeyframe ? (k.id === activeKeyframe.id ? { ...k, easing: nextEasing } : k) : { ...k, easing: nextEasing }
          ),
        };
      }),
    }));
    flashToast(`Kurva keyframe: ${nextEasing === "ease_in_out" ? "Ease In-Out (Halus)" : "Linear"}`);
  }, [selectedSegment, selectedSegKeyframes, activeKeyframe, commitChange]);

  const handleApplyKeyframePreset = useCallback(
    (preset: "zoom_in" | "zoom_out" | "punch_in" | "pan_lr" | "fade_in" | "clear") => {
      if (!selectedSegment) return;
      if (trackCtrl.videoLocked) {
        flashToast("Track V1 Video terkunci — buka kunci untuk menerapkan animasi.");
        return;
      }
      const dur = Number(Math.max(0.5, selectedSegment.tlDuration).toFixed(2));
      if (preset === "clear") {
        handleUpdateSegment(selectedSegment.id, {
          zoom: 1.0,
          pan_x: 0.0,
          pan_y: 0.0,
          opacity: 1.0,
          keyframes: [],
        });
        flashToast("Animasi & keyframe direset.");
        return;
      }
      let kfs: EditorKeyframe[] = [];
      if (preset === "zoom_in") {
        kfs = [
          { id: uid("kf"), time: 0, zoom: 1.0, pan_x: 0, pan_y: 0, opacity: 1, easing: "ease_in_out" },
          { id: uid("kf"), time: dur, zoom: 1.28, pan_x: 0, pan_y: 0, opacity: 1, easing: "ease_in_out" },
        ];
      } else if (preset === "zoom_out") {
        kfs = [
          { id: uid("kf"), time: 0, zoom: 1.32, pan_x: 0, pan_y: 0, opacity: 1, easing: "ease_in_out" },
          { id: uid("kf"), time: dur, zoom: 1.0, pan_x: 0, pan_y: 0, opacity: 1, easing: "ease_in_out" },
        ];
      } else if (preset === "punch_in") {
        const mid = Number(Math.min(0.55, dur * 0.25).toFixed(2));
        kfs = [
          { id: uid("kf"), time: 0, zoom: 1.0, pan_x: 0, pan_y: 0, opacity: 1, easing: "ease_in_out" },
          { id: uid("kf"), time: mid, zoom: 1.34, pan_x: 0, pan_y: 0, opacity: 1, easing: "ease_in_out" },
          { id: uid("kf"), time: dur, zoom: 1.12, pan_x: 0, pan_y: 0, opacity: 1, easing: "ease_in_out" },
        ];
      } else if (preset === "pan_lr") {
        kfs = [
          { id: uid("kf"), time: 0, zoom: 1.22, pan_x: -0.25, pan_y: 0, opacity: 1, easing: "ease_in_out" },
          { id: uid("kf"), time: dur, zoom: 1.22, pan_x: 0.25, pan_y: 0, opacity: 1, easing: "ease_in_out" },
        ];
      } else if (preset === "fade_in") {
        const endFade = Number(Math.min(0.85, dur * 0.35).toFixed(2));
        kfs = [
          { id: uid("kf"), time: 0, zoom: 1.04, pan_x: 0, pan_y: 0, opacity: 0, easing: "ease_in_out" },
          { id: uid("kf"), time: endFade, zoom: 1.0, pan_x: 0, pan_y: 0, opacity: 1, easing: "ease_in_out" },
        ];
      }
      handleUpdateSegment(selectedSegment.id, { keyframes: kfs });
      flashToast("Preset animasi keyframe diterapkan — klik Play untuk preview!");
    },
    [selectedSegment, handleUpdateSegment, trackCtrl.videoLocked]
  );

  // Sync ExternalAudioPanel updates cleanly into Pro Editor audio mix state & persist to editor_config
  const handleExternalAudioUpdated = useCallback(
    (updated: ClipItem) => {
      onClipUpdated(updated);
      setEditor((prev) => {
        const next: EditorTimelineConfig = {
          ...prev,
          audio: {
            ...prev.audio,
            ext_start: updated.ext_audio_offset ?? prev.audio.ext_start,
            ext_volume: updated.ext_audio_volume ?? prev.audio.ext_volume,
            orig_volume: updated.orig_audio_volume ?? prev.audio.orig_volume,
            bgm_volume: updated.bgm_volume ?? prev.audio.bgm_volume,
          },
        };
        scheduleSave(next);
        return next;
      });
    },
    [onClipUpdated, scheduleSave]
  );

  const handleUpdateTextOverlay = useCallback(
    (id: string, patch: Partial<EditorTextOverlay>, record = true) => {
      commitChange(
        (prev) => ({
          ...prev,
          text_overlays: prev.text_overlays.map((t) => (t.id === id ? { ...t, ...patch } : t)),
        }),
        record
      );
    },
    [commitChange]
  );

  const handleDeleteTextOverlay = useCallback(
    (id: string) => {
      if (trackCtrl.textLocked) {
        flashToast("Track T1 Teks terkunci — buka kunci untuk mengedit.");
        return;
      }
      commitChange((prev) => ({
        ...prev,
        text_overlays: prev.text_overlays.filter((t) => t.id !== id),
      }));
      setCanvasSel((cur) => (cur.kind === "text" && cur.id === id ? { kind: "none" } : cur));
    },
    [commitChange, trackCtrl.textLocked]
  );

  // --- Multi-Layer Video Track (V2, V3, ...) Handlers ---
  const handleUpdateLayerClip = useCallback(
    (id: string, patch: Partial<EditorOverlayClip>, record = true) => {
      commitChange(
        (prev) => ({
          ...prev,
          video_layers: (prev.video_layers || []).map((c) => (c.id === id ? { ...c, ...patch } : c)),
        }),
        record
      );
    },
    [commitChange]
  );

  const handleDeleteLayerClip = useCallback(
    (id: string) => {
      const target = videoLayers.find((c) => c.id === id);
      if (target && layerTrackCtrl[target.track]?.locked) {
        flashToast(`Track V${target.track} terkunci — buka kunci untuk menghapus.`);
        return;
      }
      commitChange((prev) => ({
        ...prev,
        video_layers: (prev.video_layers || []).filter((c) => c.id !== id),
      }));
      setCanvasSel((cur) => (cur.kind === "layer_clip" && cur.id === id ? { kind: "none" } : cur));
      flashToast("Klip layer dihapus.");
    },
    [commitChange, layerTrackCtrl, videoLayers]
  );

  const handleDuplicateLayerClip = useCallback(
    (id: string) => {
      const target = videoLayers.find((c) => c.id === id);
      if (!target) return;
      const spd = Math.max(0.5, target.speed || 1);
      const dur = Math.max(0.3, (target.source_end - target.source_start) / spd);
      const nextTrack = Math.min(6, target.track + 1);
      const newId = uid("lay");
      const copy: EditorOverlayClip = {
        ...target,
        id: newId,
        timeline_start: Number(Math.min(Math.max(0, totalDuration - 0.5), target.timeline_start + dur * 0.5).toFixed(2)),
        keyframes: (target.keyframes || []).map((k) => ({ ...k, id: uid("kf") })),
      };
      commitChange((prev) => ({
        ...prev,
        video_layers: [...(prev.video_layers || []), copy],
      }));
      setCanvasSel({ kind: "layer_clip", id: newId });
      setInspectorTab("clip");
      if (nextTrack > videoTrackCount) setVideoTrackCount((v) => Math.max(v, target.track));
      flashToast(`Klip di V${target.track} diduplikat!`);
    },
    [commitChange, totalDuration, videoLayers, videoTrackCount]
  );

  const handleAddVideoLayerTrack = useCallback(() => {
    const currentTop = visibleOverlayTracks[0] ?? 2;
    if (currentTop >= 6) {
      flashToast("Maksimal 6 layer video (V1–V6).");
      return;
    }
    const nextTrack = currentTop + 1;
    setVideoTrackCount(nextTrack);
    flashToast(`Layer Video V${nextTrack} ditambahkan! Klik "+" di V${nextTrack} untuk isi klip.`);
  }, [visibleOverlayTracks]);

  const handleAddClipToLayer = useCallback(
    (trackNum: number) => {
      if (layerTrackCtrl[trackNum]?.locked) {
        flashToast(`Track V${trackNum} terkunci — buka kunci untuk menambah klip.`);
        return;
      }
      const mapped = mapPlayheadToSource(playhead);
      const maxDur = project.duration || clip.end_time || 60;
      const srcStart = mapped ? mapped.srcTime : clip.start_time;
      const defaultLen = Math.min(4.0, Math.max(1.2, totalDuration - playhead));
      const srcEnd = Math.min(maxDur, srcStart + defaultLen);
      const newId = uid("lay");
      const newClip: EditorOverlayClip = {
        id: newId,
        track: trackNum,
        timeline_start: Number(Math.max(0, Math.min(Math.max(0, totalDuration - 0.4), playhead)).toFixed(2)),
        source_start: Number(srcStart.toFixed(2)),
        source_end: Number(Math.max(srcStart + 0.5, srcEnd).toFixed(2)),
        speed: 1.0,
        volume: 0.0,
        mute: true,
        zoom: 1.0,
        pan_x: 0.0,
        pan_y: 0.0,
        opacity: 1.0,
        fade_in: 0.35,
        fade_out: 0.35,
        transition_in: "fade",
        transition_out: "fade",
        keyframes: [],
      };
      commitChange((prev) => ({
        ...prev,
        video_layers: [...(prev.video_layers || []), newClip],
      }));
      setVideoTrackCount((v) => Math.max(v, trackNum));
      setCanvasSel({ kind: "layer_clip", id: newId });
      setInspectorTab("clip");
      flashToast(`Klip ditambahkan ke Layer V${trackNum} dengan transisi Fade!`);
    },
    [clip.end_time, clip.start_time, commitChange, layerTrackCtrl, mapPlayheadToSource, playhead, project.duration, totalDuration]
  );

  const handleLiftToUpperLayer = useCallback(() => {
    if (selectedLayerClip) {
      const targetTrack = Math.min(6, selectedLayerClip.track + 1);
      if (targetTrack === selectedLayerClip.track) {
        flashToast("Sudah berada di layer paling atas (V6).");
        return;
      }
      const newId = uid("lay");
      const lifted: EditorOverlayClip = {
        ...selectedLayerClip,
        id: newId,
        track: targetTrack,
        keyframes: (selectedLayerClip.keyframes || []).map((k) => ({ ...k, id: uid("kf") })),
      };
      commitChange((prev) => ({
        ...prev,
        video_layers: [...(prev.video_layers || []), lifted],
      }));
      setVideoTrackCount((v) => Math.max(v, targetTrack));
      setCanvasSel({ kind: "layer_clip", id: newId });
      setInspectorTab("clip");
      flashToast(`Klip disalin ke Layer V${targetTrack}!`);
      return;
    }

    if (!selectedSegment) return;
    const newId = uid("lay");
    const lifted: EditorOverlayClip = {
      id: newId,
      track: 2,
      timeline_start: Number(selectedSegment.tlStart.toFixed(2)),
      source_start: Number(selectedSegment.source_start.toFixed(2)),
      source_end: Number(selectedSegment.source_end.toFixed(2)),
      speed: selectedSegment.speed || 1.0,
      volume: 0.0,
      mute: true,
      zoom: selectedSegment.zoom || 1.0,
      pan_x: selectedSegment.pan_x ?? 0.0,
      pan_y: selectedSegment.pan_y ?? 0.0,
      opacity: 1.0,
      fade_in: 0.35,
      fade_out: 0.35,
      transition_in: "fade",
      transition_out: "fade",
      keyframes: [],
    };
    commitChange((prev) => ({
      ...prev,
      video_layers: [...(prev.video_layers || []), lifted],
    }));
    setVideoTrackCount((v) => Math.max(v, 2));
    setCanvasSel({ kind: "layer_clip", id: newId });
    setInspectorTab("clip");
    flashToast("Segmen disalin ke Layer V2 — geser posisi & atur fade untuk transisi halus!");
  }, [commitChange, selectedLayerClip, selectedSegment]);

  const startDragLayerClip = (
    e: React.PointerEvent,
    ov: EditorOverlayClip,
    mode: "move" | "left" | "right"
  ) => {
    e.stopPropagation();
    setCanvasSel({ kind: "layer_clip", id: ov.id });
    setInspectorTab("clip");
    if (layerTrackCtrl[ov.track]?.locked) {
      flashToast(`Track V${ov.track} terkunci — buka kunci untuk mengedit.`);
      return;
    }
    const startX = e.clientX;
    const startY = e.clientY;
    const initTlStart = ov.timeline_start;
    const initSrcStart = ov.source_start;
    const initSrcEnd = ov.source_end;
    const initTrack = ov.track;
    const spd = Math.max(0.5, Math.min(2.0, ov.speed || 1));
    const maxSrcDur = project.duration || clip.end_time || 3600;
    const snapPoints = [
      0,
      playheadRef.current,
      ...computedSegments.flatMap((s) => [s.tlStart, s.tlEnd]),
    ];

    const onMove = (mv: PointerEvent) => {
      const dxSec = (mv.clientX - startX) / Math.max(0.03, pxPerSec);
      if (mode === "move") {
        let nextTl = Math.max(0, initTlStart + dxSec);
        // Magnetic snap to playhead & V1 cut boundaries
        const snapTol = Math.max(0.08, 9 / Math.max(0.03, pxPerSec));
        for (const sp of snapPoints) {
          if (Math.abs(nextTl - sp) < snapTol) {
            nextTl = sp;
            break;
          }
        }
        // Vertical drag between V2, V3, V4... (each layer row is ~48px tall; higher tracks are above)
        const dyRows = Math.round((startY - mv.clientY) / 48);
        const topTrack = visibleOverlayTracks[0] ?? 2;
        const nextTrack = Math.max(2, Math.min(topTrack, initTrack + dyRows));
        handleUpdateLayerClip(
          ov.id,
          { timeline_start: Number(nextTl.toFixed(2)), track: nextTrack },
          false
        );
      } else if (mode === "left") {
        const deltaSrc = dxSec * spd;
        const nextSrcStart = Math.max(0, Math.min(initSrcEnd - 0.3, initSrcStart + deltaSrc));
        const actualDeltaTl = (nextSrcStart - initSrcStart) / spd;
        const nextTlStart = Math.max(0, initTlStart + actualDeltaTl);
        handleUpdateLayerClip(
          ov.id,
          {
            source_start: Number(nextSrcStart.toFixed(2)),
            timeline_start: Number(nextTlStart.toFixed(2)),
          },
          false
        );
      } else {
        const deltaSrc = dxSec * spd;
        const nextSrcEnd = Math.max(initSrcStart + 0.3, Math.min(maxSrcDur, initSrcEnd + deltaSrc));
        handleUpdateLayerClip(ov.id, { source_end: Number(nextSrcEnd.toFixed(2)) }, false);
      }
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const handleSplitAtPlayhead = useCallback(() => {
    // If a V2/V3 layer clip is selected and playhead is inside it, split THAT layer clip!
    if (selectedLayerClip) {
      if (layerTrackCtrl[selectedLayerClip.track]?.locked) {
        flashToast(`Track V${selectedLayerClip.track} terkunci — buka kunci untuk memotong.`);
        return;
      }
      const spd = Math.max(0.5, Math.min(2.0, selectedLayerClip.speed || 1));
      const ovDur = (selectedLayerClip.source_end - selectedLayerClip.source_start) / spd;
      const offsetInOv = playhead - selectedLayerClip.timeline_start;
      if (offsetInOv > 0.25 && offsetInOv < ovDur - 0.25) {
        const cutSrc = selectedLayerClip.source_start + offsetInOv * spd;
        const rightId = uid("lay");
        commitChange((prev) => ({
          ...prev,
          video_layers: (prev.video_layers || []).flatMap((c) => {
            if (c.id !== selectedLayerClip.id) return [c];
            const leftPart: EditorOverlayClip = {
              ...c,
              source_end: Number(cutSrc.toFixed(2)),
            };
            const rightPart: EditorOverlayClip = {
              ...c,
              id: rightId,
              timeline_start: Number((c.timeline_start + offsetInOv).toFixed(2)),
              source_start: Number(cutSrc.toFixed(2)),
            };
            return [leftPart, rightPart];
          }),
        }));
        setCanvasSel({ kind: "layer_clip", id: rightId });
        flashToast(`Klip di Layer V${selectedLayerClip.track} berhasil dipotong (Split)!`);
        return;
      }
    }

    if (trackCtrl.videoLocked) {
      flashToast("Track V1 Video terkunci — buka kunci untuk memotong.");
      return;
    }
    const seg = activeSegmentAtPlayhead;
    if (!seg) return;
    const offsetInSeg = playhead - seg.tlStart;
    const cutSrc = seg.source_start + offsetInSeg * (seg.speed || 1.0);
    if (cutSrc <= seg.source_start + 0.35 || cutSrc >= seg.source_end - 0.35) {
      flashToast("Geser playhead ke tengah klip untuk memotong (Split).");
      return;
    }
    const rightId = uid("seg");
    commitChange((prev) => {
      const idx = prev.segments.findIndex((s) => s.id === seg.id);
      if (idx < 0) return prev;
      const origSeg = prev.segments[idx];
      const origKfs = origSeg.keyframes || [];
      const leftKfs = origKfs
        .filter((k) => k.time < offsetInSeg - 0.05)
        .map((k) => ({ ...k }));
      const rightKfs = origKfs
        .filter((k) => k.time >= offsetInSeg - 0.05)
        .map((k) => ({ ...k, id: uid("kf"), time: Number(Math.max(0, k.time - offsetInSeg).toFixed(2)) }));
      const left: EditorVideoSegment = {
        ...origSeg,
        source_end: Number(cutSrc.toFixed(2)),
        keyframes: leftKfs,
      };
      const right: EditorVideoSegment = {
        ...origSeg,
        id: rightId,
        source_start: Number(cutSrc.toFixed(2)),
        transition_in: "none",
        keyframes: rightKfs,
      };
      const nextSegs = [...prev.segments];
      nextSegs.splice(idx, 1, left, right);
      return { ...prev, segments: nextSegs };
    });
    setSelectedSegId(rightId);
    flashToast("Klip berhasil dipotong (Split)!");
  }, [activeSegmentAtPlayhead, playhead, commitChange, trackCtrl.videoLocked, selectedLayerClip, layerTrackCtrl]);

  const handleDeleteSegment = useCallback(
    (segId: string) => {
      if (trackCtrl.videoLocked) {
        flashToast("Track V1 Video terkunci — buka kunci untuk menghapus.");
        return;
      }
      if (editor.segments.length <= 1) {
        flashToast("Minimal harus ada 1 segmen video di timeline.");
        return;
      }
      commitChange((prev) => ({
        ...prev,
        segments: prev.segments.filter((s) => s.id !== segId),
      }));
      setSelectedSegId((cur) => (cur === segId ? editor.segments.find((s) => s.id !== segId)?.id ?? null : cur));
      flashToast("Segmen dihapus & timeline dirapatkan!");
    },
    [editor.segments, commitChange, trackCtrl.videoLocked]
  );

  const handleDuplicateSegment = useCallback(
    (segId: string) => {
      if (trackCtrl.videoLocked) {
        flashToast("Track V1 Video terkunci — buka kunci untuk menduplikat.");
        return;
      }
      const newId = uid("seg");
      commitChange((prev) => {
        const idx = prev.segments.findIndex((s) => s.id === segId);
        if (idx < 0) return prev;
        const copy: EditorVideoSegment = {
          ...prev.segments[idx],
          id: newId,
          keyframes: (prev.segments[idx].keyframes || []).map((k) => ({ ...k, id: uid("kf") })),
        };
        const next = [...prev.segments];
        next.splice(idx + 1, 0, copy);
        return { ...prev, segments: next };
      });
      setSelectedSegId(newId);
      flashToast("Segmen diduplikat!");
    },
    [commitChange, trackCtrl.videoLocked]
  );

  const handleMoveSegment = useCallback(
    (segId: string, dir: -1 | 1) => {
      if (trackCtrl.videoLocked) {
        flashToast("Track V1 Video terkunci — buka kunci untuk mengubah urutan.");
        return;
      }
      commitChange((prev) => {
        const idx = prev.segments.findIndex((s) => s.id === segId);
        const target = idx + dir;
        if (idx < 0 || target < 0 || target >= prev.segments.length) return prev;
        const next = [...prev.segments];
        const [item] = next.splice(idx, 1);
        next.splice(target, 0, item);
        return { ...prev, segments: next };
      });
    },
    [commitChange, trackCtrl.videoLocked]
  );

  const handleAddSourceSegment = (startSec: number, endSec: number) => {
    const maxD = project.duration || 3600;
    const s0 = Math.max(0, Math.min(maxD - 1, startSec));
    const s1 = Math.max(s0 + 1, Math.min(maxD, endSec));
    const newId = uid("seg");
    commitChange((prev) => ({
      ...prev,
      segments: [
        ...prev.segments,
        {
          id: newId,
          source_start: Number(s0.toFixed(2)),
          source_end: Number(s1.toFixed(2)),
          speed: 1.0,
          volume: 1.0,
          mute: false,
          zoom: 1.0,
          pan_x: 0.0,
          pan_y: 0.0,
        },
      ],
    }));
    setSelectedSegId(newId);
    setInspectorTab("clip");
    flashToast(`Segmen ${formatTime(s0)}–${formatTime(s1)} ditambahkan ke timeline!`);
  };

  const handleAddTextOverlay = (preset?: Partial<EditorTextOverlay>) => {
    if (trackCtrl.textLocked) {
      flashToast("Track T1 Teks terkunci — buka kunci untuk menambah teks.");
      return;
    }
    const st = Number(Math.max(0, Math.min(totalDuration - 0.5, playhead)).toFixed(2));
    const en = Number(Math.min(totalDuration, st + 3.5).toFixed(2));
    const newOv: EditorTextOverlay = {
      id: uid("txt"),
      text: preset?.text || "Teks Baru",
      start: st,
      end: Math.max(st + 0.8, en),
      x: preset?.x ?? 0.5,
      y: preset?.y ?? 0.32,
      font_size: preset?.font_size ?? 54,
      color: preset?.color ?? "#FFFFFF",
      bg_color: preset?.bg_color ?? "#000000",
      bold: preset?.bold ?? true,
    };
    commitChange((prev) => ({
      ...prev,
      text_overlays: [...prev.text_overlays, newOv],
    }));
    setCanvasSel({ kind: "text", id: newOv.id });
    setInspectorTab("text");
    flashToast("Teks ditambahkan — geser atau tarik pojoknya langsung di layar 9:16!");
  };

  const handleResetEditor = () => {
    const fresh: EditorTimelineConfig = {
      ...createInitialEditorConfig({ ...clip, editor_config: null }),
    };
    commitChange(() => fresh);
    setSelectedSegId(fresh.segments[0]?.id ?? null);
    setCanvasSel({ kind: "none" });
    setPlayhead(0);
    flashToast("Timeline direset ke klip awal.");
  };

  const hasActiveColorEffect =
    editor.color.preset !== "none" ||
    Math.abs(editor.color.brightness || 0) > 0.005 ||
    Math.abs((editor.color.contrast ?? 1) - 1) > 0.01 ||
    Math.abs((editor.color.saturation ?? 1) - 1) > 0.01;

  const handleDeleteKeyframeById = useCallback(
    (segId: string, kfId: string) => {
      if (trackCtrl.videoLocked) {
        flashToast("Track V1 Video terkunci.");
        return;
      }
      commitChange((prev) => ({
        ...prev,
        segments: prev.segments.map((s) =>
          s.id === segId
            ? { ...s, keyframes: (s.keyframes || []).filter((k) => k.id !== kfId) }
            : s
        ),
      }));
      setCanvasSel((cur) =>
        cur.kind === "keyframe" && cur.kfId === kfId ? { kind: "video" } : cur
      );
      flashToast("Keyframe dihapus.");
    },
    [commitChange, trackCtrl.videoLocked]
  );

  // Unified Delete / Backspace handler for ANY selected Scene, Layer Clip, Text, Keyframe, Audio, Subtitle, Hook, Watermark, or Color Effect
  const handleDeleteSelected = useCallback(async () => {
    if (canvasSel.kind === "layer_clip") {
      handleDeleteLayerClip(canvasSel.id);
      return;
    }
    if (canvasSel.kind === "keyframe") {
      handleDeleteKeyframeById(canvasSel.segId, canvasSel.kfId);
      return;
    }
    if (canvasSel.kind === "text") {
      handleDeleteTextOverlay(canvasSel.id);
      return;
    }
    if (canvasSel.kind === "hook") {
      onReframeChange({ ...reframe, show_hook_banner: false });
      setCanvasSel({ kind: "none" });
      flashToast("Hook Header dihapus.");
      return;
    }
    if (canvasSel.kind === "subtitle") {
      if (trackCtrl.subLocked) {
        flashToast("Track Subtitle terkunci — buka kunci untuk menghapus.");
        return;
      }
      onReframeChange({ ...reframe, burn_subtitles: false });
      setCanvasSel({ kind: "none" });
      flashToast("Auto-Subtitle dihapus dari klip.");
      return;
    }
    if (canvasSel.kind === "watermark") {
      onReframeChange({ ...reframe, use_watermark: false });
      setCanvasSel({ kind: "none" });
      flashToast("Watermark disembunyikan dari klip.");
      return;
    }
    if (canvasSel.kind === "audio_ext") {
      if (trackCtrl.audioLocked) {
        flashToast("Track Audio terkunci — buka kunci untuk menghapus.");
        return;
      }
      if (!clip.ext_audio_url) {
        setCanvasSel({ kind: "none" });
        return;
      }
      try {
        const updated = await api.clearExternalAudio(clip.id);
        onClipUpdated(updated);
        setCanvasSel({ kind: "none" });
        flashToast("Voiceover / Audio eksternal dihapus.");
      } catch {
        flashToast("Gagal menghapus audio eksternal.");
      }
      return;
    }
    if (canvasSel.kind === "audio_bgm") {
      if (trackCtrl.audioLocked) {
        flashToast("Track Audio terkunci — buka kunci untuk menghapus.");
        return;
      }
      if (!clip.bgm_url) {
        setCanvasSel({ kind: "none" });
        return;
      }
      try {
        const updated = await api.clearBgm(clip.id);
        onClipUpdated(updated);
        setCanvasSel({ kind: "none" });
        flashToast("Backsound / BGM dihapus.");
      } catch {
        flashToast("Gagal menghapus BGM.");
      }
      return;
    }
    if (canvasSel.kind === "color_effect") {
      commitChange((prev) => ({
        ...prev,
        color: { brightness: 0, contrast: 1.0, saturation: 1.0, preset: "none" },
      }));
      setCanvasSel({ kind: "none" });
      flashToast("Efek warna / filter dihapus (kembali ke Original).");
      return;
    }
    // Default: Video Scene / Segment on Track V1
    if (selectedSegId) {
      if (editor.segments.length > 1) {
        handleDeleteSegment(selectedSegId);
      } else if (activeKeyframe && selectedSegment) {
        handleDeleteKeyframeById(selectedSegment.id, activeKeyframe.id);
      } else {
        flashToast("Minimal harus ada 1 scene di timeline — tekan S (Split) dulu untuk memotong sebagian.");
      }
    }
  }, [
    canvasSel,
    handleDeleteLayerClip,
    handleDeleteKeyframeById,
    handleDeleteTextOverlay,
    onReframeChange,
    reframe,
    trackCtrl.subLocked,
    trackCtrl.audioLocked,
    clip.id,
    clip.ext_audio_url,
    clip.bgm_url,
    onClipUpdated,
    commitChange,
    selectedSegId,
    editor.segments.length,
    handleDeleteSegment,
    activeKeyframe,
    selectedSegment,
  ]);

  // --- Keyboard Shortcuts ---
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === "TEXTAREA" || tag === "SELECT" || target?.isContentEditable) return;
      if (tag === "INPUT") {
        const inputType = ((target as HTMLInputElement).type || "text").toLowerCase();
        // Allow Space/Delete/Backspace even after dragging range sliders or clicking checkboxes!
        if (!["range", "checkbox", "radio", "button", "submit"].includes(inputType)) return;
      }

      if (e.code === "Space") {
        e.preventDefault();
        setIsPlaying((p) => !p);
      } else if (e.key === "Escape") {
        if (isExpandedPreview) setIsExpandedPreview(false);
        else setCanvasSel({ kind: "none" });
      } else if (e.key.toLowerCase() === "s" && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        handleSplitAtPlayhead();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") {
        e.preventDefault();
        handleRedo();
      } else if (e.key === "Delete" || e.key === "Backspace") {
        e.preventDefault();
        void handleDeleteSelected();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    handleSplitAtPlayhead,
    handleUndo,
    handleRedo,
    handleDeleteSelected,
    isExpandedPreview,
  ]);

  // =========================================================================
  // CAPCUT-STYLE INTERACTIVE CANVAS DRAG / RESIZE HANDLERS
  // =========================================================================

  // 1. Drag Video directly on canvas (Pan in Center/Blur, Pan Layer V2/V3, or Pan Facecam/Gameplay in Split-Screen)
  const handleStageVideoPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (inlineEditTarget) setInlineEditTarget(null);
    const box = stageOverlayRef.current?.getBoundingClientRect();
    if (!box) return;
    if (!selectedLayerClip) {
      setCanvasSel({ kind: "video" });
    }
    setInspectorTab("clip");

    const startX = e.clientX;
    const startY = e.clientY;
    const relY = (e.clientY - box.top) / box.height;

    if (reframe.mode === "split_screen" || reframe.mode === "podcast_split") {
      const targetKey = relY < reframe.split_ratio ? "facecam_box" : "gameplay_box";
      const initBox = { ...reframe[targetKey] };
      const onMove = (mv: PointerEvent) => {
        const dx = (mv.clientX - startX) / box.width;
        const dy = (mv.clientY - startY) / box.height;
        // Natural drag direction: dragging content right shifts crop box left
        const nx = Math.max(0, Math.min(1 - initBox.w, initBox.x - dx * 0.6));
        const ny = Math.max(0, Math.min(1 - initBox.h, initBox.y - dy * 0.6));
        onReframeChange({
          ...reframe,
          [targetKey]: { ...initBox, x: Number(nx.toFixed(3)), y: Number(ny.toFixed(3)) },
        });
      };
      const onUp = () => {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
      };
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
      return;
    }

    // If a V2/V3 Layer Clip is selected (or visible at playhead while selected), drag moves THAT layer clip!
    if (selectedLayerClip) {
      if (layerTrackCtrl[selectedLayerClip.track]?.locked) {
        flashToast(`Track V${selectedLayerClip.track} terkunci — buka kunci untuk menggeser video.`);
        return;
      }
      const initPanX = selectedLayerClip.pan_x ?? 0;
      const initPanY = selectedLayerClip.pan_y ?? 0;
      const initZoom = selectedLayerClip.zoom || 1;
      const edgePanX =
        reframe.mode === "center"
          ? Math.max(0, (centerPanMetrics.widthRatio * initZoom - 1) / 2)
          : 0;
      const onMove = (mv: PointerEvent) => {
        const dx = (mv.clientX - startX) / box.width;
        const dy = (mv.clientY - startY) / box.height;
        let npx = Math.max(-2.0, Math.min(2.0, initPanX + dx));
        let npy = Math.max(-2.0, Math.min(2.0, initPanY + dy));
        const snapX = Math.abs(npx) < 0.025;
        const snapY = Math.abs(npy) < 0.025;
        if (snapX) npx = 0;
        else if (edgePanX > 0.05 && Math.abs(Math.abs(npx) - edgePanX) < 0.035) {
          npx = Math.sign(npx) * edgePanX;
        }
        if (snapY) npy = 0;
        setSnapGuides({ x: snapX, y: snapY });
        handleUpdateLayerClip(
          selectedLayerClip.id,
          { pan_x: Number(npx.toFixed(3)), pan_y: Number(npy.toFixed(3)) },
          false
        );
      };
      const onUp = () => {
        setSnapGuides({ x: false, y: false });
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
      };
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
      return;
    }

    // Center / Blur-fit video pan (auto-keyframe aware! Works freely at ANY zoom 50%..250%)
    const seg = activeSegmentAtPlayhead || selectedSegment;
    if (!seg) return;
    if (trackCtrl.videoLocked) {
      flashToast("Track V1 Video terkunci — buka kunci untuk menggeser video.");
      return;
    }
    const localT = Math.max(0, Math.min(seg.tlDuration, playheadRef.current - seg.tlStart));
    const initTr = evaluateSegmentTransform(seg, localT);
    const initPanX = initTr.panX;
    const initPanY = initTr.panY;
    const edgePanX =
      reframe.mode === "center"
        ? Math.max(0, (centerPanMetrics.widthRatio * initTr.zoom - 1) / 2)
        : 0;
    const edgePanY =
      reframe.mode === "center"
        ? Math.max(0, (centerPanMetrics.heightRatio * initTr.zoom - 1) / 2)
        : 0;
    const onMove = (mv: PointerEvent) => {
      const dx = (mv.clientX - startX) / box.width;
      const dy = (mv.clientY - startY) / box.height;
      let npx = Math.max(-2.0, Math.min(2.0, initPanX + dx));
      let npy = Math.max(-2.0, Math.min(2.0, initPanY + dy));
      const snapX = Math.abs(npx) < 0.025;
      const snapY = Math.abs(npy) < 0.025;
      if (snapX) {
        npx = 0;
      } else if (edgePanX > 0.05 && Math.abs(Math.abs(npx) - edgePanX) < 0.035) {
        // Gentle magnetic snap at the exact left/right edge of the full 16:9 video (no black gap)
        npx = Math.sign(npx) * edgePanX;
      }
      if (snapY) {
        npy = 0;
      } else if (edgePanY > 0.05 && Math.abs(Math.abs(npy) - edgePanY) < 0.035) {
        npy = Math.sign(npy) * edgePanY;
      }
      setSnapGuides({ x: snapX, y: snapY });
      handleSetSegmentTransform(
        seg.id,
        localT,
        { pan_x: Number(npx.toFixed(3)), pan_y: Number(npy.toFixed(3)) },
        false
      );
    };
    const onUp = () => {
      setSnapGuides({ x: false, y: false });
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  // 1b. CapCut-Style Corner Scale directly on Video Canvas (supports V1 segments & V2/V3 layer clips!)
  const startScaleVideoOnStage = (e: React.PointerEvent) => {
    e.stopPropagation();
    const box = stageOverlayRef.current?.getBoundingClientRect();
    if (!box) return;

    if (selectedLayerClip) {
      if (layerTrackCtrl[selectedLayerClip.track]?.locked) {
        flashToast(`Track V${selectedLayerClip.track} terkunci.`);
        return;
      }
      setInspectorTab("clip");
      const centerX = box.left + box.width * (0.5 + (selectedLayerClip.pan_x ?? 0));
      const centerY = box.top + box.height * (0.5 + (selectedLayerClip.pan_y ?? 0));
      const initDist = Math.max(20, Math.hypot(e.clientX - centerX, e.clientY - centerY));
      const initZoom = selectedLayerClip.zoom || 1;
      const onMove = (mv: PointerEvent) => {
        const curDist = Math.max(10, Math.hypot(mv.clientX - centerX, mv.clientY - centerY));
        const nextZoom = Number(Math.max(0.5, Math.min(2.5, initZoom * (curDist / initDist))).toFixed(2));
        handleUpdateLayerClip(selectedLayerClip.id, { zoom: nextZoom }, false);
      };
      const onUp = () => {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
      };
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
      return;
    }

    const seg = activeSegmentAtPlayhead || selectedSegment;
    if (!seg) return;
    if (trackCtrl.videoLocked) {
      flashToast("Track V1 Video terkunci.");
      return;
    }
    setCanvasSel({ kind: "video" });
    setInspectorTab("clip");
    const localT = Math.max(0, Math.min(seg.tlDuration, playheadRef.current - seg.tlStart));
    const initTr = evaluateSegmentTransform(seg, localT);
    const centerX = box.left + box.width * (0.5 + initTr.panX);
    const centerY = box.top + box.height * (0.5 + initTr.panY);
    const initDist = Math.max(20, Math.hypot(e.clientX - centerX, e.clientY - centerY));
    const initZoom = initTr.zoom;

    const onMove = (mv: PointerEvent) => {
      const curDist = Math.max(10, Math.hypot(mv.clientX - centerX, mv.clientY - centerY));
      const nextZoom = Number(Math.max(0.5, Math.min(2.5, initZoom * (curDist / initDist))).toFixed(2));
      handleSetSegmentTransform(seg.id, localT, { zoom: nextZoom }, false);
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  // 2. Drag Split-Screen Horizontal Divider directly on 9:16 canvas
  const startDragSplitDivider = (e: React.PointerEvent) => {
    e.stopPropagation();
    const box = stageOverlayRef.current?.getBoundingClientRect();
    if (!box) return;
    const onMove = (mv: PointerEvent) => {
      const ratio = (mv.clientY - box.top) / box.height;
      const clamped = Number(Math.max(0.22, Math.min(0.62, ratio)).toFixed(2));
      onReframeChange({ ...reframe, split_ratio: clamped });
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  // 3. Drag or Resize Hook Banner directly on 9:16 canvas
  const startDragHookBanner = (e: React.PointerEvent, mode: "move" | "resize") => {
    e.stopPropagation();
    setCanvasSel({ kind: "hook" });
    setInspectorTab("text");
    const box = stageOverlayRef.current?.getBoundingClientRect();
    if (!box) return;
    const startX = e.clientX;
    const startY = e.clientY;
    const initX = editor.hook_banner_x ?? 0.5;
    const initY = editor.hook_banner_y ?? 0.18;
    const initSize = editor.hook_banner_size ?? 46;

    const onMove = (mv: PointerEvent) => {
      if (mode === "move") {
        let nx = Math.max(0.1, Math.min(0.9, initX + (mv.clientX - startX) / box.width));
        let ny = Math.max(0.06, Math.min(0.9, initY + (mv.clientY - startY) / box.height));
        const snapX = Math.abs(nx - 0.5) < 0.028;
        const snapY = Math.abs(ny - 0.5) < 0.028;
        if (snapX) nx = 0.5;
        if (snapY) ny = 0.5;
        setSnapGuides({ x: snapX, y: snapY });
        commitChange(
          (prev) => ({
            ...prev,
            hook_banner_x: Number(nx.toFixed(3)),
            hook_banner_y: Number(ny.toFixed(3)),
          }),
          false
        );
      } else {
        const delta = (mv.clientX - startX + (mv.clientY - startY)) * 0.28;
        const nextSize = Math.round(Math.max(24, Math.min(84, initSize + delta)));
        commitChange((prev) => ({ ...prev, hook_banner_size: nextSize }), false);
      }
    };
    const onUp = () => {
      setSnapGuides({ x: false, y: false });
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  // 4. Drag freely (2D X & Y) or Dynamically Resize Width, Height & Scale on Auto Subtitle
  const startDragSubtitle = (
    e: React.PointerEvent,
    mode: "move" | "width-left" | "width-right" | "height-top" | "height-bottom" | "corner-tl" | "corner-tr" | "corner-bl" | "corner-br"
  ) => {
    e.stopPropagation();
    setCanvasSel({ kind: "subtitle" });
    setInspectorTab("subtitle");
    const box = stageOverlayRef.current?.getBoundingClientRect();
    if (!box) return;
    const startX = e.clientX;
    const startY = e.clientY;
    const initX = editor.subtitle_x ?? 0.5;
    const initMargin = editor.subtitle_y_margin;
    const initSize = editor.subtitle_size;
    const initWidth = editor.subtitle_width ?? 0.84;
    const initScaleY = editor.subtitle_scale_y ?? 100;

    // Capture subtitle box center for true 1:1 diagonal corner scaling (CapCut / Figma feel)
    const subEl = (e.currentTarget.closest("[data-subtitle-box]") || e.currentTarget) as HTMLElement;
    const subRect = subEl.getBoundingClientRect();
    const centerX = subRect.left + subRect.width / 2;
    const centerY = subRect.top + subRect.height / 2;
    const initCornerDist = Math.max(18, Math.hypot(startX - centerX, startY - centerY));

    const onMove = (mv: PointerEvent) => {
      const dx = mv.clientX - startX;
      const dy = mv.clientY - startY;

      if (mode === "move") {
        let nx = Math.max(0.1, Math.min(0.9, initX + dx / box.width));
        const dyPx = (-dy / box.height) * 1920;
        let nextMargin = Math.round(Math.max(80, Math.min(1740, initMargin + dyPx)));
        const snapX = Math.abs(nx - 0.5) < 0.03;
        const snapY = Math.abs(nextMargin - 960) < 38;
        if (snapX) nx = 0.5;
        if (snapY) nextMargin = 960;
        setSnapGuides({ x: snapX, y: snapY });
        commitChange(
          (prev) => ({
            ...prev,
            subtitle_x: Number(nx.toFixed(3)),
            subtitle_y_margin: nextMargin,
          }),
          false
        );
      } else if (mode === "width-right" || mode === "width-left") {
        // Symmetric width resize around subtitle_x so dragging either side feels natural like CapCut
        const sign = mode === "width-right" ? 1 : -1;
        const dw = (dx * sign * 2) / box.width;
        const nextW = Number(Math.max(0.16, Math.min(0.96, initWidth + dw)).toFixed(3));
        commitChange((prev) => ({ ...prev, subtitle_width: nextW }), false);
      } else if (mode === "height-top" || mode === "height-bottom") {
        // Vertical stretch/height resize
        const sign = mode === "height-top" ? -1 : 1;
        const nextSy = Math.round(Math.max(50, Math.min(180, initScaleY + dy * sign * 0.9)));
        commitChange((prev) => ({ ...prev, subtitle_scale_y: nextSy }), false);
      } else {
        // True diagonal proportional resize: scales BOTH font size AND box width smoothly 1:1 with cursor!
        const curDist = Math.max(6, Math.hypot(mv.clientX - centerX, mv.clientY - centerY));
        const ratio = curDist / initCornerDist;
        const nextSize = Math.round(Math.max(12, Math.min(120, initSize * ratio)));
        const nextWidth = Number(Math.max(0.16, Math.min(0.96, initWidth * ratio)).toFixed(3));
        commitChange(
          (prev) => ({
            ...prev,
            subtitle_size: nextSize,
            subtitle_width: nextWidth,
          }),
          false
        );
      }
    };
    const onUp = () => {
      setSnapGuides({ x: false, y: false });
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  // 5. Drag or Resize Custom Text Overlay directly on 9:16 canvas
  const startDragOverlayOnStage = (
    e: React.PointerEvent,
    ov: EditorTextOverlay,
    mode: "move" | "resize"
  ) => {
    e.stopPropagation();
    setCanvasSel({ kind: "text", id: ov.id });
    setInspectorTab("text");
    const box = stageOverlayRef.current?.getBoundingClientRect();
    if (!box) return;
    const startX = e.clientX;
    const startY = e.clientY;
    const initX = ov.x;
    const initY = ov.y;
    const initSize = ov.font_size;

    const onMove = (mv: PointerEvent) => {
      if (mode === "move") {
        let nx = Math.max(0.08, Math.min(0.92, initX + (mv.clientX - startX) / box.width));
        let ny = Math.max(0.06, Math.min(0.94, initY + (mv.clientY - startY) / box.height));
        const snapX = Math.abs(nx - 0.5) < 0.028;
        const snapY = Math.abs(ny - 0.5) < 0.028;
        if (snapX) nx = 0.5;
        if (snapY) ny = 0.5;
        setSnapGuides({ x: snapX, y: snapY });
        handleUpdateTextOverlay(
          ov.id,
          { x: Number(nx.toFixed(3)), y: Number(ny.toFixed(3)) },
          false
        );
      } else {
        const delta = (mv.clientX - startX + (mv.clientY - startY)) * 0.3;
        const nextSize = Math.round(Math.max(24, Math.min(104, initSize + delta)));
        handleUpdateTextOverlay(ov.id, { font_size: nextSize }, false);
      }
    };
    const onUp = () => {
      setSnapGuides({ x: false, y: false });
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  // 6. Drag or Resize Watermark PNG directly on 9:16 canvas
  const startDragWatermark = (e: React.PointerEvent, mode: "move" | "resize") => {
    e.stopPropagation();
    setCanvasSel({ kind: "watermark" });
    const box = stageOverlayRef.current?.getBoundingClientRect();
    if (!box) return;
    const startX = e.clientX;
    const startY = e.clientY;
    const init = { ...localWmCfg };

    const pushWm = (next: WatermarkConfig) => {
      setLocalWmCfg(next);
      if (wmSaveTimerRef.current) clearTimeout(wmSaveTimerRef.current);
      wmSaveTimerRef.current = setTimeout(() => {
        onWatermarkConfigChange?.(next);
      }, 400);
    };

    const onMove = (mv: PointerEvent) => {
      if (mode === "move") {
        let nx = Math.max(0.1, Math.min(0.9, init.x + (mv.clientX - startX) / box.width));
        const ny = Math.max(0.06, Math.min(0.88, init.y + (mv.clientY - startY) / box.height));
        const snapX = Math.abs(nx - 0.5) < 0.028;
        if (snapX) nx = 0.5;
        setSnapGuides({ x: snapX, y: false });
        pushWm({ ...init, x: Number(nx.toFixed(3)), y: Number(ny.toFixed(3)) });
      } else {
        const delta = (mv.clientX - startX) / box.width;
        const nextScale = Number(Math.max(0.1, Math.min(0.65, init.scale + delta)).toFixed(2));
        pushWm({ ...init, scale: nextScale });
      }
    };
    const onUp = () => {
      setSnapGuides({ x: false, y: false });
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  // --- Timeline Scrubbing, Panning, Zooming, & Dragging Blocks / Keyframes ---
  const clientXToTimelineSec = useCallback(
    (clientX: number) => {
      const scroller = timelineTracksRef.current;
      if (!scroller) return 0;
      const rect = scroller.getBoundingClientRect();
      const x = Math.max(0, clientX - rect.left + scroller.scrollLeft);
      return x / pxPerSec;
    },
    [pxPerSec]
  );

  const handleRulerPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    const updateAt = (clientX: number) => seekTimeline(clientXToTimelineSec(clientX));
    updateAt(e.clientX);
    const onMove = (mv: PointerEvent) => updateAt(mv.clientX);
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  // Drag anywhere on empty timeline space to scrub (or Middle-Mouse / Alt+Drag to pan horizontally!)
  const handleTimelineBgPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const scroller = timelineTracksRef.current;
    if (!scroller) return;
    if (e.button === 1 || e.altKey) {
      e.preventDefault();
      const startX = e.clientX;
      const initScroll = scroller.scrollLeft;
      const onMove = (mv: PointerEvent) => {
        scroller.scrollLeft = Math.max(0, initScroll - (mv.clientX - startX));
      };
      const onUp = () => {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
      };
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
      return;
    }
    const updateAt = (clientX: number) => seekTimeline(clientXToTimelineSec(clientX));
    updateAt(e.clientX);
    const onMove = (mv: PointerEvent) => updateAt(mv.clientX);
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const handleTimelineWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    const scroller = timelineTracksRef.current;
    if (!scroller) return;
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.18 : 1 / 1.18;
      setPxPerSec((z) => Math.max(minPxPerSec, Math.min(120, Number((z * factor).toFixed(3)))));
    } else if (e.shiftKey || Math.abs(e.deltaX) > 0) {
      scroller.scrollLeft += e.deltaX || e.deltaY;
    }
  };

  const startDragPlayhead = (e: React.PointerEvent) => {
    e.stopPropagation();
    e.preventDefault();
    const updateAt = (clientX: number) => seekTimeline(clientXToTimelineSec(clientX));
    const onMove = (mv: PointerEvent) => updateAt(mv.clientX);
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const startDragWorkspaceSplit = (e: React.PointerEvent) => {
    e.preventDefault();
    const startY = e.clientY;
    const initH = workspaceHeight;
    const onMove = (mv: PointerEvent) => {
      setWorkspaceHeight(Math.max(330, Math.min(680, Math.round(initH + (mv.clientY - startY)))));
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  // Drag a CapCut-style Keyframe Diamond (◆) freely left & right along its V1 video segment!
  const startDragKeyframeOnTimeline = (
    e: React.PointerEvent,
    seg: ComputedSegment,
    kf: EditorKeyframe
  ) => {
    e.stopPropagation();
    e.preventDefault();
    setSelectedSegId(seg.id);
    setCanvasSel({ kind: "keyframe", segId: seg.id, kfId: kf.id });
    setInspectorTab("clip");
    if (trackCtrl.videoLocked) {
      flashToast("Track V1 Video terkunci — buka kunci untuk menggeser keyframe.");
      return;
    }
    const startX = e.clientX;
    const initTime = kf.time;
    setDraggingKfId(kf.id);
    seekTimeline(seg.tlStart + initTime);

    const onMove = (mv: PointerEvent) => {
      const dt = (mv.clientX - startX) / pxPerSec;
      const nextTime = Number(Math.max(0, Math.min(seg.tlDuration, initTime + dt)).toFixed(2));
      commitChange(
        (prev) => ({
          ...prev,
          segments: prev.segments.map((s) => {
            if (s.id !== seg.id) return s;
            return {
              ...s,
              keyframes: (s.keyframes || []).map((item) =>
                item.id === kf.id ? { ...item, time: nextTime } : item
              ),
            };
          }),
        }),
        false
      );
      seekTimeline(seg.tlStart + nextTime);
    };

    const onUp = () => {
      setDraggingKfId(null);
      commitChange(
        (prev) => ({
          ...prev,
          segments: prev.segments.map((s) =>
            s.id === seg.id
              ? { ...s, keyframes: [...(s.keyframes || [])].sort((a, b) => a.time - b.time) }
              : s
          ),
        }),
        true
      );
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  // Drag a V1 Video Segment horizontally to reorder directly (or click to select + scrub)
  const startDragVideoSegmentMove = (e: React.PointerEvent, seg: ComputedSegment) => {
    e.stopPropagation();
    setSelectedSegId(seg.id);
    setCanvasSel({ kind: "video" });
    setInspectorTab("clip");
    if (trackCtrl.videoLocked) return;
    const startX = e.clientX;
    let moved = false;

    const onMove = (mv: PointerEvent) => {
      const dx = mv.clientX - startX;
      if (!moved && Math.abs(dx) < 12) return;
      moved = true;
      const curSec = clientXToTimelineSec(mv.clientX);
      if (computedSegments.length <= 1) {
        seekTimeline(curSec);
        return;
      }
      const curIdx = computedSegments.findIndex((s) => s.id === seg.id);
      const targetIdx = computedSegments.findIndex(
        (s) => curSec >= s.tlStart && curSec <= s.tlEnd
      );
      if (curIdx >= 0 && targetIdx >= 0 && targetIdx !== curIdx) {
        commitChange((prev) => {
          const idx = prev.segments.findIndex((s) => s.id === seg.id);
          if (idx < 0 || idx === targetIdx) return prev;
          const next = [...prev.segments];
          const [item] = next.splice(idx, 1);
          next.splice(targetIdx, 0, item);
          return { ...prev, segments: next };
        }, false);
      }
    };

    const onUp = (up: PointerEvent) => {
      if (!moved) {
        // Simple click inside V1 segment also moves playhead right where you clicked!
        seekTimeline(clientXToTimelineSec(up.clientX));
      }
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  // Drag Voiceover or BGM bar directly left/right on Audio Track!
  const startDragAudioBar = (e: React.PointerEvent, kind: "ext" | "bgm") => {
    e.stopPropagation();
    setCanvasSel(kind === "ext" ? { kind: "audio_ext" } : { kind: "audio_bgm" });
    setInspectorTab("audio");
    if (trackCtrl.audioLocked) {
      flashToast("Track Audio terkunci.");
      return;
    }
    const startX = e.clientX;
    const initOffset = kind === "ext" ? editor.audio.ext_start || 0 : editor.audio.bgm_start || 0;
    const onMove = (mv: PointerEvent) => {
      const dt = (mv.clientX - startX) / pxPerSec;
      const next = Number(Math.max(0, Math.min(totalDuration - 0.5, initOffset + dt)).toFixed(2));
      commitChange(
        (prev) => ({
          ...prev,
          audio:
            kind === "ext"
              ? { ...prev.audio, ext_start: next }
              : { ...prev.audio, bgm_start: next },
        }),
        false
      );
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const startDragTextTimeline = (
    e: React.PointerEvent,
    ov: EditorTextOverlay,
    mode: "move" | "left" | "right"
  ) => {
    e.stopPropagation();
    if (trackCtrl.textLocked) {
      flashToast("Track T1 Teks terkunci.");
      return;
    }
    setCanvasSel({ kind: "text", id: ov.id });
    setInspectorTab("text");
    const startX = e.clientX;
    const initStart = ov.start;
    const initEnd = ov.end;
    const dur = initEnd - initStart;

    const onMove = (mv: PointerEvent) => {
      const dt = (mv.clientX - startX) / pxPerSec;
      if (mode === "move") {
        const ns = Math.max(0, Math.min(totalDuration - dur, initStart + dt));
        handleUpdateTextOverlay(ov.id, { start: Number(ns.toFixed(2)), end: Number((ns + dur).toFixed(2)) }, false);
      } else if (mode === "left") {
        const ns = Math.max(0, Math.min(initEnd - 0.4, initStart + dt));
        handleUpdateTextOverlay(ov.id, { start: Number(ns.toFixed(2)) }, false);
      } else {
        const ne = Math.max(initStart + 0.4, Math.min(totalDuration, initEnd + dt));
        handleUpdateTextOverlay(ov.id, { end: Number(ne.toFixed(2)) }, false);
      }
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const startDragVideoTrim = (
    e: React.PointerEvent,
    seg: ComputedSegment,
    edge: "left" | "right"
  ) => {
    e.stopPropagation();
    if (trackCtrl.videoLocked) {
      flashToast("Track V1 Video terkunci.");
      return;
    }
    setSelectedSegId(seg.id);
    setCanvasSel({ kind: "video" });
    setInspectorTab("clip");
    const startX = e.clientX;
    const initS0 = seg.source_start;
    const initS1 = seg.source_end;
    const spd = seg.speed || 1.0;
    const maxD = project.duration || 86400;

    const onMove = (mv: PointerEvent) => {
      const dtSrc = ((mv.clientX - startX) / pxPerSec) * spd;
      if (edge === "left") {
        const ns = Math.max(0, Math.min(initS1 - 0.5, initS0 + dtSrc));
        handleUpdateSegment(seg.id, { source_start: Number(ns.toFixed(2)) }, false);
      } else {
        const ne = Math.max(initS0 + 0.5, Math.min(maxD, initS1 + dtSrc));
        handleUpdateSegment(seg.id, { source_end: Number(ne.toFixed(2)) }, false);
      }
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const filteredTranscript: TranscriptSegment[] = useMemo(() => {
    const q = transcriptQuery.trim().toLowerCase();
    if (!q) return project.transcript.slice(0, 120);
    return project.transcript.filter((s) => s.text.toLowerCase().includes(q)).slice(0, 120);
  }, [project.transcript, transcriptQuery]);

  const visibleOverlays = useMemo(
    () =>
      trackCtrl.textHidden
        ? []
        : editor.text_overlays.filter((t) => playhead >= t.start && playhead <= t.end),
    [editor.text_overlays, playhead, trackCtrl.textHidden]
  );

  const fitPxPerSec = useMemo(() => computeFitPxPerSec(totalDuration), [totalDuration]);
  const minPxPerSec = Math.max(0.03, Number((fitPxPerSec * 0.35).toFixed(3)));
  const timelineWidthPx = Math.max(
    timelineViewportWidth + 240,
    Math.ceil((totalDuration + Math.max(12, totalDuration * 0.2)) * pxPerSec)
  );
  const tickStep = pickTickStep(pxPerSec);
  const maxRulerSec = Math.ceil(timelineWidthPx / Math.max(0.03, pxPerSec));
  const ticks: number[] = [];
  for (let t = 0; t <= maxRulerSec && ticks.length < 240; t += tickStep) ticks.push(t);
  const skipStepSec = totalDuration > 300 ? 5 : 1;

  const handleRenderClick = async () => {
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    setIsPlaying(false);
    setSaveState("saved");
    const effectiveEditor: EditorTimelineConfig = {
      ...editor,
      video_layers: (editor.video_layers || [])
        .filter((lv) => !layerTrackCtrl[lv.track]?.hidden)
        .map((lv) => ({
          ...lv,
          mute: lv.mute || Boolean(layerTrackCtrl[lv.track]?.muted),
        })),
      text_overlays: trackCtrl.textHidden ? [] : editor.text_overlays,
      audio: {
        ...editor.audio,
        orig_volume: trackCtrl.videoMuted ? 0 : editor.audio.orig_volume,
        ext_volume: trackCtrl.audioMuted ? 0 : editor.audio.ext_volume,
        bgm_volume: trackCtrl.audioMuted ? 0 : editor.audio.bgm_volume,
      },
    };
    await onRenderWithEditor(clip.id, effectiveEditor);
    setShowRenderedPreview(true);
  };

  const hookBannerX = editor.hook_banner_x ?? 0.5;
  const hookBannerY = editor.hook_banner_y ?? 0.18;
  const hookBannerSize = editor.hook_banner_size ?? 46;
  const showHookNow =
    (reframe.show_hook_banner ?? true) && playhead <= (reframe.hook_banner_duration ?? 4);

  return (
    <div className="flex-1 flex flex-col bg-[#F5F4F0] text-[#141413] select-none">
      {/* Hidden source videos driving our 9:16 Canvas (V1 primary + V2/V3/transition secondary) */}
      {project.video_url && (
        <>
          <video
            ref={videoRef}
            src={mediaUrl(project.video_url)}
            crossOrigin="anonymous"
            preload="auto"
            onLoadedData={() => seekTimeline(playheadRef.current)}
            onSeeked={() => drawFrame()}
            className="hidden"
          />
          <video
            ref={overlayVideoRef}
            src={mediaUrl(project.video_url)}
            crossOrigin="anonymous"
            preload="auto"
            muted
            onSeeked={() => drawFrame()}
            className="hidden"
          />
        </>
      )}
      {/* Hidden synchronized audio elements for live External Audio & Backsound (BGM) preview */}
      {clip.ext_audio_url && (
        <audio
          ref={extAudioRef}
          src={`${mediaUrl(clip.ext_audio_url)}?v=${encodeURIComponent(clip.updated_at)}`}
          preload="auto"
          className="hidden"
        />
      )}
      {clip.bgm_url && (
        <audio
          ref={bgmAudioRef}
          src={`${mediaUrl(clip.bgm_url)}?v=${encodeURIComponent(clip.updated_at)}`}
          preload="auto"
          loop
          className="hidden"
        />
      )}

      {/* SLIM, PROPER EDITOR ACTION BAR */}
      <div className="border-b border-[#E6E4DD] bg-[#FAF9F6] px-4 lg:px-5 py-1.5 flex flex-wrap items-center justify-between gap-2">
        {/* Left: Active Clip Selector + History */}
        <div className="flex items-center gap-2 min-w-0">
          <select
            value={clip.id}
            onChange={(e) => onSelectClip(e.target.value)}
            className="rounded-xl bg-white border border-[#E6E4DD] px-2.5 py-1.5 text-xs font-medium text-[#141413] max-w-[260px] truncate focus:outline-none focus:border-[#141413]"
          >
            {project.clips.map((c, idx) => (
              <option key={c.id} value={c.id}>
                Klip #{idx + 1} • {c.title.slice(0, 40)}
              </option>
            ))}
          </select>

          <div className="flex items-center rounded-xl bg-white border border-[#E6E4DD] p-0.5">
            <button
              type="button"
              onClick={handleUndo}
              disabled={historyPast.length === 0}
              className="p-1.5 rounded-lg hover:bg-[#EFEDE7] text-[#141413] disabled:opacity-30 transition"
              title="Undo (Ctrl+Z)"
            >
              <Undo2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={handleRedo}
              disabled={historyFuture.length === 0}
              className="p-1.5 rounded-lg hover:bg-[#EFEDE7] text-[#141413] disabled:opacity-30 transition"
              title="Redo (Ctrl+Y)"
            >
              <Redo2 className="w-3.5 h-3.5" />
            </button>
          </div>

          <button
            type="button"
            onClick={handleResetEditor}
            className="px-2.5 py-1.5 rounded-xl bg-white hover:bg-[#EFEDE7] border border-[#E6E4DD] text-[11px] text-[#5E5C56] hover:text-[#141413] flex items-center gap-1 transition"
            title="Reset timeline & posisi ke awal"
          >
            <RotateCcw className="w-3 h-3" /> Reset
          </button>
        </div>

        {/* Center: Save status + Shortcut Help Popover */}
        <div className="flex items-center gap-2 relative">
          <span className="text-[11px] font-medium inline-flex items-center gap-1">
            {saveState === "saving" ? (
              <span className="text-[#141413] flex items-center gap-1">
                <Loader2 className="w-3 h-3 animate-spin" /> Menyimpan...
              </span>
            ) : saveState === "dirty" ? (
              <span className="text-[#8C8980]">Perubahan belum disimpan...</span>
            ) : (
              <span className="text-[#0D7A5F] flex items-center gap-1">
                <Check className="w-3 h-3" /> Tersimpan
              </span>
            )}
          </span>

          <button
            type="button"
            onClick={() => setShowShortcutsPopover((v) => !v)}
            className="p-1.5 rounded-xl bg-white hover:bg-[#EFEDE7] border border-[#E6E4DD] text-[#5E5C56] hover:text-[#141413] transition"
            title="Lihat shortcut keyboard"
          >
            <HelpCircle className="w-3.5 h-3.5" />
          </button>

          {showShortcutsPopover && (
            <div className="absolute right-0 top-9 z-40 w-60 rounded-xl border border-[#E6E4DD] bg-white p-3 shadow-xl space-y-1.5 text-[11px] text-[#5E5C56]">
              <div className="flex items-center justify-between font-display font-bold text-[#141413] pb-1 border-b border-[#EFEDE7]">
                <span>Shortcut Keyboard</span>
                <button onClick={() => setShowShortcutsPopover(false)}>
                  <X className="w-3.5 h-3.5 text-[#8C8980] hover:text-[#141413]" />
                </button>
              </div>
              <div className="flex justify-between"><span>Play / Pause</span><kbd className="px-1.5 rounded bg-[#EFEDE7] text-[#141413] font-mono text-[10px]">Space</kbd></div>
              <div className="flex justify-between"><span>Potong (Split)</span><kbd className="px-1.5 rounded bg-[#EFEDE7] text-[#141413] font-mono text-[10px]">S</kbd></div>
              <div className="flex justify-between"><span>Hapus Scene / Efek</span><kbd className="px-1.5 rounded bg-[#EFEDE7] text-[#141413] font-mono text-[10px]">Del / Bksp</kbd></div>
              <div className="flex justify-between"><span>Undo / Redo</span><kbd className="px-1.5 rounded bg-[#EFEDE7] text-[#141413] font-mono text-[10px]">Ctrl+Z/Y</kbd></div>
              <div className="pt-1 text-[10px] text-[#8C8980]">
                Pilih scene, teks, keyframe ◆, audio, subtitle, atau efek warna lalu tekan <strong>Del</strong> / <strong>Backspace</strong> untuk menghapus.
              </div>
            </div>
          )}
        </div>

        {/* Right: Preview MP4 + Dynamic Export + Download */}
        <div className="flex items-center gap-2">
          {clip.export_url && (
            <button
              type="button"
              onClick={() => setShowRenderedPreview((v) => !v)}
              className={`px-3 py-1.5 rounded-xl text-xs font-medium border transition ${
                showRenderedPreview
                  ? "bg-[#0D7A5F]/10 border-[#0D7A5F]/30 text-[#0D7A5F]"
                  : "bg-white border-[#E6E4DD] text-[#141413] hover:bg-[#EFEDE7]"
              }`}
            >
              {showRenderedPreview ? "Kembali ke Canvas" : "Hasil MP4"}
            </button>
          )}
          <button
            type="button"
            disabled={isBusy}
            onClick={handleRenderClick}
            className="px-3.5 py-1.5 rounded-xl bg-[#0D7A5F] hover:bg-[#0A634D] text-white text-xs font-semibold flex items-center gap-1.5 disabled:opacity-40 transition"
          >
            {clip.export_status === "rendering" ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Video className="w-3.5 h-3.5" />
            )}
            Export {activeRatio}
          </button>
          {clip.export_url && (
            <a
              href={`${API_BASE}/api/clips/${clip.id}/download`}
              className="p-1.5 rounded-xl bg-white hover:bg-[#EFEDE7] border border-[#E6E4DD] text-[#0D7A5F] transition"
              title="Download MP4"
            >
              <Download className="w-4 h-4" />
            </a>
          )}
        </div>
      </div>

      {statusToast && (
        <div className="bg-[#141413] px-4 py-1.5 text-center text-xs text-white">
          {statusToast}
        </div>
      )}

      {/* UPPER WORKSPACE (Balanced 3-5-4 Pro NLE layout; Theater Mode expands Player 100%) */}
      <div
        style={{ height: `${workspaceHeight}px` }}
        className={`grid border-b border-[#E6E4DD] ${
          isExpandedPreview ? "grid-cols-1" : "grid-cols-1 lg:grid-cols-12"
        }`}
      >
        {/* SECTION 1 (LEFT): ASSET & CLIP LIBRARY */}
        {!isExpandedPreview && (
        <div className="lg:col-span-3 border-r border-[#E6E4DD] bg-white flex flex-col overflow-hidden">
          <div className="grid grid-cols-3 border-b border-[#E6E4DD] p-1.5 gap-1 bg-[#FAF9F6]">
            {(
              [
                { id: "clips", label: "Klip", icon: Film },
                { id: "text_presets", label: "Teks", icon: Type },
                { id: "transcript", label: "Transkrip", icon: Subtitles },
              ] as const
            ).map((t) => {
              const Icon = t.icon;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setLeftTab(t.id)}
                  className={`py-1.5 rounded-xl text-[11px] font-semibold flex items-center justify-center gap-1.5 transition ${
                    leftTab === t.id
                      ? "bg-[#141413] text-white"
                      : "text-[#5E5C56] hover:text-[#141413] hover:bg-[#EFEDE7]"
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" /> {t.label}
                </button>
              );
            })}
          </div>

          <div className="p-3 overflow-y-auto flex-1 space-y-2.5">
            {leftTab === "clips" && (
              <>
                {/* Collapsible Add Segment from Main Video */}
                <div className="rounded-xl border border-[#E6E4DD] bg-[#FAF9F6] overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setShowAddSegmentForm((v) => !v)}
                    className="w-full px-3 py-2 flex items-center justify-between text-xs font-semibold text-[#141413] hover:bg-[#EFEDE7] transition"
                  >
                    <span className="flex items-center gap-1.5">
                      <Plus className="w-3.5 h-3.5 text-[#0D7A5F]" /> Tambah Potongan Video Utama
                    </span>
                    <span className="text-[10px] text-[#8C8980]">{showAddSegmentForm ? "Tutup" : "Buka"}</span>
                  </button>
                  {showAddSegmentForm && (
                    <div className="px-3 pb-3 pt-2 space-y-2 border-t border-[#E6E4DD]">
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="text-[10px] text-[#5E5C56] block mb-0.5">Mulai (mm:dd)</label>
                          <input
                            type="text"
                            value={addStartInput}
                            onChange={(e) => setAddStartInput(e.target.value)}
                            className="w-full rounded-lg bg-white border border-[#E6E4DD] px-2 py-1 text-xs font-mono text-[#141413]"
                            placeholder="00:00"
                          />
                        </div>
                        <div>
                          <label className="text-[10px] text-[#5E5C56] block mb-0.5">Selesai (mm:dd)</label>
                          <input
                            type="text"
                            value={addEndInput}
                            onChange={(e) => setAddEndInput(e.target.value)}
                            className="w-full rounded-lg bg-white border border-[#E6E4DD] px-2 py-1 text-xs font-mono text-[#141413]"
                            placeholder="00:10"
                          />
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          const s0 = parseTimeInput(addStartInput) ?? 0;
                          const s1 = parseTimeInput(addEndInput) ?? s0 + 10;
                          handleAddSourceSegment(s0, Math.max(s0 + 1, s1));
                        }}
                        className="w-full py-1.5 rounded-lg bg-[#141413] hover:bg-[#2A2A27] text-white text-xs font-semibold transition"
                      >
                        + Masukkan ke Timeline
                      </button>
                    </div>
                  )}
                </div>

                {/* Quick Full Video Loader (if no full-video clip exists yet) */}
                {onLoadFullVideo &&
                  project.duration > 5 &&
                  !project.clips.some(
                    (c) => c.start_time <= 1 && c.end_time >= project.duration - 2
                  ) && (
                    <button
                      type="button"
                      disabled={loadingFullVideo}
                      onClick={async () => {
                        setLoadingFullVideo(true);
                        try {
                          await onLoadFullVideo();
                        } finally {
                          setLoadingFullVideo(false);
                        }
                      }}
                      className="w-full px-3 py-2 rounded-xl border border-[#0D7A5F]/30 bg-[#0D7A5F]/8 hover:bg-[#0D7A5F]/15 text-xs font-semibold text-[#0D7A5F] flex items-center justify-between transition disabled:opacity-50"
                    >
                      <span className="flex items-center gap-1.5">
                        {loadingFullVideo ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Film className="w-3.5 h-3.5" />
                        )}
                        Muat Video Full ({formatTime(project.duration)})
                      </span>
                      <span className="text-[10px] font-mono">00:00–Akhir</span>
                    </button>
                  )}

                {/* Quick Clip Switcher List */}
                <div className="text-[10px] font-mono font-semibold uppercase tracking-wider text-[#8C8980] px-1 pt-1">
                  Daftar Klip Project ({project.clips.length})
                </div>
                <div className="space-y-1.5">
                  {project.clips.map((c, idx) => {
                    const active = c.id === clip.id;
                    const isFullVid =
                      project.duration > 5 &&
                      c.start_time <= 1 &&
                      c.end_time >= project.duration - 2;
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => onSelectClip(c.id)}
                        className={`w-full text-left rounded-xl border p-2.5 transition ${
                          active
                            ? "bg-[#FAF9F6] border-[#141413]"
                            : "bg-white border-[#E6E4DD] hover:border-[#B5B1A6]"
                        }`}
                      >
                        <div className="flex items-center justify-between text-[10px] text-[#5E5C56]">
                          <span className="font-mono">
                            {isFullVid ? "FULL" : `#${idx + 1}`} • {formatTime(c.start_time)}–{formatTime(c.end_time)}
                          </span>
                          {isFullVid ? (
                            <span className="px-1.5 py-0.5 rounded bg-[#0D7A5F]/10 text-[#0D7A5F] font-mono text-[9px] font-semibold">
                              Manual
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-0.5 text-[#0D7A5F] font-mono font-bold">
                              <Flame className="w-2.5 h-2.5" /> {c.viral_score}
                            </span>
                          )}
                        </div>
                        <div className="text-xs font-semibold text-[#141413] line-clamp-1 mt-0.5">
                          {c.title}
                        </div>
                      </button>
                    );
                  })}
                </div>
                {project.clips.length === 1 &&
                  project.duration > 5 &&
                  project.clips[0].start_time <= 1 &&
                  project.clips[0].end_time >= project.duration - 2 && (
                    <p className="text-[11px] text-[#8C8980] leading-relaxed px-1 pt-1">
                      Mode edit manual video penuh aktif. Gunakan <strong className="text-[#141413]">Split (S)</strong> untuk memotong langsung, atau jalankan <strong className="text-[#141413]">Auto-Clipper</strong> untuk memunculkan daftar klip otomatis di sini.
                    </p>
                  )}
              </>
            )}

            {leftTab === "text_presets" && (
              <div className="space-y-2.5">
                <button
                  type="button"
                  onClick={() => handleAddTextOverlay({ text: "Teks Baru" })}
                  className="w-full py-2 rounded-xl bg-[#141413] hover:bg-[#2A2A27] text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition"
                >
                  <Plus className="w-3.5 h-3.5" /> Tambah Teks Bebas
                </button>

                <div className="text-[10px] font-mono font-semibold uppercase tracking-wider text-[#8C8980] px-1 pt-1">
                  Template Teks Siap Pakai
                </div>

                {[
                  {
                    label: "Hook Viral Kuning",
                    sample: "TONTON SAMPAI HABIS!",
                    sampleCls: "bg-[#141413] text-yellow-300 font-black",
                    preset: { text: "TONTON SAMPAI HABIS!", y: 0.24, font_size: 54, color: "#FACC15", bg_color: "#000000" },
                  },
                  {
                    label: "Badge Part / Episode",
                    sample: "PART 1",
                    sampleCls: "bg-red-600 text-white font-black",
                    preset: { text: "PART 1", x: 0.24, y: 0.14, font_size: 40, color: "#FFFFFF", bg_color: "#DC2626" },
                  },
                  {
                    label: "Reaksi / Komentar",
                    sample: "Gak nyangka banget!",
                    sampleCls: "bg-[#141413] text-white font-bold",
                    preset: { text: "Gak nyangka banget!", y: 0.48, font_size: 50, color: "#FFFFFF", bg_color: "transparent" },
                  },
                  {
                    label: "Call to Action (CTA)",
                    sample: "KOMEN DI BAWAH",
                    sampleCls: "bg-[#0D7A5F] text-white font-black",
                    preset: { text: "KOMEN DI BAWAH", y: 0.72, font_size: 46, color: "#FFFFFF", bg_color: "#0D7A5F" },
                  },
                ].map((tpl) => (
                  <button
                    key={tpl.label}
                    type="button"
                    onClick={() => handleAddTextOverlay(tpl.preset)}
                    className="w-full text-left rounded-xl border border-[#E6E4DD] bg-[#FAF9F6] hover:border-[#141413] p-2.5 space-y-1.5 transition"
                  >
                    <div className="text-[11px] font-semibold text-[#141413]">{tpl.label}</div>
                    <div className={`inline-block px-2 py-0.5 rounded text-[10px] ${tpl.sampleCls}`}>
                      {tpl.sample}
                    </div>
                  </button>
                ))}
              </div>
            )}

            {leftTab === "transcript" && (
              <div className="space-y-2">
                <input
                  type="text"
                  value={transcriptQuery}
                  onChange={(e) => setTranscriptQuery(e.target.value)}
                  placeholder="Cari kalimat di video utama..."
                  className="w-full rounded-xl bg-[#F5F4F0] border border-[#E6E4DD] focus:bg-white focus:border-[#141413] px-2.5 py-1.5 text-xs text-[#141413] placeholder:text-[#8C8980] focus:outline-none"
                />
                <div className="space-y-1.5">
                  {filteredTranscript.map((seg) => (
                    <div
                      key={seg.id}
                      className="rounded-xl border border-[#E6E4DD] bg-[#FAF9F6] p-2 space-y-1"
                    >
                      <div className="flex items-center justify-between text-[10px]">
                        <span className="font-mono text-[#0D7A5F] font-medium">
                          {formatTime(seg.start_time)} – {formatTime(seg.end_time)}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            handleAddSourceSegment(
                              Math.max(0, seg.start_time - 0.3),
                              Math.min(project.duration || seg.end_time + 2, seg.end_time + 2.5)
                            )
                          }
                          className="px-1.5 py-0.5 rounded bg-white border border-[#E6E4DD] hover:border-[#141413] text-[#141413] font-semibold transition"
                        >
                          + Tambah
                        </button>
                      </div>
                      <p className="text-[11px] text-[#5E5C56] leading-snug">{seg.text}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
        )}

        {/* SECTION 2 (CENTER): CAPCUT / PREMIERE-STYLE PROGRAM MONITOR */}
        <div
          className={`${
            isExpandedPreview ? "col-span-1" : "lg:col-span-5"
          } bg-[#141413] flex flex-col justify-between relative overflow-hidden min-w-0`}
        >
          {/* Aligned Slim Monitor Header Bar (Matches Left & Right Panel Header Height!) */}
          <div className="bg-[#FAF9F6] border-b border-[#E6E4DD] px-3 py-1.5 flex items-center justify-between gap-2 shrink-0 h-[42px]">
            <div className="flex items-center gap-2 min-w-0">
              <span className="font-display text-xs font-bold text-[#141413] tracking-tight">
                Player
              </span>
              <span className="font-mono text-[10px] text-[#8C8980] hidden sm:inline">
                {vp.outW}×{vp.outH}
              </span>
              {canvasSel.kind !== "none" && !showRenderedPreview && (
                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-[#0D7A5F]/10 text-[#0D7A5F] text-[10px] font-semibold">
                  <Move className="w-2.5 h-2.5" />
                  {canvasSel.kind === "hook"
                    ? "Hook"
                    : canvasSel.kind === "subtitle"
                      ? "Subtitle"
                      : canvasSel.kind === "video"
                        ? "Scene"
                        : canvasSel.kind === "keyframe"
                          ? "Keyframe ◆"
                          : canvasSel.kind === "audio_ext"
                            ? "Voiceover"
                            : canvasSel.kind === "audio_bgm"
                              ? "BGM"
                              : canvasSel.kind === "color_effect"
                                ? "Efek Warna"
                                : canvasSel.kind === "watermark"
                                  ? "Watermark"
                                  : "Teks"}
                </span>
              )}
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {/* Compact Aspect Ratio Selector */}
              <select
                value={activeRatio}
                onChange={(e) => {
                  const ratio = e.target.value as AspectRatio;
                  onReframeChange({
                    ...reframe,
                    aspect_ratio: ratio,
                    mode:
                      ratio === "16:9" && reframe.mode === "split_screen"
                        ? "center"
                        : reframe.mode,
                  });
                }}
                className="rounded-lg bg-white border border-[#E6E4DD] hover:border-[#141413]/40 px-2 py-1 text-[11px] font-mono font-semibold text-[#141413] focus:outline-none cursor-pointer"
                title="Rasio Canvas Video"
              >
                <option value="9:16">9:16 Shorts</option>
                <option value="16:9">16:9 Wide</option>
                <option value="1:1">1:1 Square</option>
                <option value="4:5">4:5 Feed</option>
              </select>

              {/* Viewport Zoom Selector (Premiere/CapCut style) */}
              <select
                value={previewZoomMode === "fit" ? "fit" : String(previewZoomMode)}
                onChange={(e) =>
                  setPreviewZoomMode(
                    e.target.value === "fit" ? "fit" : Number(e.target.value)
                  )
                }
                className="rounded-lg bg-white border border-[#E6E4DD] hover:border-[#141413]/40 px-2 py-1 text-[11px] font-mono text-[#5E5C56] focus:outline-none cursor-pointer"
                title="Zoom Monitor Preview"
              >
                <option value="fit">Fit</option>
                <option value="0.5">50%</option>
                <option value="0.75">75%</option>
                <option value="1.25">125%</option>
                <option value="1.5">150%</option>
              </select>

              {/* Expand / Full Player Toggle */}
              <button
                type="button"
                onClick={() => setIsExpandedPreview((v) => !v)}
                className={`p-1.5 rounded-lg border transition ${
                  isExpandedPreview
                    ? "bg-[#141413] border-[#141413] text-white"
                    : "bg-white border-[#E6E4DD] text-[#5E5C56] hover:text-[#141413] hover:border-[#141413]/40"
                }`}
                title={isExpandedPreview ? "Kembali ke layout 3 panel" : "Perbesar Player (Full Preview)"}
              >
                {isExpandedPreview ? (
                  <Minimize2 className="w-3.5 h-3.5" />
                ) : (
                  <Maximize2 className="w-3.5 h-3.5" />
                )}
              </button>
            </div>
          </div>

          {showRenderedPreview && clip.export_url ? (
            <div
              ref={stageContainerRef}
              className="flex-1 flex flex-col items-center justify-center p-2 overflow-auto min-h-0 bg-[#141413]"
            >
              <div
                style={{ width: `${stageBox.w}px`, height: `${stageBox.h}px` }}
                className="overflow-hidden border border-[#0D7A5F] bg-black shadow-xl shrink-0"
              >
                <video
                  key={`${clip.export_url}-${clip.export_mtime || clip.updated_at}`}
                  src={`${mediaUrl(clip.export_url)}?v=${clip.export_mtime || encodeURIComponent(clip.updated_at)}`}
                  controls
                  className="w-full h-full object-contain"
                />
              </div>
            </div>
          ) : (
            <>
              {/* Clean Matte Darkroom Monitor Viewport */}
              <div
                ref={stageContainerRef}
                onPointerDown={() => {
                  setCanvasSel({ kind: "none" });
                  setInlineEditTarget(null);
                }}
                className="flex-1 flex items-center justify-center w-full min-h-0 overflow-auto p-2 bg-[#141413]"
              >
                <div
                  ref={stageOverlayRef}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    handleStageVideoPointerDown(e);
                  }}
                  style={{ width: `${stageBox.w}px`, height: `${stageBox.h}px` }}
                  className={`relative shrink-0 overflow-hidden bg-black cursor-grab active:cursor-grabbing ${
                    canvasSel.kind === "video"
                      ? "ring-2 ring-emerald-400"
                      : "ring-1 ring-white/15"
                  }`}
                >
                  <canvas
                    ref={canvasRef}
                    width={vp.canvasW}
                    height={vp.canvasH}
                    className="w-full h-full block pointer-events-none"
                  />

                  {/* CAPCUT-STYLE INTERACTIVE VIDEO TRANSFORM BOUNDING BOX + 4 CORNER SCALE HANDLES */}
                  {(canvasSel.kind === "video" || canvasSel.kind === "layer_clip") &&
                    reframe.mode !== "split_screen" &&
                    reframe.mode !== "podcast_split" &&
                    !trackCtrl.videoHidden && (() => {
                      const isLayer = canvasSel.kind === "layer_clip" && Boolean(selectedLayerClip);
                      const zVal = isLayer ? selectedLayerClip!.zoom || 1 : liveTransform.zoom;
                      const pxVal = isLayer ? selectedLayerClip!.pan_x ?? 0 : liveTransform.panX;
                      const pyVal = isLayer ? selectedLayerClip!.pan_y ?? 0 : liveTransform.panY;
                      const isCenter = reframe.mode === "center";
                      const rawW = (isCenter ? centerPanMetrics.widthRatio : 1) * zVal * 100;
                      const rawH = (isCenter ? centerPanMetrics.heightRatio : 1) * zVal * 100;
                      const rawL = (0.5 + pxVal) * 100 - rawW / 2;
                      const rawR = rawL + rawW;
                      const rawT = (0.5 + pyVal) * 100 - rawH / 2;
                      const rawB = rawT + rawH;
                      const visL = Math.max(0, Math.min(98, rawL));
                      const visR = Math.max(visL + 2, Math.min(100, rawR));
                      const visT = Math.max(0, Math.min(98, rawT));
                      const visB = Math.max(visT + 2, Math.min(100, rawB));
                      return (
                        <div
                          style={{
                            left: `${visL}%`,
                            top: `${visT}%`,
                            width: `${visR - visL}%`,
                            height: `${visB - visT}%`,
                          }}
                          className={`absolute border border-dashed pointer-events-none z-15 ${
                            isLayer ? "border-indigo-400/95" : "border-emerald-400/90"
                          }`}
                        >
                          {isLayer && (
                            <span className="absolute top-1 left-1 px-1.5 py-0.5 rounded bg-indigo-600/90 text-white text-[8px] font-mono font-bold shadow">
                              V{selectedLayerClip!.track}
                            </span>
                          )}
                          {(
                            [
                              ["-left-1.5 -top-1.5 cursor-nwse-resize", "tl"],
                              ["-right-1.5 -top-1.5 cursor-nesw-resize", "tr"],
                              ["-left-1.5 -bottom-1.5 cursor-nesw-resize", "bl"],
                              ["-right-1.5 -bottom-1.5 cursor-nwse-resize", "br"],
                            ] as const
                          ).map(([posCls, key]) => (
                            <div
                              key={key}
                              onPointerDown={startScaleVideoOnStage}
                              className={`pointer-events-auto absolute ${posCls} w-3.5 h-3.5 rounded-full bg-white border-2 shadow-md hover:scale-125 transition-transform ${
                                isLayer ? "border-indigo-500" : "border-emerald-400"
                              }`}
                              title="Tarik sudut untuk skala/zoom video langsung di layar"
                            />
                          ))}
                        </div>
                      );
                    })()}

                  {/* MAGNETIC CENTER SNAP GUIDES */}
                  {snapGuides.x && (
                    <div className="absolute top-0 bottom-0 left-1/2 -translate-x-1/2 w-[1px] border-l border-dashed border-emerald-400 z-40 pointer-events-none" />
                  )}
                  {snapGuides.y && (
                    <div className="absolute left-0 right-0 top-1/2 -translate-y-1/2 h-[1px] border-t border-dashed border-emerald-400 z-40 pointer-events-none" />
                  )}

                  {/* INTERACTIVE SPLIT-SCREEN DIVIDER BAR */}
                  {(reframe.mode === "split_screen" || reframe.mode === "podcast_split") && (
                    <div
                      onPointerDown={startDragSplitDivider}
                      style={{ top: `${reframe.split_ratio * 100}%` }}
                      className="absolute left-0 right-0 h-3 -translate-y-1/2 z-20 cursor-ns-resize group flex items-center justify-center"
                      title="Tarik naik/turun untuk ubah proporsi Facecam vs Konten"
                    >
                      <div className="w-full h-[2px] bg-white/55 group-hover:bg-white transition" />
                      <div className="absolute px-2 py-0.5 rounded-full bg-[#141413]/90 border border-white/40 text-[8px] font-mono text-white opacity-80 group-hover:opacity-100">
                        {Math.round(reframe.split_ratio * 100)}% / {Math.round((1 - reframe.split_ratio) * 100)}%
                      </div>
                    </div>
                  )}

                  {/* DRAGGABLE & RESIZABLE WATERMARK PNG */}
                  {(reframe.use_watermark ?? true) && project.watermark_url && (
                    <div
                      onPointerDown={(e) => startDragWatermark(e, "move")}
                      style={{
                        left: `${localWmCfg.x * 100}%`,
                        top: `${localWmCfg.y * 100}%`,
                        width: `${localWmCfg.scale * 100}%`,
                      }}
                      className={`absolute -translate-x-1/2 -translate-y-1/2 z-20 cursor-move ${
                        canvasSel.kind === "watermark"
                          ? "ring-2 ring-cyan-400 rounded"
                          : "hover:ring-1 hover:ring-white/50 rounded"
                      }`}
                      title="Drag Watermark • Tarik sudut untuk resize"
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={mediaUrl(project.watermark_url)}
                        alt="Watermark"
                        draggable={false}
                        style={{ opacity: localWmCfg.opacity }}
                        className="w-full h-auto block pointer-events-none"
                      />
                      {canvasSel.kind === "watermark" && (
                        <div
                          onPointerDown={(e) => startDragWatermark(e, "resize")}
                          className="absolute -right-1.5 -bottom-1.5 w-3.5 h-3.5 rounded-full bg-cyan-400 border-2 border-zinc-950 cursor-nwse-resize"
                        />
                      )}
                    </div>
                  )}

                  {/* MARQUEE RUNNING TEXT BAND PREVIEW */}
                  {(reframe.marquee_enabled ?? false) && (
                    <div
                      className={`absolute inset-x-0 z-20 px-2 py-0.5 text-[10px] font-black uppercase truncate text-center pointer-events-none ${
                        (reframe.marquee_position || "top") === "top" ? "top-[4.8%]" : "bottom-[8.5%]"
                      }`}
                      style={{
                        backgroundColor:
                          MARQUEE_STYLES.find((m) => m.id === (reframe.marquee_style || "lime_dark"))?.bg ||
                          "#B8FF00",
                        color:
                          MARQUEE_STYLES.find((m) => m.id === (reframe.marquee_style || "lime_dark"))?.fg ||
                          "#111111",
                      }}
                    >
                      {(reframe.marquee_text || clip.title).toUpperCase()} •{" "}
                      {(reframe.marquee_text || clip.title).toUpperCase()}
                    </div>
                  )}

                  {/* ANTI-COPYRIGHT TEXT WATERMARK PREVIEW */}
                  {(reframe.text_watermark_enabled ?? false) && (reframe.text_watermark || "").trim() && (
                    <div
                      style={{ opacity: reframe.text_watermark_opacity ?? 0.35 }}
                      className={`absolute z-20 pointer-events-none font-bold text-white drop-shadow-[0_1px_3px_rgba(0,0,0,0.9)] ${
                        reframe.text_watermark_mode === "static_corner"
                          ? "top-[10%] right-[6%] text-xs"
                          : reframe.text_watermark_mode === "diagonal_subtle"
                            ? "top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 -rotate-24 text-lg"
                            : "top-[42%] left-1/2 -translate-x-1/2 text-xs"
                      }`}
                    >
                      {reframe.text_watermark}
                    </div>
                  )}

                  {/* DRAGGABLE, RESIZABLE & INLINE-EDITABLE HOOK HEADER BANNER */}
                  {showHookNow && (() => {
                    const hMeta = getHookStyleMeta(reframe.hook_style);
                    return (
                    <div
                      onPointerDown={(e) => startDragHookBanner(e, "move")}
                      onDoubleClick={(e) => {
                        e.stopPropagation();
                        setCanvasSel({ kind: "hook" });
                        setInlineEditTarget({ kind: "hook" });
                      }}
                      style={{
                        left: `${hookBannerX * 100}%`,
                        top: `${hookBannerY * 100}%`,
                        backgroundColor: hMeta.bg,
                        color: hMeta.fg,
                        borderTop: hMeta.accent ? `3px solid ${hMeta.accent}` : undefined,
                        fontStyle: reframe.hook_style === "estetik" ? "italic" : "normal",
                        fontFamily: reframe.hook_style === "estetik" ? "Georgia, serif" : "inherit",
                      }}
                      className={`absolute -translate-x-1/2 -translate-y-1/2 z-20 px-2.5 py-1.5 rounded-md font-black text-center cursor-move shadow-md ${
                        reframe.hook_style === "estetik" || reframe.hook_style === "polaroid" ? "" : "uppercase"
                      } ${
                        canvasSel.kind === "hook"
                          ? "ring-2 ring-cyan-400 shadow-lg"
                          : "hover:ring-1 hover:ring-amber-300/60"
                      }`}
                      title="Drag posisi • Double-click untuk edit teks • Tarik pojok untuk ubah ukuran"
                    >
                      {inlineEditTarget?.kind === "hook" ? (
                        <input
                          autoFocus
                          type="text"
                          value={reframe.hook_banner_text || clip.title}
                          onPointerDown={(e) => e.stopPropagation()}
                          onChange={(e) =>
                            onReframeChange({ ...reframe, hook_banner_text: e.target.value })
                          }
                          onBlur={() => setInlineEditTarget(null)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" || e.key === "Escape") setInlineEditTarget(null);
                          }}
                          style={{ color: hMeta.fg }}
                          className="bg-transparent text-xs text-center outline-none rounded px-1 w-full min-w-[140px]"
                        />
                      ) : (
                        <ScaledPreviewText
                          text={(reframe.hook_banner_text || clip.title).slice(0, 75)}
                          targetFontPx={hookBannerSize * previewScaleRatio}
                          maxWidthPx={Math.round(stageBox.w * 0.85)}
                          style={{
                            color: hMeta.fg,
                            textShadow:
                              reframe.hook_style === "glitch"
                                ? "-2px 0 #FF2A3C, 2px 0 #00E5FF"
                                : undefined,
                          }}
                          className={`font-black ${
                            reframe.hook_style === "estetik" || reframe.hook_style === "polaroid" ? "" : "uppercase"
                          }`}
                        />
                      )}

                      {canvasSel.kind === "hook" && (
                        <>
                          <button
                            type="button"
                            onPointerDown={(e) => e.stopPropagation()}
                            onClick={() => {
                              onReframeChange({ ...reframe, show_hook_banner: false });
                              setCanvasSel({ kind: "none" });
                            }}
                            className="absolute -top-2 -right-2 w-4 h-4 rounded-full bg-red-500 text-white flex items-center justify-center shadow z-20"
                            title="Sembunyikan Hook Header"
                          >
                            <X className="w-2.5 h-2.5" />
                          </button>
                          <div
                            onPointerDown={(e) => startDragHookBanner(e, "resize")}
                            className="absolute -right-1.5 -bottom-1.5 w-3.5 h-3.5 rounded-full bg-cyan-400 border-2 border-zinc-950 cursor-nwse-resize z-20"
                            title="Tarik untuk ubah ukuran Hook Header"
                          />
                        </>
                      )}
                    </div>
                    );
                  })()}

                  {/* DRAGGABLE, RESIZABLE & INLINE-EDITABLE CUSTOM TEXT OVERLAYS */}
                  {visibleOverlays.map((ov) => {
                    const isSel = canvasSel.kind === "text" && canvasSel.id === ov.id;
                    const isInline = inlineEditTarget?.kind === "text" && inlineEditTarget.id === ov.id;
                    const hasBg = ov.bg_color && ov.bg_color !== "transparent";
                    return (
                      <div
                        key={ov.id}
                        onPointerDown={(e) => startDragOverlayOnStage(e, ov, "move")}
                        onDoubleClick={(e) => {
                          e.stopPropagation();
                          setCanvasSel({ kind: "text", id: ov.id });
                          setInlineEditTarget({ kind: "text", id: ov.id });
                        }}
                        style={{
                          left: `${ov.x * 100}%`,
                          top: `${ov.y * 100}%`,
                          backgroundColor: hasBg ? ov.bg_color : "transparent",
                        }}
                        className={`absolute -translate-x-1/2 -translate-y-1/2 z-30 px-2 py-1 rounded text-center cursor-move ${
                          isSel
                            ? "ring-2 ring-cyan-400 shadow-lg"
                            : "hover:ring-1 hover:ring-white/60"
                        }`}
                        title="Drag posisi • Double-click untuk edit teks • Tarik pojok untuk resize"
                      >
                        {isInline ? (
                          <input
                            autoFocus
                            type="text"
                            value={ov.text}
                            onPointerDown={(e) => e.stopPropagation()}
                            onChange={(e) => handleUpdateTextOverlay(ov.id, { text: e.target.value })}
                            onBlur={() => setInlineEditTarget(null)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter" || e.key === "Escape") setInlineEditTarget(null);
                            }}
                            className="bg-zinc-900/90 text-white text-xs text-center outline-none rounded px-1 w-full min-w-[110px]"
                          />
                        ) : (
                          <ScaledPreviewText
                            text={ov.text}
                            targetFontPx={ov.font_size * previewScaleRatio}
                            maxWidthPx={Math.round(stageBox.w * 0.85)}
                            style={{
                              color: ov.color,
                              fontWeight: ov.bold ? 900 : 500,
                              textShadow: hasBg ? "none" : "0 2px 6px rgba(0,0,0,0.95)",
                            }}
                          />
                        )}

                        {isSel && (
                          <>
                            <button
                              type="button"
                              onPointerDown={(e) => e.stopPropagation()}
                              onClick={() => handleDeleteTextOverlay(ov.id)}
                              className="absolute -top-2 -right-2 w-4 h-4 rounded-full bg-red-500 text-white flex items-center justify-center shadow z-20"
                              title="Hapus Teks"
                            >
                              <X className="w-2.5 h-2.5" />
                            </button>
                            <div
                              onPointerDown={(e) => startDragOverlayOnStage(e, ov, "resize")}
                              className="absolute -right-1.5 -bottom-1.5 w-3.5 h-3.5 rounded-full bg-cyan-400 border-2 border-zinc-950 cursor-nwse-resize z-20"
                              title="Tarik untuk ubah ukuran teks"
                            />
                          </>
                        )}
                      </div>
                    );
                  })}

                  {/* FREELY DRAGGABLE (2D X/Y) & 8-HANDLE DYNAMICALLY RESIZABLE AUTO SUBTITLE */}
                  {activeSubtitleText && (
                    <div
                      data-subtitle-box="true"
                      onPointerDown={(e) => startDragSubtitle(e, "move")}
                      style={{
                        left: `${(editor.subtitle_x ?? 0.5) * 100}%`,
                        bottom: `${Math.min(92, Math.max(4, (editor.subtitle_y_margin / 1920) * 100))}%`,
                      }}
                      className={`absolute -translate-x-1/2 z-20 px-1.5 py-1 rounded text-center cursor-move ${
                        activeSubtitlePreview.isGuide ? "opacity-65 border border-dashed border-cyan-300/80" : ""
                      } ${
                        canvasSel.kind === "subtitle"
                          ? "ring-2 ring-cyan-400 bg-black/30"
                          : "hover:ring-1 hover:ring-yellow-300/60"
                      }`}
                      title="Drag bebas • Tarik sisi kiri/kanan (Lebar), atas/bawah (Tinggi), atau 4 sudut secara diagonal (Skala Proporsional)"
                    >
                      {activeSubtitlePreview.isGuide && (
                        <div className="absolute -top-4 left-1/2 -translate-x-1/2 whitespace-nowrap px-1.5 py-0.5 rounded bg-cyan-500/90 text-[8px] font-semibold text-zinc-950 pointer-events-none">
                          Preview Posisi (Jeda)
                        </div>
                      )}
                      {(() => {
                        const sMeta = getSubtitleStyleMeta(reframe.subtitle_style);
                        const hasCard =
                          sMeta.isTorn || sMeta.isPolaroid || sMeta.isPill || sMeta.isBox;
                        return (
                          <div
                            style={{
                              backgroundColor: hasCard ? sMeta.bg : "transparent",
                              borderRadius: sMeta.isPill ? "999px" : hasCard ? "6px" : undefined,
                              padding: hasCard ? "4px 10px" : undefined,
                            }}
                          >
                            <ScaledPreviewText
                              text={activeSubtitleText}
                              targetFontPx={editor.subtitle_size * previewScaleRatio}
                              scaleY={(editor.subtitle_scale_y ?? 100) / 100}
                              boxWidthPx={Math.round((editor.subtitle_width ?? 0.84) * stageBox.w)}
                              style={{
                                color: sMeta.highlightColor,
                                fontStyle: sMeta.italic ? "italic" : "normal",
                                fontFamily: sMeta.serif ? "Georgia, serif" : "inherit",
                                textShadow: sMeta.isGlitch
                                  ? "-2px 0 #FF2A3C, 2px 0 #00E5FF"
                                  : hasCard
                                    ? "none"
                                    : "0 2px 4px rgba(0,0,0,0.95)",
                              }}
                              className="font-black"
                            />
                          </div>
                        );
                      })()}

                      {canvasSel.kind === "subtitle" && (
                        <>
                          {/* Left & Right Width Resize Handles */}
                          <div
                            onPointerDown={(e) => startDragSubtitle(e, "width-left")}
                            className="absolute -left-1.5 top-1/2 -translate-y-1/2 w-2 h-4 rounded-full bg-cyan-400 border border-zinc-950 cursor-ew-resize shadow z-10"
                            title="Tarik kiri/kanan untuk ubah Lebar Subtitle"
                          />
                          <div
                            onPointerDown={(e) => startDragSubtitle(e, "width-right")}
                            className="absolute -right-1.5 top-1/2 -translate-y-1/2 w-2 h-4 rounded-full bg-cyan-400 border border-zinc-950 cursor-ew-resize shadow z-10"
                            title="Tarik kiri/kanan untuk ubah Lebar Subtitle"
                          />

                          {/* Top & Bottom Height Stretch Handles */}
                          <div
                            onPointerDown={(e) => startDragSubtitle(e, "height-top")}
                            className="absolute left-1/2 -translate-x-1/2 -top-1.5 w-5 h-2 rounded-full bg-cyan-400 border border-zinc-950 cursor-ns-resize shadow z-10"
                            title="Tarik naik/turun untuk ubah Tinggi Subtitle"
                          />
                          <div
                            onPointerDown={(e) => startDragSubtitle(e, "height-bottom")}
                            className="absolute left-1/2 -translate-x-1/2 -bottom-1.5 w-5 h-2 rounded-full bg-cyan-400 border border-zinc-950 cursor-ns-resize shadow z-10"
                            title="Tarik naik/turun untuk ubah Tinggi Subtitle"
                          />

                          {/* 4 Diagonal Corner Proportional Scale Handles (higher z-index so never blocked!) */}
                          <div
                            onPointerDown={(e) => startDragSubtitle(e, "corner-tl")}
                            className="absolute -left-2 -top-2 w-3.5 h-3.5 rounded-full bg-white border-2 border-cyan-400 cursor-nwse-resize shadow-md z-20 hover:scale-125 transition-transform"
                            title="Tarik diagonal untuk besar/kecilkan Subtitle secara proporsional"
                          />
                          <div
                            onPointerDown={(e) => startDragSubtitle(e, "corner-tr")}
                            className="absolute -right-2 -top-2 w-3.5 h-3.5 rounded-full bg-white border-2 border-cyan-400 cursor-nesw-resize shadow-md z-20 hover:scale-125 transition-transform"
                            title="Tarik diagonal untuk besar/kecilkan Subtitle secara proporsional"
                          />
                          <div
                            onPointerDown={(e) => startDragSubtitle(e, "corner-bl")}
                            className="absolute -left-2 -bottom-2 w-3.5 h-3.5 rounded-full bg-white border-2 border-cyan-400 cursor-nesw-resize shadow-md z-20 hover:scale-125 transition-transform"
                            title="Tarik diagonal untuk besar/kecilkan Subtitle secara proporsional"
                          />
                          <div
                            onPointerDown={(e) => startDragSubtitle(e, "corner-br")}
                            className="absolute -right-2 -bottom-2 w-3.5 h-3.5 rounded-full bg-white border-2 border-cyan-400 cursor-nwse-resize shadow-md z-20 hover:scale-125 transition-transform"
                            title="Tarik diagonal untuk besar/kecilkan Subtitle secara proporsional"
                          />
                        </>
                      )}
                    </div>
                  )}

                  {/* Safe-Zone Guide */}
                  {showSafeZone && (
                    <>
                      <div className="absolute right-1 bottom-[18%] w-6 h-[34%] rounded bg-red-500/20 border border-red-500/60 pointer-events-none z-10" />
                      <div className="absolute bottom-0 inset-x-0 h-[17%] bg-red-500/20 border-t border-red-500/60 pointer-events-none z-10 flex items-center justify-center text-[8px] font-bold text-red-200">
                        ZONA CAPTION TIKTOK / SHORTS
                      </div>
                    </>
                  )}
                </div>
              </div>

              {/* CapCut / Premiere-Style Mini Scrubber + Clean Transport Controls */}
              <div className="w-full bg-[#1C1C1A] border-t border-white/10 shrink-0">
                {/* Interactive Player Scrubber Track */}
                <div
                  onPointerDown={(e) => {
                    const rect = e.currentTarget.getBoundingClientRect();
                    const scrubAt = (cx: number) => {
                      const pct = Math.max(0, Math.min(1, (cx - rect.left) / Math.max(1, rect.width)));
                      seekTimeline(pct * totalDuration);
                    };
                    scrubAt(e.clientX);
                    const onMove = (mv: PointerEvent) => scrubAt(mv.clientX);
                    const onUp = () => {
                      window.removeEventListener("pointermove", onMove);
                      window.removeEventListener("pointerup", onUp);
                    };
                    window.addEventListener("pointermove", onMove);
                    window.addEventListener("pointerup", onUp);
                  }}
                  className="h-2 w-full bg-white/8 hover:bg-white/12 cursor-pointer relative group"
                  title="Klik atau geser untuk scrub cepat"
                >
                  <div
                    style={{
                      width: `${Math.min(100, Math.max(0, (playhead / Math.max(0.1, totalDuration)) * 100))}%`,
                    }}
                    className="h-full bg-[#0D7A5F] relative"
                  >
                    <span className="absolute right-0 top-1/2 -translate-y-1/2 translate-x-1/2 w-2.5 h-2.5 rounded-full bg-white shadow opacity-0 group-hover:opacity-100 transition" />
                  </div>
                </div>

                {/* Transport Row */}
                <div className="px-3 py-1.5 flex items-center justify-between gap-2">
                  <div className="text-[11px] font-mono text-white min-w-[104px] tabular-nums">
                    <span className="text-emerald-400 font-semibold">{formatTime(playhead)}</span>
                    <span className="text-white/35"> / {formatTime(totalDuration)}</span>
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => seekTimeline(0)}
                      className="p-1.5 rounded-lg text-white/70 hover:text-white hover:bg-white/10 transition"
                      title="Ke awal (00:00)"
                    >
                      <SkipBack className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => seekTimeline(Math.max(0, playhead - skipStepSec))}
                      className="p-1.5 rounded-lg text-white/70 hover:text-white hover:bg-white/10 transition"
                      title={`Mundur ${skipStepSec} detik`}
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsPlaying((p) => !p)}
                      className="w-8 h-8 rounded-full bg-white hover:bg-[#F5F4F0] text-[#141413] flex items-center justify-center shadow-sm transition mx-0.5"
                      title="Play / Pause (Space)"
                    >
                      {isPlaying ? (
                        <Pause className="w-3.5 h-3.5 fill-current" />
                      ) : (
                        <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => seekTimeline(Math.min(totalDuration, playhead + skipStepSec))}
                      className="p-1.5 rounded-lg text-white/70 hover:text-white hover:bg-white/10 transition"
                      title={`Maju ${skipStepSec} detik`}
                    >
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => seekTimeline(totalDuration)}
                      className="p-1.5 rounded-lg text-white/70 hover:text-white hover:bg-white/10 transition"
                      title="Ke akhir klip"
                    >
                      <SkipForward className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <div className="flex items-center justify-end gap-1.5 min-w-[104px]">
                    {selectedSegment &&
                      (Math.abs(liveTransform.panX) > 0.005 ||
                        Math.abs(liveTransform.panY) > 0.005 ||
                        Math.abs(liveTransform.zoom - 1.0) > 0.01 ||
                        liveTransform.opacity < 0.99 ||
                        (selectedSegment.keyframes?.length || 0) > 0) && (
                      <button
                        type="button"
                        onClick={() => handleApplyKeyframePreset("clear")}
                        className="px-2 py-1 rounded-md bg-white/10 hover:bg-white/15 text-[10px] text-white/90 transition"
                        title="Reset posisi, zoom, & keyframe video"
                      >
                        Reset
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setShowSafeZone((v) => !v)}
                      className={`px-2 py-1 rounded-md text-[10px] border flex items-center gap-1 transition ${
                        showSafeZone
                          ? "bg-[#0D7A5F] border-[#0D7A5F] text-white"
                          : "bg-white/8 border-white/12 text-white/70 hover:text-white"
                      }`}
                      title="Tampilkan / Sembunyikan Safe-Zone"
                    >
                      <ShieldCheck className="w-3 h-3" /> Safe
                    </button>
                  </div>
                </div>
              </div>
            </>
          )}
        </div>

        {/* SECTION 3 (RIGHT): INSPECTOR */}
        {!isExpandedPreview && (
        <div className="lg:col-span-4 border-l border-[#E6E4DD] bg-white flex flex-col overflow-hidden">
          <div className="grid grid-cols-5 border-b border-[#E6E4DD] p-1.5 gap-1 bg-[#FAF9F6]">
            {(
              [
                { id: "clip", label: "Klip", icon: Sliders },
                { id: "text", label: "Teks", icon: Type },
                { id: "color", label: "Warna", icon: Palette },
                { id: "subtitle", label: "Sub", icon: Subtitles },
                { id: "audio", label: "Audio", icon: AudioLines },
              ] as const
            ).map((t) => {
              const Icon = t.icon;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setInspectorTab(t.id)}
                  className={`py-1.5 rounded-xl text-[11px] font-semibold flex items-center justify-center gap-1 transition ${
                    inspectorTab === t.id
                      ? "bg-[#141413] text-white"
                      : "text-[#5E5C56] hover:text-[#141413] hover:bg-[#EFEDE7]"
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" /> {t.label}
                </button>
              );
            })}
          </div>

          <div className="p-3.5 overflow-y-auto flex-1 space-y-3.5">
            {/* INSPECTOR: LAYER VIDEO CLIP (V2, V3, ...) */}
            {inspectorTab === "clip" && selectedLayerClip && (
              <>
                <div className="flex items-center justify-between gap-2">
                  <div className="font-display text-xs font-bold text-[#141413] flex items-center gap-1.5">
                    <span className="px-1.5 py-0.5 rounded bg-indigo-600 text-white font-mono text-[10px]">
                      V{selectedLayerClip.track}
                    </span>
                    Klip Layer Transisi
                  </div>
                  <button
                    type="button"
                    onClick={() => setCanvasSel({ kind: "video" })}
                    className="text-[10px] text-[#5E5C56] hover:text-[#141413] underline"
                  >
                    Edit V1
                  </button>
                </div>

                {/* Layer Position & Track Switcher */}
                <div className="rounded-xl border border-indigo-200 bg-indigo-50/60 p-3 space-y-2.5">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-semibold text-indigo-950 flex items-center gap-1.5">
                      <Layers className="w-3.5 h-3.5 text-indigo-600" /> Track Layer
                    </span>
                    <span className="font-mono text-[10px] text-indigo-800">
                      Mulai {formatTime(selectedLayerClip.timeline_start)} •{" "}
                      {(
                        (selectedLayerClip.source_end - selectedLayerClip.source_start) /
                        Math.max(0.5, selectedLayerClip.speed || 1)
                      ).toFixed(1)}
                      s
                    </span>
                  </div>
                  <div className="flex items-center gap-1 flex-wrap">
                    {visibleOverlayTracks
                      .slice()
                      .reverse()
                      .map((trNum) => (
                        <button
                          key={trNum}
                          type="button"
                          onClick={() => handleUpdateLayerClip(selectedLayerClip.id, { track: trNum })}
                          className={`px-2 py-1 rounded-lg text-[10px] font-mono font-bold border transition ${
                            selectedLayerClip.track === trNum
                              ? "bg-indigo-600 text-white border-indigo-600"
                              : "bg-white text-indigo-900 border-indigo-200 hover:border-indigo-400"
                          }`}
                        >
                          V{trNum}
                        </button>
                      ))}
                    <button
                      type="button"
                      onClick={handleAddVideoLayerTrack}
                      className="px-2 py-1 rounded-lg text-[10px] font-semibold bg-white text-indigo-700 border border-dashed border-indigo-300 hover:bg-indigo-100 transition"
                    >
                      + Layer
                    </button>
                  </div>
                </div>

                {/* Layer Fade / Slide Transitions */}
                <div className="rounded-xl border border-[#E6E4DD] bg-[#FAF9F6] p-3 space-y-2.5">
                  <div className="text-xs font-semibold text-[#141413] flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-[#0D7A5F]" /> Transisi Layer (Masuk &amp; Keluar)
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[10px] text-[#5E5C56] mb-1">Transisi Masuk</label>
                      <select
                        value={selectedLayerClip.transition_in || "fade"}
                        onChange={(e) =>
                          handleUpdateLayerClip(selectedLayerClip.id, {
                            transition_in: e.target.value as LayerTransitionInType,
                          })
                        }
                        className="w-full rounded-lg bg-white border border-[#E6E4DD] px-2 py-1.5 text-[11px] text-[#141413]"
                      >
                        {LAYER_TR_IN_OPTIONS.map((o) => (
                          <option key={o.id} value={o.id}>
                            {o.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <div className="flex justify-between text-[10px] mb-1">
                        <span className="text-[#5E5C56]">Durasi Masuk</span>
                        <span className="font-mono text-[#141413]">
                          {(selectedLayerClip.fade_in ?? 0.35).toFixed(2)}s
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={2.0}
                        step={0.05}
                        value={selectedLayerClip.fade_in ?? 0.35}
                        onChange={(e) =>
                          handleUpdateLayerClip(selectedLayerClip.id, {
                            fade_in: Number(e.target.value),
                          })
                        }
                        className="w-full"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[10px] text-[#5E5C56] mb-1">Transisi Keluar</label>
                      <select
                        value={selectedLayerClip.transition_out || "fade"}
                        onChange={(e) =>
                          handleUpdateLayerClip(selectedLayerClip.id, {
                            transition_out: e.target.value as LayerTransitionOutType,
                          })
                        }
                        className="w-full rounded-lg bg-white border border-[#E6E4DD] px-2 py-1.5 text-[11px] text-[#141413]"
                      >
                        {LAYER_TR_OUT_OPTIONS.map((o) => (
                          <option key={o.id} value={o.id}>
                            {o.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <div className="flex justify-between text-[10px] mb-1">
                        <span className="text-[#5E5C56]">Durasi Keluar</span>
                        <span className="font-mono text-[#141413]">
                          {(selectedLayerClip.fade_out ?? 0.35).toFixed(2)}s
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={2.0}
                        step={0.05}
                        value={selectedLayerClip.fade_out ?? 0.35}
                        onChange={(e) =>
                          handleUpdateLayerClip(selectedLayerClip.id, {
                            fade_out: Number(e.target.value),
                          })
                        }
                        className="w-full"
                      />
                    </div>
                  </div>
                </div>

                {/* Transform (Zoom, Pan X/Y, Opacity, Quick Speaker Focus) */}
                <div className="rounded-xl border border-[#E6E4DD] bg-[#FAF9F6] p-3 space-y-2.5">
                  <div>
                    <div className="flex justify-between text-[11px] mb-0.5">
                      <span className="text-[#5E5C56]">Skala / Zoom</span>
                      <span className="font-mono text-[#141413] font-semibold">
                        {Math.round((selectedLayerClip.zoom || 1) * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.5}
                      max={2.5}
                      step={0.02}
                      value={Number((selectedLayerClip.zoom || 1).toFixed(2))}
                      onChange={(e) =>
                        handleUpdateLayerClip(selectedLayerClip.id, { zoom: Number(e.target.value) })
                      }
                      className="w-full"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <div className="flex justify-between text-[10px] mb-0.5">
                        <span className="text-[#5E5C56]">Posisi X</span>
                        <span className="font-mono text-[#141413]">
                          {Math.round((selectedLayerClip.pan_x ?? 0) * 100)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={-centerPanMetrics.sliderMaxX}
                        max={centerPanMetrics.sliderMaxX}
                        step={0.02}
                        value={Number((selectedLayerClip.pan_x ?? 0).toFixed(2))}
                        onChange={(e) =>
                          handleUpdateLayerClip(selectedLayerClip.id, { pan_x: Number(e.target.value) })
                        }
                        className="w-full"
                      />
                    </div>
                    <div>
                      <div className="flex justify-between text-[10px] mb-0.5">
                        <span className="text-[#5E5C56]">Posisi Y</span>
                        <span className="font-mono text-[#141413]">
                          {Math.round((selectedLayerClip.pan_y ?? 0) * 100)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={-centerPanMetrics.sliderMaxY}
                        max={centerPanMetrics.sliderMaxY}
                        step={0.02}
                        value={Number((selectedLayerClip.pan_y ?? 0).toFixed(2))}
                        onChange={(e) =>
                          handleUpdateLayerClip(selectedLayerClip.id, { pan_y: Number(e.target.value) })
                        }
                        className="w-full"
                      />
                    </div>
                  </div>

                  {reframe.mode === "center" && centerPanMetrics.widthRatio > 1.15 && (
                    <div className="grid grid-cols-3 gap-1">
                      {[
                        {
                          label: "← Kiri",
                          pan: Number(Math.min(2.0, centerPanMetrics.maxSafePanX * 0.72).toFixed(2)),
                        },
                        { label: "Tengah", pan: 0 },
                        {
                          label: "Kanan →",
                          pan: -Number(Math.min(2.0, centerPanMetrics.maxSafePanX * 0.72).toFixed(2)),
                        },
                      ].map((btn) => (
                        <button
                          key={btn.label}
                          type="button"
                          onClick={() => handleUpdateLayerClip(selectedLayerClip.id, { pan_x: btn.pan })}
                          className={`py-1 px-1.5 rounded-lg text-[10px] font-semibold border transition ${
                            Math.abs((selectedLayerClip.pan_x ?? 0) - btn.pan) < 0.08
                              ? "bg-[#141413] text-white border-[#141413]"
                              : "bg-white hover:bg-[#EFEDE7] text-[#141413] border-[#E6E4DD]"
                          }`}
                        >
                          {btn.label}
                        </button>
                      ))}
                    </div>
                  )}

                  <div>
                    <div className="flex justify-between text-[11px] mb-0.5">
                      <span className="text-[#5E5C56]">Opasitas Layer</span>
                      <span className="font-mono text-[#141413] font-semibold">
                        {Math.round((selectedLayerClip.opacity ?? 1) * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      value={Number((selectedLayerClip.opacity ?? 1).toFixed(2))}
                      onChange={(e) =>
                        handleUpdateLayerClip(selectedLayerClip.id, { opacity: Number(e.target.value) })
                      }
                      className="w-full"
                    />
                  </div>
                </div>

                {/* Audio & Actions */}
                <div className="rounded-xl border border-[#E6E4DD] bg-[#FAF9F6] p-3 space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-[#141413] font-medium">Audio Layer V{selectedLayerClip.track}</span>
                    <button
                      type="button"
                      onClick={() =>
                        handleUpdateLayerClip(selectedLayerClip.id, {
                          mute: !selectedLayerClip.mute,
                          volume: selectedLayerClip.mute && (selectedLayerClip.volume || 0) < 0.05 ? 0.8 : selectedLayerClip.volume,
                        })
                      }
                      className={`px-2 py-0.5 rounded text-[10px] font-semibold border transition ${
                        selectedLayerClip.mute
                          ? "bg-[#D94032]/10 text-[#B32D22] border-[#D94032]/25"
                          : "bg-[#0D7A5F]/10 text-[#0D7A5F] border-[#0D7A5F]/25"
                      }`}
                    >
                      {selectedLayerClip.mute ? "Muted (Default)" : "Aktif"}
                    </button>
                  </div>
                  <div className="flex gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => handleDuplicateLayerClip(selectedLayerClip.id)}
                      className="flex-1 py-1.5 rounded-lg bg-white hover:bg-[#EFEDE7] border border-[#E6E4DD] text-[11px] font-semibold text-[#141413] flex items-center justify-center gap-1 transition"
                    >
                      <Copy className="w-3 h-3" /> Duplikat
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteLayerClip(selectedLayerClip.id)}
                      className="flex-1 py-1.5 rounded-lg bg-white hover:bg-[#D94032]/10 border border-[#E6E4DD] text-[11px] font-semibold text-[#B32D22] flex items-center justify-center gap-1 transition"
                    >
                      <Trash2 className="w-3 h-3" /> Hapus Layer
                    </button>
                  </div>
                </div>
              </>
            )}

            {/* INSPECTOR: VIDEO SEGMENT (V1) */}
            {inspectorTab === "clip" && !selectedLayerClip && selectedSegment && (
              <>
                <div className="flex items-center justify-between gap-2">
                  <div className="font-display text-xs font-bold text-[#141413] flex items-center gap-1.5">
                    <Film className="w-3.5 h-3.5 text-[#5E5C56]" />
                    V1 Segmen #{computedSegments.findIndex((s) => s.id === selectedSegment.id) + 1}
                  </div>
                  <button
                    type="button"
                    onClick={handleLiftToUpperLayer}
                    className="px-2 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-[10px] font-semibold text-indigo-800 flex items-center gap-1 transition"
                    title="Salin segmen ini ke Layer V2 di atas V1 agar bisa ditumpuk & diberi transisi fade/slide"
                  >
                    <ArrowUp className="w-3 h-3" /> Ke Layer V2
                  </button>
                </div>

                {/* V1 Cut Transition Card (for Segment #2+) */}
                {computedSegments.findIndex((s) => s.id === selectedSegment.id) > 0 && (
                  <div className="rounded-xl border border-[#0D7A5F]/25 bg-[#0D7A5F]/5 p-3 space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-[#141413] flex items-center gap-1.5">
                        <Sparkles className="w-3.5 h-3.5 text-[#0D7A5F]" /> Transisi Masuk (V1)
                      </span>
                      <span className="font-mono text-[10px] text-[#0D7A5F] font-semibold">
                        {selectedSegment.transition_in && selectedSegment.transition_in !== "none"
                          ? `${(selectedSegment.transition_duration ?? 0.4).toFixed(2)}s`
                          : "Hard Cut"}
                      </span>
                    </div>
                    <div className="grid grid-cols-3 gap-1">
                      {TRANSITION_PRESETS.slice(0, 9).map((tr) => {
                        const active = (selectedSegment.transition_in || "none") === tr.id;
                        return (
                          <button
                            key={tr.id}
                            type="button"
                            onClick={() =>
                              handleUpdateSegment(selectedSegment.id, {
                                transition_in: tr.id,
                                transition_duration: selectedSegment.transition_duration ?? 0.4,
                              })
                            }
                            className={`py-1 px-1.5 rounded-lg text-[10px] font-semibold border transition truncate ${
                              active
                                ? "bg-[#0D7A5F] text-white border-[#0D7A5F]"
                                : "bg-white hover:bg-[#EFEDE7] text-[#141413] border-[#E6E4DD]"
                            }`}
                          >
                            {tr.short}
                          </button>
                        );
                      })}
                    </div>
                    {selectedSegment.transition_in && selectedSegment.transition_in !== "none" && (
                      <div>
                        <div className="flex justify-between text-[10px] text-[#5E5C56] mb-0.5">
                          <span>Durasi Transisi</span>
                          <span className="font-mono text-[#141413]">
                            {(selectedSegment.transition_duration ?? 0.4).toFixed(2)}s
                          </span>
                        </div>
                        <input
                          type="range"
                          min={0.15}
                          max={1.5}
                          step={0.05}
                          value={selectedSegment.transition_duration ?? 0.4}
                          onChange={(e) =>
                            handleUpdateSegment(selectedSegment.id, {
                              transition_duration: Number(e.target.value),
                            })
                          }
                          className="w-full"
                        />
                      </div>
                    )}
                  </div>
                )}

                {/* Speed Control */}
                <div className="rounded-xl border border-[#E6E4DD] bg-[#FAF9F6] p-3 space-y-2">
                  <div className="flex justify-between text-xs">
                    <span className="text-[#141413] font-medium flex items-center gap-1.5">
                      <Gauge className="w-3.5 h-3.5 text-[#5E5C56]" /> Kecepatan (Speed)
                    </span>
                    <span className="font-mono text-[#0D7A5F] font-bold">
                      {selectedSegment.speed.toFixed(2)}x
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.5}
                    max={2.0}
                    step={0.05}
                    value={selectedSegment.speed}
                    onChange={(e) =>
                      handleUpdateSegment(selectedSegment.id, { speed: Number(e.target.value) })
                    }
                    className="w-full"
                  />
                  <div className="grid grid-cols-5 gap-1">
                    {[0.5, 0.75, 1.0, 1.25, 1.5].map((sp) => (
                      <button
                        key={sp}
                        type="button"
                        onClick={() => handleUpdateSegment(selectedSegment.id, { speed: sp })}
                        className={`py-1 rounded-lg text-[10px] font-mono border transition ${
                          Math.abs(selectedSegment.speed - sp) < 0.02
                            ? "bg-[#141413] text-white border-[#141413] font-bold"
                            : "bg-white border-[#E6E4DD] text-[#5E5C56] hover:text-[#141413]"
                        }`}
                      >
                        {sp}x
                      </button>
                    ))}
                  </div>
                </div>

                {/* CapCut-Style Keyframe Animation & Transform */}
                <div className="rounded-xl border border-[#E6E4DD] bg-[#FAF9F6] p-3 space-y-2.5">
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="text-xs font-bold text-[#141413] flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5 text-[#0D7A5F]" />
                      Animasi & Keyframe
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => handleJumpKeyframe(-1)}
                        disabled={selectedSegKeyframes.length === 0}
                        className="p-1 rounded-md bg-white border border-[#E6E4DD] text-[#5E5C56] hover:text-[#141413] disabled:opacity-30 transition"
                        title="Keyframe sebelumnya"
                      >
                        <ChevronLeft className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={handleToggleKeyframe}
                        className={`px-2 py-1 rounded-lg text-[10px] font-semibold border flex items-center gap-1 transition ${
                          activeKeyframe
                            ? "bg-[#0D7A5F] border-[#0D7A5F] text-white"
                            : "bg-white border-[#D4D1C7] text-[#141413] hover:border-[#141413]"
                        }`}
                        title={
                          activeKeyframe
                            ? "Hapus keyframe di posisi playhead"
                            : "Tambah keyframe di posisi playhead (CapCut-style)"
                        }
                      >
                        <span
                          className={`inline-block w-2 h-2 rotate-45 border ${
                            activeKeyframe
                              ? "bg-white border-white"
                              : "border-[#0D7A5F] bg-[#0D7A5F]/20"
                          }`}
                        />
                        {activeKeyframe ? "Hapus KF" : "+ Keyframe"}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleJumpKeyframe(1)}
                        disabled={selectedSegKeyframes.length === 0}
                        className="p-1 rounded-md bg-white border border-[#E6E4DD] text-[#5E5C56] hover:text-[#141413] disabled:opacity-30 transition"
                        title="Keyframe berikutnya"
                      >
                        <ChevronRight className="w-3 h-3" />
                      </button>
                    </div>
                  </div>

                  {selectedSegKeyframes.length > 0 && (
                    <div className="flex items-center justify-between text-[10px] bg-white rounded-lg border border-[#E6E4DD] px-2.5 py-1">
                      <span className="font-mono text-[#0D7A5F] font-semibold">
                        ◆ {selectedSegKeyframes.length} Keyframe • Auto-KF aktif
                      </span>
                      <button
                        type="button"
                        onClick={handleToggleKeyframeEasing}
                        className="px-1.5 py-0.5 rounded bg-[#EFEDE7] hover:bg-[#E6E4DD] text-[#141413] font-mono text-[9px] font-semibold transition"
                        title="Ubah kurva interpolasi antar keyframe"
                      >
                        {(activeKeyframe?.easing || selectedSegKeyframes[0]?.easing) === "linear"
                          ? "Linear"
                          : "Ease In-Out"}
                      </button>
                    </div>
                  )}

                  {/* Zoom / Scale */}
                  <div>
                    <div className="flex items-center justify-between text-[11px] mb-0.5">
                      <span className="text-[#5E5C56]">Skala / Zoom</span>
                      <span className="font-mono text-[#141413] font-semibold">
                        {Math.round(liveTransform.zoom * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.5}
                      max={2.5}
                      step={0.02}
                      value={Number(liveTransform.zoom.toFixed(2))}
                      onChange={(e) =>
                        handleSetSegmentTransform(selectedSegment.id, selectedSegLocalTime, {
                          zoom: Number(e.target.value),
                        })
                      }
                      className="w-full"
                    />
                  </div>

                  {/* Pan X & Y */}
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <div className="flex items-center justify-between text-[10px] mb-0.5">
                        <span className="text-[#5E5C56]">Posisi X</span>
                        <span className="font-mono text-[#141413]">
                          {Math.round(liveTransform.panX * 100)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={-centerPanMetrics.sliderMaxX}
                        max={centerPanMetrics.sliderMaxX}
                        step={0.02}
                        value={Number(liveTransform.panX.toFixed(2))}
                        onChange={(e) =>
                          handleSetSegmentTransform(selectedSegment.id, selectedSegLocalTime, {
                            pan_x: Number(e.target.value),
                          })
                        }
                        className="w-full"
                      />
                    </div>
                    <div>
                      <div className="flex items-center justify-between text-[10px] mb-0.5">
                        <span className="text-[#5E5C56]">Posisi Y</span>
                        <span className="font-mono text-[#141413]">
                          {Math.round(liveTransform.panY * 100)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={-centerPanMetrics.sliderMaxY}
                        max={centerPanMetrics.sliderMaxY}
                        step={0.02}
                        value={Number(liveTransform.panY.toFixed(2))}
                        onChange={(e) =>
                          handleSetSegmentTransform(selectedSegment.id, selectedSegLocalTime, {
                            pan_y: Number(e.target.value),
                          })
                        }
                        className="w-full"
                      />
                    </div>
                  </div>

                  {/* Quick 1-click Speaker Framing for wide 16:9 source in Full 9:16 mode */}
                  {reframe.mode === "center" && centerPanMetrics.widthRatio > 1.15 && (
                    <div className="space-y-1">
                      <div className="text-[10px] text-[#5E5C56] font-medium">
                        Fokus Pembicara / Angle (Full 16:9)
                      </div>
                      <div className="grid grid-cols-3 gap-1">
                        {[
                          {
                            label: "← Kiri",
                            pan: Number(Math.min(2.0, centerPanMetrics.maxSafePanX * 0.72).toFixed(2)),
                          },
                          { label: "Tengah", pan: 0 },
                          {
                            label: "Kanan →",
                            pan: -Number(Math.min(2.0, centerPanMetrics.maxSafePanX * 0.72).toFixed(2)),
                          },
                        ].map((btn) => {
                          const isNear = Math.abs(liveTransform.panX - btn.pan) < 0.08;
                          return (
                            <button
                              key={btn.label}
                              type="button"
                              onClick={() =>
                                handleSetSegmentTransform(selectedSegment.id, selectedSegLocalTime, {
                                  pan_x: btn.pan,
                                })
                              }
                              className={`py-1 px-1.5 rounded-lg text-[10px] font-semibold border transition ${
                                isNear
                                  ? "bg-[#141413] text-white border-[#141413]"
                                  : "bg-white hover:bg-[#EFEDE7] text-[#141413] border-[#E6E4DD]"
                              }`}
                            >
                              {btn.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  <p className="text-[10px] text-[#8C8980] leading-snug">
                    Drag langsung video di layar untuk geser X/Y, tarik sudut untuk zoom, atau geser titik <strong className="text-[#141413]">◆</strong> di timeline V1.
                  </p>

                  {/* Opacity */}
                  <div>
                    <div className="flex items-center justify-between text-[11px] mb-0.5">
                      <span className="text-[#5E5C56]">Opasitas</span>
                      <span className="font-mono text-[#141413] font-semibold">
                        {Math.round(liveTransform.opacity * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      value={Number(liveTransform.opacity.toFixed(2))}
                      onChange={(e) =>
                        handleSetSegmentTransform(selectedSegment.id, selectedSegLocalTime, {
                          opacity: Number(e.target.value),
                        })
                      }
                      className="w-full"
                    />
                  </div>

                  {/* 1-Click CapCut Animation Presets */}
                  <div className="pt-1 border-t border-[#E6E4DD]/80 space-y-1.5">
                    <div className="text-[10px] font-mono uppercase tracking-wider text-[#8C8980]">
                      Preset Animasi Cepat
                    </div>
                    <div className="grid grid-cols-3 gap-1">
                      {(
                        [
                          ["zoom_in", "Zoom In"],
                          ["zoom_out", "Zoom Out"],
                          ["punch_in", "Punch In"],
                          ["pan_lr", "Pan Geser"],
                          ["fade_in", "Fade In"],
                          ["clear", "Reset"],
                        ] as const
                      ).map(([pid, label]) => (
                        <button
                          key={pid}
                          type="button"
                          onClick={() => handleApplyKeyframePreset(pid)}
                          className={`py-1 rounded-lg text-[10px] font-semibold border transition ${
                            pid === "clear"
                              ? "bg-white border-[#E6E4DD] text-[#D94032] hover:bg-[#D94032]/8"
                              : "bg-white border-[#E6E4DD] text-[#141413] hover:border-[#141413]"
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Volume & Mute */}
                <div className="rounded-xl border border-[#E6E4DD] bg-[#FAF9F6] p-3 space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-[#141413] font-medium flex items-center gap-1.5">
                      {selectedSegment.mute ? (
                        <VolumeX className="w-3.5 h-3.5 text-[#D94032]" />
                      ) : (
                        <Volume2 className="w-3.5 h-3.5 text-[#0D7A5F]" />
                      )}
                      Volume Segmen
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        handleUpdateSegment(selectedSegment.id, { mute: !selectedSegment.mute })
                      }
                      className={`px-2 py-0.5 rounded-lg text-[10px] font-semibold border transition ${
                        selectedSegment.mute
                          ? "bg-[#D94032]/10 border-[#D94032]/30 text-[#B32D22]"
                          : "bg-white border-[#E6E4DD] text-[#5E5C56]"
                      }`}
                    >
                      {selectedSegment.mute ? "Muted" : `${Math.round(selectedSegment.volume * 100)}%`}
                    </button>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={2.0}
                    step={0.05}
                    disabled={selectedSegment.mute}
                    value={selectedSegment.volume}
                    onChange={(e) =>
                      handleUpdateSegment(selectedSegment.id, { volume: Number(e.target.value) })
                    }
                    className="w-full disabled:opacity-30"
                  />
                </div>

                {/* Aspect Ratio & Framing Mode Switch */}
                <div className="rounded-xl border border-[#E6E4DD] bg-[#FAF9F6] p-3 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-[#141413]">
                      Rasio Canvas & Framing
                    </span>
                    <span className="font-mono text-[10px] text-[#0D7A5F] font-semibold">
                      {vp.outW}×{vp.outH}
                    </span>
                  </div>
                  <div className="grid grid-cols-4 gap-1.5">
                    {(["9:16", "16:9", "1:1", "4:5"] as const).map((ratio) => {
                      const meta = ASPECT_VIEWPORT[ratio];
                      const active = activeRatio === ratio;
                      return (
                        <button
                          key={ratio}
                          type="button"
                          onClick={() =>
                            onReframeChange({
                              ...reframe,
                              aspect_ratio: ratio,
                              mode:
                                ratio === "16:9" && reframe.mode === "split_screen"
                                  ? "center"
                                  : reframe.mode,
                            })
                          }
                          className={`py-1.5 px-1 rounded-lg text-center border transition ${
                            active
                              ? "bg-[#141413] text-white border-[#141413]"
                              : "bg-white border-[#E6E4DD] text-[#5E5C56] hover:text-[#141413]"
                          }`}
                        >
                          <div className="text-[11px] font-mono font-bold leading-tight">{meta.label}</div>
                          <div className={`text-[9px] leading-tight mt-0.5 ${active ? "text-white/75" : "text-[#8C8980]"}`}>
                            {meta.tag}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(
                      [
                        ["split_screen", "Gaming Split"],
                        ["podcast_split", "Podcast 2-Cam"],
                        ["talking_head", "Talking Head"],
                        ["center", "Full Cover"],
                        ["blur_fit", "Fit + Blur"],
                      ] as const
                    ).map(([m, label]) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => onReframeChange({ ...reframe, mode: m })}
                        className={`py-1.5 rounded-lg text-[10px] font-semibold border transition ${
                          reframe.mode === m
                            ? "bg-[#0D7A5F] text-white border-[#0D7A5F]"
                            : "bg-white border-[#E6E4DD] text-[#5E5C56] hover:text-[#141413]"
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
              </>
            )}

            {/* INSPECTOR: TEXT OVERLAY & HOOK HEADER */}
            {inspectorTab === "text" && (
              selectedText ? (
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="font-display text-xs font-bold text-[#141413]">Edit Layer Teks</span>
                    <button
                      type="button"
                      onClick={() => handleDeleteTextOverlay(selectedText.id)}
                      className="text-[11px] text-[#D94032] hover:underline flex items-center gap-1"
                    >
                      <Trash2 className="w-3 h-3" /> Hapus Teks
                    </button>
                  </div>

                  <textarea
                    rows={2}
                    value={selectedText.text}
                    onChange={(e) =>
                      handleUpdateTextOverlay(selectedText.id, { text: e.target.value })
                    }
                    className="w-full rounded-xl bg-[#F5F4F0] border border-[#E6E4DD] focus:bg-white focus:border-[#141413] px-3 py-2 text-xs text-[#141413] focus:outline-none"
                    placeholder="Ketik teks overlay..."
                  />

                  <div className="grid grid-cols-2 gap-2 text-[11px]">
                    <div>
                      <label className="text-[#5E5C56] block mb-1">Muncul (detik)</label>
                      <input
                        type="number"
                        step={0.2}
                        min={0}
                        max={totalDuration}
                        value={selectedText.start}
                        onChange={(e) =>
                          handleUpdateTextOverlay(selectedText.id, {
                            start: Math.max(0, Number(e.target.value)),
                          })
                        }
                        className="w-full rounded-lg bg-[#F5F4F0] border border-[#E6E4DD] px-2 py-1 font-mono text-[#141413]"
                      />
                    </div>
                    <div>
                      <label className="text-[#5E5C56] block mb-1">Hilang (detik)</label>
                      <input
                        type="number"
                        step={0.2}
                        min={0.2}
                        max={totalDuration}
                        value={selectedText.end}
                        onChange={(e) =>
                          handleUpdateTextOverlay(selectedText.id, {
                            end: Math.min(totalDuration, Math.max(selectedText.start + 0.3, Number(e.target.value))),
                          })
                        }
                        className="w-full rounded-lg bg-[#F5F4F0] border border-[#E6E4DD] px-2 py-1 font-mono text-[#141413]"
                      />
                    </div>
                  </div>

                  <div>
                    <div className="flex justify-between text-[11px] text-[#5E5C56] mb-1">
                      <span>Ukuran Font</span>
                      <span className="font-mono text-[#141413] font-medium">{selectedText.font_size}px</span>
                    </div>
                    <input
                      type="range"
                      min={24}
                      max={104}
                      step={2}
                      value={selectedText.font_size}
                      onChange={(e) =>
                        handleUpdateTextOverlay(selectedText.id, { font_size: Number(e.target.value) })
                      }
                      className="w-full"
                    />
                  </div>

                  <div>
                    <div className="text-[11px] text-[#5E5C56] mb-1.5">Warna Teks</div>
                    <div className="flex items-center gap-2">
                      {TEXT_COLOR_SWATCHES.map((col) => (
                        <button
                          key={col}
                          type="button"
                          onClick={() => handleUpdateTextOverlay(selectedText.id, { color: col })}
                          style={{ backgroundColor: col }}
                          className={`w-6 h-6 rounded-full border-2 transition ${
                            selectedText.color === col ? "border-[#141413] scale-110" : "border-[#D4D1C7]"
                          }`}
                        />
                      ))}
                    </div>
                  </div>

                  <div>
                    <div className="text-[11px] text-[#5E5C56] mb-1.5">Background Box</div>
                    <div className="flex flex-wrap gap-1.5">
                      {TEXT_BG_SWATCHES.map((bg) => (
                        <button
                          key={bg.value}
                          type="button"
                          onClick={() => handleUpdateTextOverlay(selectedText.id, { bg_color: bg.value })}
                          className={`px-2 py-1 rounded-lg text-[10px] border transition ${
                            selectedText.bg_color === bg.value
                              ? "bg-[#141413] border-[#141413] text-white font-semibold"
                              : "bg-[#F5F4F0] border-[#E6E4DD] text-[#5E5C56]"
                          }`}
                        >
                          {bg.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  {/* Hook Banner Quick Controls */}
                  <div className="rounded-xl border border-[#E6E4DD] bg-[#FAF9F6] p-3 space-y-2.5">
                    <label className="flex items-center justify-between text-xs font-semibold text-[#141413] cursor-pointer">
                      <span>Hook Header (Awal Klip)</span>
                      <input
                        type="checkbox"
                        checked={reframe.show_hook_banner ?? true}
                        onChange={(e) =>
                          onReframeChange({ ...reframe, show_hook_banner: e.target.checked })
                        }
                        className="w-4 h-4"
                      />
                    </label>
                    {(reframe.show_hook_banner ?? true) && (
                      <>
                        <input
                          type="text"
                          value={reframe.hook_banner_text || ""}
                          placeholder={clip.title}
                          onChange={(e) =>
                            onReframeChange({ ...reframe, hook_banner_text: e.target.value })
                          }
                          className="w-full rounded-lg bg-white border border-[#E6E4DD] px-2.5 py-1.5 text-xs text-[#141413] focus:outline-none focus:border-[#141413]"
                        />
                        <div>
                          <label className="text-[11px] text-[#5E5C56] block mb-1">Gaya Hook Header</label>
                          <select
                            value={reframe.hook_style || "classic_dark"}
                            onChange={(e) =>
                              onReframeChange({
                                ...reframe,
                                hook_style: e.target.value as HookStyle,
                              })
                            }
                            className="w-full rounded-lg bg-white border border-[#E6E4DD] px-2.5 py-1.5 text-xs text-[#141413]"
                          >
                            {HOOK_STYLES.map((hs) => (
                              <option key={hs.id} value={hs.id}>
                                {hs.label}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <div className="flex justify-between text-[11px] text-[#5E5C56] mb-1">
                            <span>Ukuran Hook</span>
                            <span className="font-mono text-[#141413] font-medium">{hookBannerSize}px</span>
                          </div>
                          <input
                            type="range"
                            min={24}
                            max={84}
                            step={2}
                            value={hookBannerSize}
                            onChange={(e) =>
                              commitChange((prev) => ({
                                ...prev,
                                hook_banner_size: Number(e.target.value),
                              }))
                            }
                            className="w-full"
                          />
                        </div>
                      </>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => handleAddTextOverlay()}
                    className="w-full py-2 rounded-xl bg-[#141413] hover:bg-[#2A2A27] text-white font-semibold text-xs transition"
                  >
                    + Tambah Layer Teks Baru
                  </button>
                </div>
              )
            )}

            {/* INSPECTOR: COLOR GRADING */}
            {inspectorTab === "color" && (
              <div className="space-y-3.5">
                <div>
                  <div className="font-display text-xs font-bold text-[#141413] mb-2 flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-[#0D7A5F]" /> Filter Preset
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    {COLOR_PRESETS.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => {
                          commitChange((prev) => ({
                            ...prev,
                            color: { ...prev.color, preset: p.id },
                          }));
                          setCanvasSel(p.id === "none" ? { kind: "none" } : { kind: "color_effect" });
                        }}
                        className={`rounded-xl border p-2 text-center transition ${
                          editor.color.preset === p.id
                            ? "border-[#141413] bg-[#FAF9F6] text-[#141413]"
                            : "border-[#E6E4DD] bg-white text-[#5E5C56] hover:border-[#B5B1A6]"
                        }`}
                      >
                        <div className={`h-5 rounded-md bg-gradient-to-r ${p.swatch} mb-1.5`} />
                        <div className="text-[10px] font-semibold">{p.label}</div>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="rounded-xl border border-[#E6E4DD] bg-[#FAF9F6] p-3 space-y-3">
                  <div>
                    <div className="flex justify-between text-[11px] text-[#5E5C56] mb-1">
                      <span>Brightness</span>
                      <span className="font-mono text-[#141413]">
                        {Math.round(editor.color.brightness * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={-0.3}
                      max={0.3}
                      step={0.02}
                      value={editor.color.brightness}
                      onChange={(e) =>
                        commitChange((prev) => ({
                          ...prev,
                          color: { ...prev.color, brightness: Number(e.target.value) },
                        }))
                      }
                      className="w-full"
                    />
                  </div>
                  <div>
                    <div className="flex justify-between text-[11px] text-[#5E5C56] mb-1">
                      <span>Contrast</span>
                      <span className="font-mono text-[#141413]">
                        {Math.round(editor.color.contrast * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.6}
                      max={1.6}
                      step={0.05}
                      value={editor.color.contrast}
                      onChange={(e) =>
                        commitChange((prev) => ({
                          ...prev,
                          color: { ...prev.color, contrast: Number(e.target.value) },
                        }))
                      }
                      className="w-full"
                    />
                  </div>
                  <div>
                    <div className="flex justify-between text-[11px] text-[#5E5C56] mb-1">
                      <span>Saturation</span>
                      <span className="font-mono text-[#141413]">
                        {Math.round(editor.color.saturation * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={2.0}
                      step={0.05}
                      value={editor.color.saturation}
                      onChange={(e) =>
                        commitChange((prev) => ({
                          ...prev,
                          color: { ...prev.color, saturation: Number(e.target.value) },
                        }))
                      }
                      className="w-full"
                    />
                  </div>
                </div>
              </div>
            )}

            {/* INSPECTOR: SUBTITLE STYLING */}
            {inspectorTab === "subtitle" && (
              <div className="space-y-3">
                <label className="flex items-center justify-between rounded-xl border border-[#E6E4DD] bg-[#FAF9F6] p-3 cursor-pointer">
                  <span className="text-xs font-semibold text-[#141413]">Burn-in Auto Subtitle</span>
                  <input
                    type="checkbox"
                    checked={reframe.burn_subtitles}
                    onChange={(e) =>
                      onReframeChange({ ...reframe, burn_subtitles: e.target.checked })
                    }
                    className="w-4 h-4"
                  />
                </label>

                <div className="rounded-xl border border-[#E6E4DD] bg-[#FAF9F6] p-3 space-y-3">
                  <div>
                    <label className="text-[11px] text-[#5E5C56] block mb-1">
                      Gaya Subtitle ({SUBTITLE_STYLES.length} Gaya)
                    </label>
                    <select
                      value={reframe.subtitle_style}
                      onChange={(e) =>
                        onReframeChange({
                          ...reframe,
                          subtitle_style: e.target.value as SubtitleStyle,
                        })
                      }
                      className="w-full rounded-lg bg-white border border-[#E6E4DD] px-2.5 py-1.5 text-xs text-[#141413]"
                    >
                      {SUBTITLE_STYLES.map((st) => (
                        <option key={st.id} value={st.id}>
                          {st.label}{st.tag ? ` (${st.tag})` : ""}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <div className="flex justify-between text-[11px] text-[#5E5C56] mb-1">
                      <span>Ukuran Font Subtitle</span>
                      <span className="font-mono text-[#141413]">{editor.subtitle_size}px</span>
                    </div>
                    <input
                      type="range"
                      min={12}
                      max={120}
                      step={1}
                      value={editor.subtitle_size}
                      onChange={(e) =>
                        commitChange((prev) => ({
                          ...prev,
                          subtitle_size: Number(e.target.value),
                        }))
                      }
                      className="w-full"
                    />
                  </div>

                  <div>
                    <div className="flex justify-between text-[11px] text-[#5E5C56] mb-1">
                      <span>Lebar Area Subtitle</span>
                      <span className="font-mono text-[#141413]">
                        {Math.round((editor.subtitle_width ?? 0.84) * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.16}
                      max={0.96}
                      step={0.02}
                      value={editor.subtitle_width ?? 0.84}
                      onChange={(e) =>
                        commitChange((prev) => ({
                          ...prev,
                          subtitle_width: Number(e.target.value),
                        }))
                      }
                      className="w-full"
                    />
                  </div>

                  <div>
                    <div className="flex justify-between text-[11px] text-[#5E5C56] mb-1">
                      <span>Tinggi / Skala Vertikal Huruf</span>
                      <span className="font-mono text-[#141413]">
                        {editor.subtitle_scale_y ?? 100}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={50}
                      max={180}
                      step={5}
                      value={editor.subtitle_scale_y ?? 100}
                      onChange={(e) =>
                        commitChange((prev) => ({
                          ...prev,
                          subtitle_scale_y: Number(e.target.value),
                        }))
                      }
                      className="w-full"
                    />
                  </div>

                  <div>
                    <div className="flex justify-between text-[11px] text-[#5E5C56] mb-1">
                      <span>Posisi Horizontal (X)</span>
                      <span className="font-mono text-[#141413]">
                        {Math.round((editor.subtitle_x ?? 0.5) * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.1}
                      max={0.9}
                      step={0.01}
                      value={editor.subtitle_x ?? 0.5}
                      onChange={(e) =>
                        commitChange((prev) => ({
                          ...prev,
                          subtitle_x: Number(e.target.value),
                        }))
                      }
                      className="w-full"
                    />
                  </div>

                  <div>
                    <div className="flex justify-between text-[11px] text-[#5E5C56] mb-1">
                      <span>Posisi Vertikal (dari bawah)</span>
                      <span className="font-mono text-[#141413]">{editor.subtitle_y_margin}px</span>
                    </div>
                    <input
                      type="range"
                      min={80}
                      max={1740}
                      step={10}
                      value={editor.subtitle_y_margin}
                      onChange={(e) =>
                        commitChange((prev) => ({
                          ...prev,
                          subtitle_y_margin: Number(e.target.value),
                        }))
                      }
                      className="w-full"
                    />
                  </div>

                  <button
                    type="button"
                    onClick={() =>
                      commitChange((prev) => ({
                        ...prev,
                        subtitle_x: 0.5,
                        subtitle_y_margin: 390,
                        subtitle_size: 62,
                        subtitle_width: 0.84,
                        subtitle_scale_y: 100,
                      }))
                    }
                    className="w-full py-1.5 rounded-lg bg-white hover:bg-[#EFEDE7] border border-[#E6E4DD] text-[11px] font-medium text-[#141413] transition"
                  >
                    Reset Ukuran & Posisi Subtitle
                  </button>
                </div>

                <p className="text-[11px] text-[#8C8980] leading-relaxed">
                  Tarik sisi kiri/kanan kotak untuk ubah <strong className="text-[#141413]">Lebar</strong>, atas/bawah untuk <strong className="text-[#141413]">Tinggi</strong>, atau 4 sudut untuk <strong className="text-[#141413]">Ukuran Font</strong>!
                </p>
              </div>
            )}

            {/* INSPECTOR: EXTERNAL AUDIO (UPLOAD / AI VOICE / DUCKING / BGM) & FADES */}
            {inspectorTab === "audio" && (
              <div className="space-y-3">
                <ExternalAudioPanel
                  clip={clip}
                  onUpdated={handleExternalAudioUpdated}
                  onLiveMixChange={(patch) => {
                    setEditor((prev) => {
                      const next: EditorTimelineConfig = {
                        ...prev,
                        audio: {
                          ...prev.audio,
                          ext_start: patch.ext_start ?? prev.audio.ext_start,
                          ext_volume: patch.ext_volume ?? prev.audio.ext_volume,
                          orig_volume: patch.orig_volume ?? prev.audio.orig_volume,
                          bgm_volume: patch.bgm_volume ?? prev.audio.bgm_volume,
                        },
                      };
                      scheduleSave(next);
                      return next;
                    });
                  }}
                  onOpenSettings={() => onOpenSettings?.()}
                />

                <div className="rounded-xl border border-[#E6E4DD] bg-[#FAF9F6] p-3 space-y-3">
                  <div className="font-display text-xs font-bold text-[#141413]">Transisi Fade In / Out</div>
                  <div>
                    <div className="flex justify-between text-[11px] text-[#5E5C56] mb-1">
                      <span>Fade In (Video + Audio)</span>
                      <span className="font-mono text-[#141413]">{editor.audio.fade_in.toFixed(1)}s</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={2.5}
                      step={0.1}
                      value={editor.audio.fade_in}
                      onChange={(e) =>
                        commitChange((prev) => ({
                          ...prev,
                          audio: { ...prev.audio, fade_in: Number(e.target.value) },
                        }))
                      }
                      className="w-full"
                    />
                  </div>
                  <div>
                    <div className="flex justify-between text-[11px] text-[#5E5C56] mb-1">
                      <span>Fade Out (Video + Audio)</span>
                      <span className="font-mono text-[#141413]">{editor.audio.fade_out.toFixed(1)}s</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={2.5}
                      step={0.1}
                      value={editor.audio.fade_out}
                      onChange={(e) =>
                        commitChange((prev) => ({
                          ...prev,
                          audio: { ...prev.audio, fade_out: Number(e.target.value) },
                        }))
                      }
                      className="w-full"
                    />
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
        )}
      </div>

      {/* DRAGGABLE HORIZONTAL SPLITTER BETWEEN WORKSPACE & TIMELINE */}
      <div
        onPointerDown={startDragWorkspaceSplit}
        className="h-2 bg-[#EFEDE7] hover:bg-[#0D7A5F]/25 border-b border-[#E6E4DD] cursor-ns-resize flex items-center justify-center group transition select-none"
        title="Tarik naik/turun untuk atur tinggi preview vs timeline"
      >
        <div className="w-12 h-1 rounded-full bg-[#B5B1A6] group-hover:bg-[#0D7A5F] transition" />
      </div>

      {/* BOTTOM MULTI-TRACK TIMELINE */}
      <div className="flex-1 flex flex-col bg-white min-h-[240px]">
        <div className="border-b border-[#E6E4DD] px-3 py-1.5 bg-[#FAF9F6] flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={handleSplitAtPlayhead}
              className="px-2.5 py-1 rounded-lg bg-[#141413] hover:bg-[#2A2A27] text-white text-xs font-semibold flex items-center gap-1.5 transition"
              title="Potong klip tepat di garis playhead (Shortcut: S)"
            >
              <Scissors className="w-3.5 h-3.5" /> Split (S)
            </button>

            <button
              type="button"
              onClick={() =>
                selectedLayerClip
                  ? handleDuplicateLayerClip(selectedLayerClip.id)
                  : selectedSegment && handleDuplicateSegment(selectedSegment.id)
              }
              disabled={!selectedSegment && !selectedLayerClip}
              className="px-2.5 py-1 rounded-lg bg-white hover:bg-[#EFEDE7] border border-[#E6E4DD] text-[#141413] text-xs font-medium flex items-center gap-1 disabled:opacity-35 transition"
            >
              <Copy className="w-3 h-3" /> Duplikat
            </button>

            <button
              type="button"
              onClick={handleLiftToUpperLayer}
              disabled={!selectedSegment && !selectedLayerClip}
              className="px-2.5 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-indigo-900 text-xs font-semibold flex items-center gap-1 disabled:opacity-35 transition"
              title="Salin klip terpilih ke Layer Video di atasnya (V2/V3) untuk bikin transisi berlapis"
            >
              <ArrowUp className="w-3.5 h-3.5 text-indigo-600" />
              {selectedLayerClip ? `Ke V${Math.min(6, selectedLayerClip.track + 1)}` : "Ke Layer V2"}
            </button>

            <button
              type="button"
              onClick={handleAddVideoLayerTrack}
              className="px-2.5 py-1 rounded-lg bg-white hover:bg-[#EFEDE7] border border-[#D4D1C7] text-[#141413] text-xs font-semibold flex items-center gap-1 transition"
              title="Tambah track layer video baru (V3, V4, V5, V6)"
            >
              <Layers className="w-3.5 h-3.5 text-indigo-600" /> + Layer Video
            </button>

            <div className="flex items-center rounded-lg bg-white border border-[#E6E4DD] p-0.5">
              <button
                type="button"
                onClick={() => selectedSegment && handleMoveSegment(selectedSegment.id, -1)}
                disabled={!selectedSegment}
                className="p-1 rounded hover:bg-[#EFEDE7] text-[#141413] disabled:opacity-35"
                title="Geser segmen ke kiri"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <span className="px-1 text-[10px] text-[#8C8980] flex items-center gap-0.5">
                <ArrowLeftRight className="w-3 h-3" /> Urutan
              </span>
              <button
                type="button"
                onClick={() => selectedSegment && handleMoveSegment(selectedSegment.id, 1)}
                disabled={!selectedSegment}
                className="p-1 rounded hover:bg-[#EFEDE7] text-[#141413] disabled:opacity-35"
                title="Geser segmen ke kanan"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <button
              type="button"
              onClick={() => void handleDeleteSelected()}
              className="px-2.5 py-1 rounded-lg bg-white hover:bg-[#D94032]/10 border border-[#E6E4DD] hover:border-[#D94032]/40 text-[#5E5C56] hover:text-[#B32D22] text-xs flex items-center gap-1 transition"
              title="Hapus item terpilih: Scene, Teks, Keyframe, Audio, Subtitle, atau Efek (Shortcut: Delete / Backspace)"
            >
              <Trash2 className="w-3 h-3" /> Hapus (Del)
            </button>

            <div className="h-4 w-px bg-[#E6E4DD] mx-1" />

            <button
              type="button"
              onClick={() => handleAddTextOverlay()}
              className="px-2.5 py-1 rounded-lg bg-white hover:bg-[#EFEDE7] border border-[#D4D1C7] text-[#141413] text-xs font-semibold flex items-center gap-1 transition"
            >
              <Type className="w-3.5 h-3.5" /> + Teks
            </button>
          </div>

          <div className="flex items-center gap-1.5 text-xs text-[#5E5C56]">
            <button
              type="button"
              onClick={() => setPxPerSec(fitPxPerSec)}
              className="px-2 py-1 rounded bg-white hover:bg-[#EFEDE7] border border-[#E6E4DD] text-[10px] font-mono font-medium text-[#141413] transition"
              title="Paskan seluruh durasi ke layar"
            >
              Fit
            </button>
            <button
              type="button"
              onClick={() => setPxPerSec((z) => Math.max(minPxPerSec, Number((z / 1.45).toFixed(3))))}
              className="p-1 rounded bg-white hover:bg-[#EFEDE7] border border-[#E6E4DD] transition"
              title="Zoom Out Timeline"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <span className="font-mono text-[10px] min-w-[44px] text-center text-[#141413]">
              {Math.max(1, Math.round((pxPerSec / fitPxPerSec) * 100))}%
            </span>
            <button
              type="button"
              onClick={() => setPxPerSec((z) => Math.min(80, Number((z * 1.45).toFixed(3))))}
              className="p-1 rounded bg-white hover:bg-[#EFEDE7] border border-[#E6E4DD] transition"
              title="Zoom In Timeline"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* INLINE V1 TRANSITION PICKER BAR (Appears when clicking any ⇄ junction between V1 segments) */}
        {transitionPickerSegId && (() => {
          const tSegIdx = computedSegments.findIndex((s) => s.id === transitionPickerSegId);
          const tSeg = tSegIdx > 0 ? computedSegments[tSegIdx] : null;
          if (!tSeg) return null;
          return (
            <div className="border-b border-[#0D7A5F]/25 bg-[#0D7A5F]/6 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="font-semibold text-[#141413] flex items-center gap-1 mr-1">
                  <Sparkles className="w-3.5 h-3.5 text-[#0D7A5F]" />
                  Transisi Seg #{tSegIdx} → #{tSegIdx + 1}:
                </span>
                {TRANSITION_PRESETS.map((tr) => {
                  const active = (tSeg.transition_in || "none") === tr.id;
                  return (
                    <button
                      key={tr.id}
                      type="button"
                      onClick={() =>
                        handleUpdateSegment(tSeg.id, {
                          transition_in: tr.id,
                          transition_duration: tSeg.transition_duration ?? 0.4,
                        })
                      }
                      className={`px-2 py-1 rounded-lg text-[10px] font-semibold border transition ${
                        active
                          ? "bg-[#0D7A5F] text-white border-[#0D7A5F]"
                          : "bg-white hover:bg-[#EFEDE7] text-[#141413] border-[#E6E4DD]"
                      }`}
                    >
                      {tr.label}
                    </button>
                  );
                })}
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {tSeg.transition_in && tSeg.transition_in !== "none" && (
                  <label className="flex items-center gap-1.5 text-[10px] text-[#5E5C56]">
                    <span>Durasi</span>
                    <input
                      type="range"
                      min={0.15}
                      max={1.5}
                      step={0.05}
                      value={tSeg.transition_duration ?? 0.4}
                      onChange={(e) =>
                        handleUpdateSegment(tSeg.id, {
                          transition_duration: Number(e.target.value),
                        })
                      }
                      className="w-20"
                    />
                    <span className="font-mono text-[#141413] font-semibold w-8">
                      {(tSeg.transition_duration ?? 0.4).toFixed(2)}s
                    </span>
                  </label>
                )}
                <button
                  type="button"
                  onClick={() => setTransitionPickerSegId(null)}
                  className="p-1 rounded-lg text-[#5E5C56] hover:text-[#141413] hover:bg-white transition"
                  title="Tutup pemilih transisi"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          );
        })()}

        <div className="flex flex-1 overflow-y-auto overflow-x-hidden">
          {/* CAPCUT-STYLE TRACK HEADERS (Hide, Mute, Lock, Quick Add) */}
          <div className="w-[172px] shrink-0 border-r border-[#E6E4DD] bg-[#FAF9F6] text-[11px] font-semibold text-[#5E5C56]">
            {/* Header Row */}
            <div className="h-7 border-b border-[#E6E4DD] px-2.5 flex items-center justify-between">
              <span className="font-mono text-[10px] tracking-wider text-[#8C8980]">TIMELINE</span>
              {anyTrackModified && (
                <button
                  type="button"
                  onClick={() => {
                    setTrackCtrl({
                      textHidden: false,
                      textLocked: false,
                      videoHidden: false,
                      videoMuted: false,
                      videoLocked: false,
                      subLocked: false,
                      audioMuted: false,
                      audioLocked: false,
                    });
                    setLayerTrackCtrl({});
                    if (!reframe.burn_subtitles) {
                      onReframeChange({ ...reframe, burn_subtitles: true });
                    }
                    flashToast("Semua track dibuka & aktif kembali.");
                  }}
                  className="text-[9px] font-mono text-[#0D7A5F] hover:underline"
                  title="Reset semua status Hide / Mute / Lock"
                >
                  Reset
                </button>
              )}
            </div>

            {/* T1 TEKS HEADER */}
            <div className="h-11 border-b border-[#EFEDE7] px-2.5 flex items-center justify-between gap-1">
              <span className={`flex items-center gap-1.5 truncate ${trackCtrl.textHidden ? "text-[#8C8980] line-through" : "text-[#141413]"}`}>
                <Type className="w-3.5 h-3.5 shrink-0 text-[#5E5C56]" />
                <span className="truncate">T1 Teks</span>
              </span>
              <div className="flex items-center gap-0.5 shrink-0">
                <button
                  type="button"
                  onClick={() => handleAddTextOverlay()}
                  className="p-1 rounded text-[#8C8980] hover:text-[#141413] hover:bg-[#EFEDE7] transition"
                  title="Tambah teks di posisi playhead"
                >
                  <Plus className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setTrackCtrl((p) => ({ ...p, textHidden: !p.textHidden }))
                  }
                  className={`p-1 rounded transition ${
                    trackCtrl.textHidden
                      ? "bg-[#D94032]/12 text-[#D94032]"
                      : "text-[#8C8980] hover:text-[#141413] hover:bg-[#EFEDE7]"
                  }`}
                  title={trackCtrl.textHidden ? "Tampilkan track T1 Teks" : "Sembunyikan (Hide) track T1 Teks"}
                >
                  {trackCtrl.textHidden ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setTrackCtrl((p) => ({ ...p, textLocked: !p.textLocked }))
                  }
                  className={`p-1 rounded transition ${
                    trackCtrl.textLocked
                      ? "bg-[#141413] text-white"
                      : "text-[#8C8980] hover:text-[#141413] hover:bg-[#EFEDE7]"
                  }`}
                  title={trackCtrl.textLocked ? "Buka kunci track T1 Teks" : "Kunci (Lock) track T1 Teks"}
                >
                  {trackCtrl.textLocked ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
                </button>
              </div>
            </div>

            {/* MULTI-LAYER VIDEO TRACK HEADERS (V6..V2 above V1!) */}
            {visibleOverlayTracks.map((trNum) => {
              const lc = layerTrackCtrl[trNum] || {};
              return (
                <div
                  key={`hdr-v${trNum}`}
                  className="h-12 border-b border-[#EFEDE7] px-2.5 flex items-center justify-between gap-1 bg-indigo-50/40"
                >
                  <span
                    className={`flex items-center gap-1.5 truncate ${
                      lc.hidden ? "text-[#8C8980] line-through" : "text-indigo-950"
                    }`}
                  >
                    <Layers className="w-3.5 h-3.5 shrink-0 text-indigo-600" />
                    <span className="truncate font-semibold">V{trNum} Layer</span>
                  </span>
                  <div className="flex items-center gap-0.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleAddClipToLayer(trNum)}
                      className="p-1 rounded text-indigo-700 hover:bg-indigo-100 transition"
                      title={`Tambah klip video di posisi playhead pada Layer V${trNum}`}
                    >
                      <Plus className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setLayerTrackCtrl((prev) => ({
                          ...prev,
                          [trNum]: { ...prev[trNum], hidden: !prev[trNum]?.hidden },
                        }))
                      }
                      className={`p-1 rounded transition ${
                        lc.hidden
                          ? "bg-[#D94032]/12 text-[#D94032]"
                          : "text-[#8C8980] hover:text-[#141413] hover:bg-[#EFEDE7]"
                      }`}
                      title={lc.hidden ? `Tampilkan Layer V${trNum}` : `Sembunyikan Layer V${trNum}`}
                    >
                      {lc.hidden ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setLayerTrackCtrl((prev) => ({
                          ...prev,
                          [trNum]: { ...prev[trNum], locked: !prev[trNum]?.locked },
                        }))
                      }
                      className={`p-1 rounded transition ${
                        lc.locked
                          ? "bg-[#141413] text-white"
                          : "text-[#8C8980] hover:text-[#141413] hover:bg-[#EFEDE7]"
                      }`}
                      title={lc.locked ? `Buka kunci Layer V${trNum}` : `Kunci Layer V${trNum}`}
                    >
                      {lc.locked ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
                    </button>
                  </div>
                </div>
              );
            })}

            {/* V1 VIDEO HEADER */}
            <div className="h-16 border-b border-[#EFEDE7] px-2.5 flex items-center justify-between gap-1">
              <span className={`flex items-center gap-1.5 truncate ${trackCtrl.videoHidden ? "text-[#8C8980] line-through" : "text-[#141413]"}`}>
                <Film className="w-3.5 h-3.5 shrink-0 text-[#141413]" />
                <span className="truncate">V1 Video</span>
              </span>
              <div className="flex items-center gap-0.5 shrink-0">
                <button
                  type="button"
                  onClick={() =>
                    setTrackCtrl((p) => ({ ...p, videoHidden: !p.videoHidden }))
                  }
                  className={`p-1 rounded transition ${
                    trackCtrl.videoHidden
                      ? "bg-[#D94032]/12 text-[#D94032]"
                      : "text-[#8C8980] hover:text-[#141413] hover:bg-[#EFEDE7]"
                  }`}
                  title={trackCtrl.videoHidden ? "Tampilkan video V1" : "Sembunyikan (Hide) video V1"}
                >
                  {trackCtrl.videoHidden ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setTrackCtrl((p) => ({ ...p, videoMuted: !p.videoMuted }))
                  }
                  className={`p-1 rounded transition ${
                    trackCtrl.videoMuted
                      ? "bg-[#D94032]/12 text-[#D94032]"
                      : "text-[#8C8980] hover:text-[#141413] hover:bg-[#EFEDE7]"
                  }`}
                  title={trackCtrl.videoMuted ? "Unmute audio video V1" : "Mute audio video V1"}
                >
                  {trackCtrl.videoMuted ? <VolumeX className="w-3 h-3" /> : <Volume2 className="w-3 h-3" />}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setTrackCtrl((p) => ({ ...p, videoLocked: !p.videoLocked }))
                  }
                  className={`p-1 rounded transition ${
                    trackCtrl.videoLocked
                      ? "bg-[#141413] text-white"
                      : "text-[#8C8980] hover:text-[#141413] hover:bg-[#EFEDE7]"
                  }`}
                  title={trackCtrl.videoLocked ? "Buka kunci track V1 Video" : "Kunci (Lock) track V1 Video"}
                >
                  {trackCtrl.videoLocked ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
                </button>
              </div>
            </div>

            {/* SUBTITLE HEADER */}
            <div className="h-9 border-b border-[#EFEDE7] px-2.5 flex items-center justify-between gap-1">
              <span className={`flex items-center gap-1.5 truncate ${!reframe.burn_subtitles ? "text-[#8C8980] line-through" : "text-[#0D7A5F]"}`}>
                <Subtitles className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">Subtitle</span>
              </span>
              <div className="flex items-center gap-0.5 shrink-0">
                <button
                  type="button"
                  onClick={() =>
                    onReframeChange({ ...reframe, burn_subtitles: !reframe.burn_subtitles })
                  }
                  className={`p-1 rounded transition ${
                    !reframe.burn_subtitles
                      ? "bg-[#D94032]/12 text-[#D94032]"
                      : "text-[#8C8980] hover:text-[#141413] hover:bg-[#EFEDE7]"
                  }`}
                  title={reframe.burn_subtitles ? "Sembunyikan (Hide) Auto-Subtitle" : "Tampilkan Auto-Subtitle"}
                >
                  {reframe.burn_subtitles ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setTrackCtrl((p) => ({ ...p, subLocked: !p.subLocked }))
                  }
                  className={`p-1 rounded transition ${
                    trackCtrl.subLocked
                      ? "bg-[#141413] text-white"
                      : "text-[#8C8980] hover:text-[#141413] hover:bg-[#EFEDE7]"
                  }`}
                  title={trackCtrl.subLocked ? "Buka kunci track Subtitle" : "Kunci (Lock) track Subtitle"}
                >
                  {trackCtrl.subLocked ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
                </button>
              </div>
            </div>

            {/* AUDIO HEADER */}
            <div
              className={`${
                clip.ext_audio_url && clip.bgm_url ? "h-16" : "h-11"
              } px-2.5 flex items-center justify-between gap-1 bg-emerald-50/35`}
            >
              <span
                className={`flex items-center gap-1.5 truncate ${
                  trackCtrl.audioMuted ? "text-[#8C8980] line-through" : "text-emerald-950"
                }`}
              >
                <AudioLines className="w-3.5 h-3.5 shrink-0 text-[#0D7A5F]" />
                <span className="truncate">
                  Audio{clip.ext_audio_url || clip.bgm_url ? " ●" : ""}
                </span>
              </span>
              <div className="flex items-center gap-0.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setInspectorTab("audio")}
                  className="p-1 rounded text-[#0D7A5F] hover:bg-emerald-100 transition"
                  title="Buka tab Audio (Upload MP3 / AI Voice / Backsound BGM)"
                >
                  <Plus className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setTrackCtrl((p) => ({ ...p, audioMuted: !p.audioMuted }))
                  }
                  className={`p-1 rounded transition ${
                    trackCtrl.audioMuted
                      ? "bg-[#D94032]/12 text-[#D94032]"
                      : "text-[#8C8980] hover:text-[#141413] hover:bg-[#EFEDE7]"
                  }`}
                  title={trackCtrl.audioMuted ? "Unmute Audio Eksternal & BGM" : "Mute Audio Eksternal & BGM"}
                >
                  {trackCtrl.audioMuted ? <VolumeX className="w-3 h-3" /> : <Volume2 className="w-3 h-3" />}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setTrackCtrl((p) => ({ ...p, audioLocked: !p.audioLocked }))
                  }
                  className={`p-1 rounded transition ${
                    trackCtrl.audioLocked
                      ? "bg-[#141413] text-white"
                      : "text-[#8C8980] hover:text-[#141413] hover:bg-[#EFEDE7]"
                  }`}
                  title={trackCtrl.audioLocked ? "Buka kunci track Audio" : "Kunci (Lock) track Audio"}
                >
                  {trackCtrl.audioLocked ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
                </button>
              </div>
            </div>
          </div>

          <div
            ref={timelineTracksRef}
            onWheel={handleTimelineWheel}
            className="flex-1 overflow-x-auto relative bg-[#F5F4F0] select-none"
          >
            <div
              onPointerDown={handleTimelineBgPointerDown}
              style={{ width: `${timelineWidthPx}px`, minWidth: "100%" }}
              className="relative min-h-full cursor-ew-resize"
            >
              {/* Time Ruler */}
              <div
                onPointerDown={handleRulerPointerDown}
                className="h-7 border-b border-[#E6E4DD] bg-white relative cursor-ew-resize"
              >
                {ticks.map((t) => (
                  <div
                    key={t}
                    style={{ left: `${t * pxPerSec}px` }}
                    className="absolute top-0 bottom-0 border-l border-[#E6E4DD] pl-1 text-[9px] font-mono text-[#8C8980] pt-1 pointer-events-none"
                  >
                    {formatTime(t)}
                  </div>
                ))}
              </div>

              {/* TRACK T1: TEXT OVERLAYS */}
              <div
                className={`h-11 border-b border-[#E6E4DD] relative bg-[#FAF9F6] transition ${
                  trackCtrl.textHidden ? "opacity-40" : ""
                } ${trackCtrl.textLocked ? "bg-[#EFEDE7]/70" : ""}`}
              >
                {editor.text_overlays.map((ov) => {
                  const left = ov.start * pxPerSec;
                  const width = Math.max(28, (ov.end - ov.start) * pxPerSec);
                  const isSel = ov.id === selectedTextId;
                  return (
                    <div
                      key={ov.id}
                      onPointerDown={(e) => startDragTextTimeline(e, ov, "move")}
                      style={{ left: `${left}px`, width: `${width}px` }}
                      className={`absolute top-1.5 bottom-1.5 rounded-lg border px-2 flex items-center overflow-hidden ${
                        trackCtrl.textLocked ? "cursor-not-allowed" : "cursor-move"
                      } ${
                        isSel
                          ? "bg-[#141413] border-[#141413] text-white z-10"
                          : "bg-white border-[#D4D1C7] text-[#141413] hover:border-[#141413]"
                      }`}
                    >
                      <div
                        onPointerDown={(e) => startDragTextTimeline(e, ov, "left")}
                        className="absolute left-0 top-0 bottom-0 w-2 bg-[#8C8980]/40 hover:bg-[#141413] cursor-ew-resize"
                      />
                      <span className="text-[10px] font-semibold truncate px-1">{ov.text}</span>
                      <div
                        onPointerDown={(e) => startDragTextTimeline(e, ov, "right")}
                        className="absolute right-0 top-0 bottom-0 w-2 bg-[#8C8980]/40 hover:bg-[#141413] cursor-ew-resize"
                      />
                    </div>
                  );
                })}
                {editor.text_overlays.length === 0 && (
                  <span className="text-[10px] text-[#8C8980] pl-3 leading-[44px] pointer-events-none">
                    {trackCtrl.textHidden
                      ? "Track T1 Teks disembunyikan"
                      : "Klik \"+ Teks\" untuk menambahkan teks overlay bebas"}
                  </span>
                )}
              </div>

              {/* MULTI-LAYER VIDEO TRACKS (V6..V2 — Free Position, Trim, Fade/Slide Transitions!) */}
              {visibleOverlayTracks.map((trNum) => {
                const lc = layerTrackCtrl[trNum] || {};
                const trackClips = videoLayers.filter((c) => (c.track || 2) === trNum);
                return (
                  <div
                    key={`lane-v${trNum}`}
                    className={`h-12 border-b border-[#E6E4DD] relative bg-indigo-50/25 transition ${
                      lc.hidden ? "opacity-40" : ""
                    } ${lc.locked ? "bg-[#EFEDE7]/70" : ""}`}
                  >
                    {trackClips.map((ov) => {
                      const spd = Math.max(0.5, Math.min(2.0, ov.speed || 1));
                      const ovDur = Math.max(0.2, (ov.source_end - ov.source_start) / spd);
                      const left = ov.timeline_start * pxPerSec;
                      const width = Math.max(38, ovDur * pxPerSec);
                      const isSel = selectedLayerClipId === ov.id;
                      const fiW = Math.min(
                        width * 0.42,
                        Math.max(0, (ov.fade_in ?? 0.35) * pxPerSec)
                      );
                      const foW = Math.min(
                        width * 0.42,
                        Math.max(0, (ov.fade_out ?? 0.35) * pxPerSec)
                      );
                      return (
                        <div
                          key={ov.id}
                          onPointerDown={(e) => startDragLayerClip(e, ov, "move")}
                          style={{ left: `${left}px`, width: `${width}px` }}
                          className={`absolute top-1 bottom-1 rounded-lg border px-2 flex flex-col justify-center overflow-hidden transition ${
                            lc.locked ? "cursor-not-allowed" : "cursor-grab active:cursor-grabbing"
                          } ${
                            isSel
                              ? "bg-indigo-600 border-indigo-800 text-white shadow-sm z-20 ring-1 ring-indigo-300"
                              : "bg-indigo-100/90 border-indigo-300 text-indigo-950 hover:border-indigo-600 z-10"
                          }`}
                          title="Geser kiri/kanan untuk atur waktu overlap • Geser atas/bawah untuk pindah layer • Tarik tepi untuk trim"
                        >
                          {/* Visual Fade-In / Fade-Out transition wedges */}
                          {fiW > 4 && (ov.transition_in || "fade") !== "none" && (
                            <div
                              style={{
                                width: `${fiW}px`,
                                clipPath: "polygon(0 100%, 100% 0, 0 0)",
                              }}
                              className={`absolute left-0 top-0 bottom-0 pointer-events-none ${
                                isSel ? "bg-white/25" : "bg-indigo-500/20"
                              }`}
                            />
                          )}
                          {foW > 4 && (ov.transition_out || "fade") !== "none" && (
                            <div
                              style={{
                                width: `${foW}px`,
                                clipPath: "polygon(0 0, 100% 0, 100% 100%)",
                              }}
                              className={`absolute right-0 top-0 bottom-0 pointer-events-none ${
                                isSel ? "bg-white/25" : "bg-indigo-500/20"
                              }`}
                            />
                          )}

                          <div
                            onPointerDown={(e) => startDragLayerClip(e, ov, "left")}
                            className="absolute left-0 top-0 bottom-0 w-2 bg-indigo-500/45 hover:bg-indigo-700 cursor-ew-resize z-10"
                            title="Tarik untuk trim awal klip layer"
                          />
                          <div className="flex items-center justify-between gap-1 pl-1 pr-1 pointer-events-none relative z-10">
                            <span className="text-[10px] font-bold truncate">
                              V{trNum} • {formatTime(ov.source_start)}–{formatTime(ov.source_end)}
                            </span>
                            <span
                              className={`text-[8px] font-mono shrink-0 ${
                                isSel ? "text-indigo-100" : "text-indigo-700"
                              }`}
                            >
                              {ovDur.toFixed(1)}s
                            </span>
                          </div>
                          <div className="flex items-center gap-1 pl-1 text-[8px] pointer-events-none relative z-10">
                            {(ov.transition_in || "fade") !== "none" && (ov.fade_in ?? 0.35) > 0.03 && (
                              <span
                                className={`px-1 rounded font-mono ${
                                  isSel ? "bg-white/20 text-white" : "bg-indigo-200/80 text-indigo-900"
                                }`}
                              >
                                {ov.transition_in || "fade"} {(ov.fade_in ?? 0.35).toFixed(1)}s
                              </span>
                            )}
                            {Math.abs(ov.pan_x ?? 0) > 0.05 && (
                              <span
                                className={`px-1 rounded font-mono ${
                                  isSel ? "bg-white/20 text-white" : "bg-white/75 text-indigo-900"
                                }`}
                              >
                                X:{Math.round((ov.pan_x ?? 0) * 100)}%
                              </span>
                            )}
                          </div>
                          <div
                            onPointerDown={(e) => startDragLayerClip(e, ov, "right")}
                            className="absolute right-0 top-0 bottom-0 w-2 bg-indigo-500/45 hover:bg-indigo-700 cursor-ew-resize z-10"
                            title="Tarik untuk trim akhir klip layer"
                          />
                        </div>
                      );
                    })}
                    {trackClips.length === 0 && (
                      <span className="text-[10px] text-indigo-900/45 pl-3 leading-[48px] pointer-events-none">
                        {lc.hidden
                          ? `Layer V${trNum} disembunyikan`
                          : `Klik "+" di kiri atau "Ke Layer V${trNum}" untuk menumpuk video & membuat transisi berlapis`}
                      </span>
                    )}
                  </div>
                );
              })}

              {/* TRACK V1: VIDEO SEGMENTS */}
              <div
                className={`h-16 border-b border-[#E6E4DD] relative bg-[#F5F4F0] transition ${
                  trackCtrl.videoHidden ? "opacity-45" : ""
                } ${trackCtrl.videoLocked ? "bg-[#EFEDE7]" : ""}`}
              >
                {computedSegments.map((seg, idx) => {
                  const left = seg.tlStart * pxPerSec;
                  const width = Math.max(44, seg.tlDuration * pxPerSec - 2);
                  const isSel = seg.id === selectedSegment?.id;
                  const isMuted = trackCtrl.videoMuted || seg.mute;
                  return (
                    <div
                      key={seg.id}
                      onPointerDown={(e) => startDragVideoSegmentMove(e, seg)}
                      style={{ left: `${left}px`, width: `${width}px` }}
                      className={`absolute top-1.5 bottom-1.5 rounded-xl border transition flex flex-col justify-between px-2.5 pt-1 pb-2 ${
                        trackCtrl.videoLocked ? "cursor-not-allowed" : "cursor-grab active:cursor-grabbing"
                      } ${
                        isSel
                          ? "bg-[#141413] border-[#141413] text-white shadow-sm z-10"
                          : "bg-white border-[#D4D1C7] text-[#141413] hover:border-[#141413]"
                      }`}
                    >
                      <div
                        onPointerDown={(e) => startDragVideoTrim(e, seg, "left")}
                        className="absolute left-0 top-0 bottom-0 w-2.5 rounded-l-xl bg-[#0D7A5F]/55 hover:bg-[#0D7A5F] cursor-ew-resize z-10"
                        title="Tarik kiri/kanan untuk trim awal segmen"
                      />
                      <div className="flex items-center justify-between gap-1 pl-1.5 pr-1.5 pointer-events-none">
                        <span className={`text-[10px] font-bold truncate ${isSel ? "text-white" : "text-[#141413]"}`}>
                          Seg #{idx + 1} • {formatTime(seg.source_start)}–{formatTime(seg.source_end)}
                        </span>
                        <span className={`text-[9px] font-mono shrink-0 ${isSel ? "text-white/75" : "text-[#5E5C56]"}`}>
                          {seg.tlDuration.toFixed(1)}s
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 pl-1.5 text-[9px] pointer-events-none">
                        {Math.abs(seg.speed - 1) > 0.01 && (
                          <span className={`px-1 rounded font-mono ${isSel ? "bg-white/15 text-white" : "bg-[#EFEDE7] text-[#141413]"}`}>
                            {seg.speed.toFixed(2)}x
                          </span>
                        )}
                        {Math.abs(seg.zoom - 1) > 0.01 && !(seg.keyframes && seg.keyframes.length > 0) && (
                          <span className={`px-1 rounded font-mono ${isSel ? "bg-white/15 text-white" : "bg-[#EFEDE7] text-[#141413]"}`}>
                            Zoom {Math.round(seg.zoom * 100)}%
                          </span>
                        )}
                        {seg.keyframes && seg.keyframes.length > 0 && (
                          <span className={`px-1 rounded font-mono font-semibold ${isSel ? "bg-[#0D7A5F] text-white" : "bg-[#0D7A5F]/15 text-[#0D7A5F]"}`}>
                            ◆ {seg.keyframes.length} KF
                          </span>
                        )}
                        {hasActiveColorEffect && (
                          <button
                            type="button"
                            onPointerDown={(e) => {
                              e.stopPropagation();
                              setCanvasSel({ kind: "color_effect" });
                              setInspectorTab("color");
                            }}
                            title="Efek warna aktif — klik lalu tekan Del/Backspace untuk menghapus efek"
                            className={`pointer-events-auto px-1 rounded font-mono font-semibold transition ${
                              canvasSel.kind === "color_effect"
                                ? "bg-amber-400 text-[#141413] ring-1 ring-white"
                                : isSel
                                  ? "bg-amber-400/25 text-amber-200 hover:bg-amber-400/40"
                                  : "bg-amber-500/15 text-amber-800 hover:bg-amber-500/25"
                            }`}
                          >
                            FX: {COLOR_PRESETS.find((p) => p.id === editor.color.preset)?.label || "Warna"}
                          </button>
                        )}
                        {isMuted && (
                          <span className="px-1 rounded bg-[#D94032]/20 text-[#D94032] font-semibold">Muted</span>
                        )}
                        {trackCtrl.videoHidden && (
                          <span className="px-1 rounded bg-white/15 text-white/80 font-medium">Hidden</span>
                        )}
                      </div>
                      <div
                        onPointerDown={(e) => startDragVideoTrim(e, seg, "right")}
                        className="absolute right-0 top-0 bottom-0 w-2.5 rounded-r-xl bg-[#0D7A5F]/55 hover:bg-[#0D7A5F] cursor-ew-resize z-10"
                        title="Tarik kiri/kanan untuk trim akhir segmen"
                      />

                      {/* CAPCUT-STYLE DRAGGABLE KEYFRAME DIAMOND MARKERS (z-20 above trim handles!) */}
                      {seg.keyframes && seg.keyframes.length > 0 && (
                        <div className="absolute left-0 right-0 -bottom-1.5 h-5 pointer-events-none z-20">
                          {seg.keyframes.map((kf) => {
                            const kfRatio = seg.tlDuration > 0 ? kf.time / seg.tlDuration : 0;
                            const usableW = Math.max(16, width - 22);
                            const kfLeft = 11 + Math.max(0, Math.min(1, kfRatio)) * usableW;
                            const isDraggingThis = draggingKfId === kf.id;
                            const isKfSelected =
                              canvasSel.kind === "keyframe" && canvasSel.kfId === kf.id;
                            const isKfActive =
                              isDraggingThis ||
                              isKfSelected ||
                              (isSel && Math.abs(playhead - (seg.tlStart + kf.time)) <= 0.16);
                            return (
                              <button
                                key={kf.id}
                                type="button"
                                onPointerDown={(e) => startDragKeyframeOnTimeline(e, seg, kf)}
                                onDoubleClick={(e) => {
                                  e.stopPropagation();
                                  handleDeleteKeyframeById(seg.id, kf.id);
                                }}
                                style={{ left: `${kfLeft}px` }}
                                title={`Geser kiri/kanan • Klik lalu tekan Del/Backspace (atau double-click) untuk hapus • ${formatTime(seg.tlStart + kf.time)}`}
                                className="pointer-events-auto absolute top-0 -translate-x-1/2 w-5 h-5 flex items-center justify-center cursor-ew-resize group"
                              >
                                <span
                                  className={`block w-3 h-3 rotate-45 border-2 transition-transform ${
                                    isKfSelected
                                      ? "bg-amber-400 border-white scale-125 shadow-[0_0_8px_rgba(251,191,36,0.95)]"
                                      : isKfActive
                                        ? "bg-emerald-400 border-white scale-125 shadow-[0_0_8px_rgba(16,185,129,0.95)]"
                                        : isSel
                                          ? "bg-white border-[#0D7A5F] group-hover:scale-125"
                                          : "bg-[#0D7A5F] border-white group-hover:scale-125"
                                  }`}
                                />
                                {isDraggingThis && (
                                  <span className="absolute -top-6 left-1/2 -translate-x-1/2 px-1.5 py-0.5 rounded bg-[#141413] text-white font-mono text-[9px] whitespace-nowrap shadow-lg border border-emerald-400/70">
                                    {formatTime(seg.tlStart + kf.time)}
                                  </span>
                                )}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}

                {/* CLICKABLE ⇄ TRANSITION JUNCTION PILLS BETWEEN ADJACENT V1 SEGMENTS */}
                {computedSegments.slice(1).map((seg, idx) => {
                  const hasTr = Boolean(seg.transition_in && seg.transition_in !== "none");
                  const isPickerOpen = transitionPickerSegId === seg.id;
                  const junctionX = (seg.tlStart + seg.trOverlap * 0.5) * pxPerSec;
                  const trShort =
                    TRANSITION_PRESETS.find((t) => t.id === (seg.transition_in || "none"))?.short ||
                    "Cut";
                  return (
                    <button
                      key={`tr-${seg.id}`}
                      type="button"
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedSegId(seg.id);
                        setCanvasSel({ kind: "video" });
                        setInspectorTab("clip");
                        setTransitionPickerSegId((cur) => (cur === seg.id ? null : seg.id));
                      }}
                      style={{ left: `${junctionX}px` }}
                      title={`Transisi antara Seg #${idx + 1} & Seg #${idx + 2} (${hasTr ? trShort : "Hard Cut — klik untuk pilih transisi"})`}
                      className={`absolute top-1/2 -translate-x-1/2 -translate-y-1/2 z-30 h-5 px-1.5 rounded-full border text-[9px] font-bold flex items-center gap-0.5 shadow-sm transition ${
                        isPickerOpen
                          ? "bg-[#141413] text-[#B8FF00] border-[#B8FF00] scale-110"
                          : hasTr
                            ? "bg-[#0D7A5F] text-white border-white hover:scale-105"
                            : "bg-white/95 text-[#5E5C56] border-[#B5B1A6] hover:border-[#0D7A5F] hover:text-[#0D7A5F] hover:scale-105"
                      }`}
                    >
                      <ArrowLeftRight className="w-2.5 h-2.5" />
                      {hasTr && <span>{trShort}</span>}
                    </button>
                  );
                })}
              </div>

              {/* TRACK SUB */}
              <div
                className={`h-9 border-b border-[#E6E4DD] relative bg-[#FAF9F6] flex items-center ${
                  trackCtrl.subLocked ? "bg-[#EFEDE7]/70" : ""
                }`}
              >
                {reframe.burn_subtitles ? (
                  <div
                    style={{ width: `${Math.max(40, totalDuration * pxPerSec)}px` }}
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={() => {
                      if (trackCtrl.subLocked) {
                        flashToast("Track Subtitle terkunci.");
                        return;
                      }
                      setCanvasSel({ kind: "subtitle" });
                      setInspectorTab("subtitle");
                    }}
                    title="Klik untuk pilih Subtitle (tekan Del / Backspace untuk menyembunyikan)"
                    className={`h-5 rounded-md border px-2 flex items-center text-[10px] font-medium transition ${
                      canvasSel.kind === "subtitle"
                        ? "bg-[#0D7A5F] border-[#0D7A5F] text-white shadow-sm"
                        : "bg-[#0D7A5F]/12 border-[#0D7A5F]/30 text-[#0D7A5F] hover:bg-[#0D7A5F]/20"
                    } ${trackCtrl.subLocked ? "cursor-not-allowed opacity-70" : "cursor-pointer"}`}
                  >
                    <Layers className="w-3 h-3 mr-1 shrink-0" />
                    Auto-Subtitle Tersinkronisasi ({reframe.subtitle_style})
                  </div>
                ) : (
                  <span className="text-[10px] text-[#8C8980] pl-3 pointer-events-none">Subtitle disembunyikan</span>
                )}
              </div>

              {/* TRACK AUDIO (External Audio / Voiceover + Backsound BGM) */}
              <div
                className={`${
                  clip.ext_audio_url && clip.bgm_url ? "h-16" : "h-11"
                } relative bg-emerald-50/25 flex items-center gap-1 transition ${
                  trackCtrl.audioMuted ? "opacity-45" : ""
                } ${trackCtrl.audioLocked ? "bg-[#EFEDE7]" : ""}`}
              >
                {clip.ext_audio_url && (
                  <div
                    onPointerDown={(e) => startDragAudioBar(e, "ext")}
                    style={{
                      left: `${(editor.audio.ext_start || 0) * pxPerSec}px`,
                      width: `${Math.max(110, (totalDuration - (editor.audio.ext_start || 0)) * pxPerSec)}px`,
                    }}
                    title="Geser kiri/kanan waktu mulai Audio Eksternal • Klik untuk edit di tab Audio • Tekan Del/Backspace untuk hapus"
                    className={`absolute ${
                      clip.bgm_url ? "top-1 h-6" : "top-1.5 bottom-1.5"
                    } rounded-lg border px-2.5 flex items-center gap-1.5 text-[10px] font-semibold truncate transition ${
                      canvasSel.kind === "audio_ext"
                        ? "bg-[#141413] border-[#141413] text-white z-10 shadow-sm"
                        : "bg-teal-600/90 border-teal-800 text-white hover:bg-teal-700 shadow-xs"
                    } ${trackCtrl.audioLocked ? "cursor-not-allowed" : "cursor-grab active:cursor-grabbing"}`}
                  >
                    <AudioLines className="w-3 h-3 shrink-0" />
                    <span className="truncate">
                      Audio Eksternal ({clip.ext_audio_source === "upload" ? "MP3/Upload" : clip.ext_audio_source}) • Mulai {formatTime(editor.audio.ext_start || 0)} • Vol {Math.round((editor.audio.ext_volume ?? 1) * 100)}%
                      {trackCtrl.audioMuted ? " • Muted" : ""}
                    </span>
                  </div>
                )}
                {clip.bgm_url && (
                  <div
                    onPointerDown={(e) => startDragAudioBar(e, "bgm")}
                    style={{
                      left: `${(editor.audio.bgm_start || 0) * pxPerSec}px`,
                      width: `${Math.max(110, (totalDuration - (editor.audio.bgm_start || 0)) * pxPerSec)}px`,
                    }}
                    title="Geser kiri/kanan waktu mulai Backsound BGM • Klik untuk edit di tab Audio • Tekan Del/Backspace untuk hapus"
                    className={`absolute ${
                      clip.ext_audio_url ? "bottom-1 h-6" : "top-1.5 bottom-1.5"
                    } rounded-lg border px-2.5 flex items-center gap-1.5 text-[10px] font-semibold truncate transition ${
                      canvasSel.kind === "audio_bgm"
                        ? "bg-[#0D7A5F] border-[#0A5A46] text-white z-10 shadow-sm"
                        : "bg-emerald-600/90 border-emerald-800 text-white hover:bg-emerald-700 shadow-xs"
                    } ${trackCtrl.audioLocked ? "cursor-not-allowed" : "cursor-grab active:cursor-grabbing"}`}
                  >
                    <AudioLines className="w-3 h-3 shrink-0" />
                    <span className="truncate">
                      Backsound BGM • Mulai {formatTime(editor.audio.bgm_start || 0)} • Vol {Math.round((editor.audio.bgm_volume ?? 0.18) * 100)}%
                      {trackCtrl.audioMuted ? " • Muted" : ""}
                    </span>
                  </div>
                )}
                {!clip.ext_audio_url && !clip.bgm_url && (
                  <button
                    type="button"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={() => setInspectorTab("audio")}
                    className="text-[10px] text-[#8C8980] hover:text-[#141413] pl-3 text-left transition"
                  >
                    {trackCtrl.audioMuted
                      ? "Track Audio di-mute"
                      : "Audio utama mengikuti V1 — klik tab Audio di kanan untuk Upload MP3, AI Voice, Auto-Ducking & BGM"}
                  </button>
                )}
              </div>

              {/* DRAGGABLE VERTICAL PLAYHEAD LINE */}
              <div
                style={{ left: `${playhead * pxPerSec}px` }}
                className="absolute top-0 bottom-0 w-0.5 bg-[#D94032] z-30 pointer-events-none"
              >
                <div
                  onPointerDown={startDragPlayhead}
                  className="pointer-events-auto absolute -top-0.5 -left-2 w-4 h-6 flex items-start justify-center cursor-ew-resize"
                  title="Tarik playhead untuk scrub video"
                >
                  <div className="w-3 h-3 bg-[#D94032] rotate-45 rounded-[2px] shadow" />
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
