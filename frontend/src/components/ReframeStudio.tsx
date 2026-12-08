"use client";

import { useEffect, useRef, useState } from "react";
import {
  BookmarkPlus,
  Check,
  ChevronDown,
  ChevronUp,
  Columns2,
  Frame,
  Image as ImageIcon,
  Layers,
  LayoutGrid,
  Loader2,
  Maximize2,
  Megaphone,
  Mic2,
  RotateCcw,
  Shield,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Subtitles,
  Type,
  Users,
  Wand2,
} from "lucide-react";
import { api, mediaUrl } from "@/lib/api";
import {
  ENHANCE_PRESETS,
  FRAME_BORDERS,
  HOOK_STYLES,
  MARQUEE_STYLES,
  STYLE_PACKS,
  SUBTITLE_STYLES,
  TEXT_WM_MODES,
  getEnhanceCssFilter,
  getHookStyleMeta,
  getSubtitleStyleMeta,
  type StylePackPreset,
} from "@/lib/styleCatalog";
import type {
  AspectRatio,
  ClipItem,
  CropBox,
  EnhancePreset,
  FrameBorder,
  HookStyle,
  LayoutMode,
  MarqueeStyle,
  ReframeConfig,
  ReframePreset,
  SubtitleStyle,
  TextWatermarkMode,
  WatermarkConfig,
} from "@/lib/types";

interface Props {
  projectId: string;
  thumbnailUrl: string | null;
  watermarkUrl?: string | null;
  watermarkConfig?: WatermarkConfig;
  clip: ClipItem;
  cfg: ReframeConfig;
  saveState: "saved" | "saving" | "dirty";
  totalClipsCount?: number;
  diffLayoutCount?: number;
  applyScope?: "all" | "single";
  onApplyScopeChange?: (scope: "all" | "single") => void;
  onChange: (nextCfg: ReframeConfig) => void;
  onSaveNow: (nextCfg?: ReframeConfig) => Promise<void>;
  onAppliedAll: (appliedCfg: ReframeConfig) => Promise<void>;
  onOpenCampaignTab?: () => void;
}

type DragTarget = "facecam" | "gameplay" | null;
type DragKind = "move" | "resize";

const DEFAULT_FACECAM: CropBox = { x: 0.72, y: 0.65, w: 0.26, h: 0.32 };
const DEFAULT_GAMEPLAY: CropBox = { x: 0.15, y: 0.05, w: 0.7, h: 0.9 };
const DEFAULT_PODCAST_TOP: CropBox = { x: 0.02, y: 0.06, w: 0.46, h: 0.88 };
const DEFAULT_PODCAST_BOT: CropBox = { x: 0.52, y: 0.06, w: 0.46, h: 0.88 };

export function ReframeStudio({
  projectId,
  thumbnailUrl,
  watermarkUrl,
  watermarkConfig,
  clip,
  cfg,
  saveState,
  totalClipsCount = 1,
  diffLayoutCount = 0,
  applyScope = "all",
  onApplyScopeChange,
  onChange,
  onSaveNow,
  onAppliedAll,
  onOpenCampaignTab,
}: Props) {
  const [showSafeZone, setShowSafeZone] = useState(true);
  const [showAllSubStyles, setShowAllSubStyles] = useState(false);
  const [presets, setPresets] = useState<ReframePreset[]>([]);
  const [selectedPresetId, setSelectedPresetId] = useState("");
  const [presetName, setPresetName] = useState("");
  const [showSavePreset, setShowSavePreset] = useState(false);
  const [applyingAll, setApplyingAll] = useState(false);
  const [status, setStatus] = useState("");
  const canvasRef = useRef<HTMLDivElement>(null);

  const dragRef = useRef<{
    target: DragTarget;
    kind: DragKind;
    startX: number;
    startY: number;
    initBox: CropBox;
  } | null>(null);

  useEffect(() => {
    api.listPresets().then(setPresets).catch(() => {});
  }, []);

  const updateCfg = (updater: (prev: ReframeConfig) => ReframeConfig) => {
    onChange(updater(cfg));
  };

  const isDualCropMode = cfg.mode === "split_screen" || cfg.mode === "podcast_split";
  const isPodcastMode = cfg.mode === "podcast_split";

  const handleSelectMode = (mode: LayoutMode) => {
    if (mode === "podcast_split" && cfg.mode !== "podcast_split") {
      onChange({
        ...cfg,
        mode,
        facecam_box: { ...DEFAULT_PODCAST_TOP },
        gameplay_box: { ...DEFAULT_PODCAST_BOT },
        split_ratio: 0.5,
      });
      return;
    }
    if (mode === "split_screen" && cfg.mode === "podcast_split") {
      onChange({
        ...cfg,
        mode,
        facecam_box: { ...DEFAULT_FACECAM },
        gameplay_box: { ...DEFAULT_GAMEPLAY },
        split_ratio: 0.36,
      });
      return;
    }
    onChange({ ...cfg, mode });
  };

  const handleApplyStylePack = (pack: StylePackPreset) => {
    const next: ReframeConfig = {
      ...cfg,
      ...pack.patch,
      facecam_box: pack.preserveCropBoxes
        ? cfg.facecam_box
        : (pack.patch.facecam_box || cfg.facecam_box),
      gameplay_box: pack.preserveCropBoxes
        ? cfg.gameplay_box
        : (pack.patch.gameplay_box || cfg.gameplay_box),
      split_ratio: pack.preserveCropBoxes
        ? cfg.mode === "podcast_split"
          ? 0.36
          : cfg.split_ratio
        : (pack.patch.split_ratio ?? cfg.split_ratio),
    };
    onChange(next);
    setStatus(`Style Pack "${pack.name}" diterapkan!`);
    setTimeout(() => setStatus(""), 2400);
  };

  const startDrag = (e: React.PointerEvent, target: "facecam" | "gameplay", kind: DragKind) => {
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      target,
      kind,
      startX: e.clientX,
      startY: e.clientY,
      initBox: target === "facecam" ? { ...cfg.facecam_box } : { ...cfg.gameplay_box },
    };
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const d = dragRef.current;
    const el = canvasRef.current;
    if (!d || !d.target || !el) return;
    const rect = el.getBoundingClientRect();
    const dx = (e.clientX - d.startX) / rect.width;
    const dy = (e.clientY - d.startY) / rect.height;

    const nextBox = { ...d.initBox };
    if (d.kind === "move") {
      nextBox.x = Math.max(0, Math.min(1 - nextBox.w, d.initBox.x + dx));
      nextBox.y = Math.max(0, Math.min(1 - nextBox.h, d.initBox.y + dy));
    } else {
      nextBox.w = Math.max(0.1, Math.min(1 - nextBox.x, d.initBox.w + dx));
      nextBox.h = Math.max(0.1, Math.min(1 - nextBox.y, d.initBox.h + dy));
    }

    onChange({
      ...cfg,
      [d.target === "facecam" ? "facecam_box" : "gameplay_box"]: {
        x: Number(nextBox.x.toFixed(3)),
        y: Number(nextBox.y.toFixed(3)),
        w: Number(nextBox.w.toFixed(3)),
        h: Number(nextBox.h.toFixed(3)),
      },
    });
  };

  const onPointerUp = () => {
    dragRef.current = null;
  };

  const handleApplyAll = async () => {
    setApplyingAll(true);
    try {
      await api.applyReframeAll(projectId, cfg, clip.id);
      await onAppliedAll(cfg);
      setStatus("Style Pack & Layout diterapkan ke semua klip!");
      setTimeout(() => setStatus(""), 2600);
    } finally {
      setApplyingAll(false);
    }
  };

  const handleCreatePreset = async () => {
    if (!presetName.trim()) return;
    const created = await api.createPreset(presetName.trim(), cfg);
    setPresets((p) => [...p, created]);
    setPresetName("");
    setShowSavePreset(false);
    setStatus(`Preset "${created.name}" tersimpan!`);
    setTimeout(() => setStatus(""), 2200);
  };

  const handleResetCrop = () => {
    if (isPodcastMode) {
      onChange({
        ...cfg,
        facecam_box: { ...DEFAULT_PODCAST_TOP },
        gameplay_box: { ...DEFAULT_PODCAST_BOT },
        split_ratio: 0.5,
      });
    } else {
      onChange({
        ...cfg,
        facecam_box: { ...DEFAULT_FACECAM },
        gameplay_box: { ...DEFAULT_GAMEPLAY },
        split_ratio: 0.36,
      });
    }
  };

  const modeCards: {
    id: LayoutMode;
    title: string;
    desc: string;
    icon: typeof Columns2;
  }[] = [
    { id: "split_screen", title: "Gaming Split", desc: "Facecam + Game", icon: Columns2 },
    { id: "podcast_split", title: "Podcast 2-Cam", desc: "2 Speaker 50/50", icon: Users },
    { id: "talking_head", title: "Talking Head", desc: "Kartu + Blur", icon: Mic2 },
    { id: "center", title: "Full 9:16", desc: "Crop Tengah", icon: Smartphone },
    { id: "blur_fit", title: "16:9 + Blur", desc: "Utuh + Blur", icon: Maximize2 },
  ];

  const activeSubMeta = getSubtitleStyleMeta(cfg.subtitle_style);
  const activeHookMeta = getHookStyleMeta(cfg.hook_style);
  const activeBorderMeta = FRAME_BORDERS.find((b) => b.id === (cfg.frame_border || "none")) || FRAME_BORDERS[0];
  const visibleSubStyles = showAllSubStyles ? SUBTITLE_STYLES : SUBTITLE_STYLES.slice(0, 8);

  return (
    <div className="space-y-4">
      {/* Live Auto-Save & Scope Switcher */}
      <div className="rounded-xl border border-[#E6E4DD] bg-[#FAF9F6] p-2.5 space-y-2">
        <div className="flex items-center justify-between gap-2">
          {totalClipsCount > 1 && onApplyScopeChange ? (
            <div className="inline-flex items-center rounded-lg bg-[#EFEDE7] border border-[#E6E4DD] p-0.5 text-[11px]">
              <button
                type="button"
                onClick={() => onApplyScopeChange("all")}
                className={`px-2 py-1 rounded-md font-semibold transition flex items-center gap-1 ${
                  applyScope === "all"
                    ? "bg-[#141413] text-white shadow-sm"
                    : "text-[#5E5C56] hover:text-[#141413]"
                }`}
                title="Setiap perubahan otomatis diterapkan ke semua klip di project ini"
              >
                <Layers className="w-3 h-3" />
                Semua Klip ({totalClipsCount})
              </button>
              <button
                type="button"
                onClick={() => onApplyScopeChange("single")}
                className={`px-2 py-1 rounded-md font-semibold transition ${
                  applyScope === "single"
                    ? "bg-[#141413] text-white shadow-sm"
                    : "text-[#5E5C56] hover:text-[#141413]"
                }`}
                title="Perubahan hanya disimpan ke klip yang sedang dipilih"
              >
                Klip Ini Saja
              </button>
            </div>
          ) : (
            <span className="text-[11px] text-[#5E5C56]">
              Otomatis tersimpan ke <strong className="text-[#141413]">klip ini</strong>.
            </span>
          )}
          <span
            className={`inline-flex items-center gap-1 text-[11px] font-medium shrink-0 ${
              saveState === "saving"
                ? "text-[#141413]"
                : saveState === "dirty"
                  ? "text-[#8C8980]"
                  : "text-[#0D7A5F]"
            }`}
          >
            {saveState === "saving" ? (
              <>
                <Loader2 className="w-3 h-3 animate-spin" /> Menyimpan...
              </>
            ) : saveState === "dirty" ? (
              <>Menunggu simpan...</>
            ) : (
              <>
                <Check className="w-3 h-3" /> Tersimpan
              </>
            )}
          </span>
        </div>

        <p className="text-[10px] text-[#5E5C56] leading-snug">
          {applyScope === "all" && totalClipsCount > 1 ? (
            <>
              Mode <strong className="text-[#0D7A5F]">Auto-Sync Semua Klip</strong> aktif: setiap
              perubahan layout &amp; style otomatis ikut diterapkan ke seluruh klip (judul hook tetap
              unik tiap klip).
            </>
          ) : (
            <>
              Perubahan <strong className="text-[#141413]">hanya tersimpan ke klip ini</strong>.
              Klip lain tidak berubah kecuali disamakan.
            </>
          )}
        </p>

        {diffLayoutCount > 0 && (
          <div className="rounded-lg bg-amber-50 border border-amber-200 px-2.5 py-2 flex items-center justify-between gap-2 text-[11px]">
            <span className="text-amber-900 leading-snug">
              <strong>{diffLayoutCount} klip lain</strong> masih memakai layout berbeda (mis. Gaming
              Split default).
            </span>
            <button
              type="button"
              disabled={applyingAll}
              onClick={handleApplyAll}
              className="px-2.5 py-1 rounded-lg bg-[#0D7A5F] hover:bg-[#0A624C] text-white text-[10px] font-semibold shrink-0 flex items-center gap-1 disabled:opacity-50 transition"
            >
              {applyingAll ? <Loader2 className="w-3 h-3 animate-spin" /> : <Layers className="w-3 h-3" />}
              Samakan Semua
            </button>
          </div>
        )}
      </div>

      {/* SECTION 0: 1-KLIK RAW-TO-EDITED STYLE PACKS */}
      <div className="rounded-xl border border-[#0D7A5F]/25 bg-gradient-to-b from-[#0D7A5F]/6 to-[#FAF9F6] p-3.5 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="font-display text-xs font-bold text-[#141413] flex items-center gap-1.5">
            <Wand2 className="w-3.5 h-3.5 text-[#0D7A5F]" />
            1-Klik Style Pack (Raw → Siap Upload)
          </div>
          <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-[#141413] text-[#B8FF00]">
            3-in-1
          </span>
        </div>

        <div className="grid grid-cols-2 gap-2">
          {STYLE_PACKS.map((pack) => {
            const isMatched =
              cfg.mode === pack.patch.mode &&
              cfg.subtitle_style === pack.patch.subtitle_style &&
              (cfg.hook_style || "classic_dark") === (pack.patch.hook_style || "classic_dark");
            return (
              <button
                key={pack.id}
                type="button"
                onClick={() => handleApplyStylePack(pack)}
                className={`rounded-xl border p-2.5 text-left transition relative overflow-hidden ${
                  isMatched
                    ? "bg-[#141413] border-[#141413] text-white shadow-sm"
                    : "bg-white border-[#E6E4DD] text-[#141413] hover:border-[#141413]/45"
                }`}
              >
                <div className="flex items-center justify-between gap-1 mb-1">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-bold leading-tight truncate">
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0 border border-black/20"
                      style={{ backgroundColor: pack.accent }}
                    />
                    {pack.name}
                  </span>
                </div>
                <div
                  className={`text-[10px] leading-snug line-clamp-2 ${
                    isMatched ? "text-white/75" : "text-[#5E5C56]"
                  }`}
                >
                  {pack.desc}
                </div>
                <div className="mt-1.5 flex items-center gap-1">
                  <span
                    className={`text-[9px] font-semibold px-1.5 py-0.5 rounded ${
                      isMatched ? "bg-white/15 text-[#B8FF00]" : "bg-[#F5F4F0] text-[#5E5C56]"
                    }`}
                  >
                    {pack.category}
                  </span>
                  <span
                    className={`text-[9px] px-1.5 py-0.5 rounded ${
                      isMatched ? "bg-white/10 text-white/80" : "bg-[#0D7A5F]/10 text-[#0D7A5F]"
                    }`}
                  >
                    {pack.badge}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* SECTION 1: Aspect Ratio, Mode 3-in-1 & Preset */}
      <div className="rounded-xl border border-[#E6E4DD] bg-[#FAF9F6] p-3.5 space-y-3">
        <div className="font-display text-xs font-bold text-[#141413] flex items-center gap-2">
          <span className="w-5 h-5 rounded-md bg-[#141413] text-white text-[10px] font-mono font-semibold flex items-center justify-center">
            1
          </span>
          Rasio & Layout 3-in-1 (Gaming / Podcast / Talking Head)
        </div>

        <div className="grid grid-cols-4 gap-1.5">
          {(
            [
              { id: "9:16", label: "9:16", sub: "Shorts/Reels" },
              { id: "16:9", label: "16:9", sub: "Long-Form" },
              { id: "1:1", label: "1:1", sub: "Square" },
              { id: "4:5", label: "4:5", sub: "IG Feed" },
            ] as { id: AspectRatio; label: string; sub: string }[]
          ).map((ar) => {
            const active = (cfg.aspect_ratio || "9:16") === ar.id;
            return (
              <button
                key={ar.id}
                type="button"
                onClick={() =>
                  updateCfg((prev) => ({
                    ...prev,
                    aspect_ratio: ar.id,
                    mode:
                      ar.id === "16:9" && (prev.mode === "split_screen" || prev.mode === "podcast_split")
                        ? "center"
                        : prev.mode,
                  }))
                }
                className={`rounded-lg border py-1.5 px-1 text-center transition ${
                  active
                    ? "bg-[#141413] border-[#141413] text-white"
                    : "bg-white border-[#E6E4DD] text-[#5E5C56] hover:border-[#141413]/40 hover:text-[#141413]"
                }`}
              >
                <div className="text-[11px] font-mono font-bold leading-tight">{ar.label}</div>
                <div className={`text-[9px] leading-tight mt-0.5 ${active ? "text-white/70" : "text-[#8C8980]"}`}>
                  {ar.sub}
                </div>
              </button>
            );
          })}
        </div>

        <div className="grid grid-cols-3 gap-1.5">
          {modeCards.map((m) => {
            const Icon = m.icon;
            const active = cfg.mode === m.id;
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => handleSelectMode(m.id)}
                className={`rounded-xl border p-2 text-left transition flex flex-col gap-0.5 ${
                  active
                    ? "bg-[#141413] border-[#141413] text-white shadow-sm"
                    : "bg-white border-[#E6E4DD] text-[#5E5C56] hover:border-[#141413]/40 hover:text-[#141413]"
                }`}
              >
                <Icon className={`w-3.5 h-3.5 ${active ? "text-[#B8FF00]" : "text-[#8C8980]"}`} />
                <div className="text-[11px] font-semibold leading-tight mt-0.5">{m.title}</div>
                <div className={`text-[9px] leading-tight ${active ? "text-white/70" : "text-[#8C8980]"}`}>
                  {m.desc}
                </div>
              </button>
            );
          })}
        </div>

        {/* Preset Picker */}
        <div className="flex items-center gap-2 pt-0.5">
          <LayoutGrid className="w-3.5 h-3.5 text-[#8C8980] shrink-0" />
          <select
            value={selectedPresetId}
            onChange={(e) => {
              const id = e.target.value;
              const p = presets.find((x) => x.id === id);
              if (p) {
                onChange({ ...cfg, ...p.config });
                setSelectedPresetId("");
                setStatus(`Preset "${p.name}" diterapkan`);
                setTimeout(() => setStatus(""), 2000);
              }
            }}
            className="flex-1 min-w-0 rounded-lg bg-white border border-[#E6E4DD] px-2.5 py-1.5 text-xs text-[#141413] focus:outline-none focus:border-[#141413]"
          >
            <option value="">Terapkan Preset Streamer Tersimpan...</option>
            {presets.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => setShowSavePreset((v) => !v)}
            className="px-2.5 py-1.5 rounded-lg bg-white hover:bg-[#EFEDE7] border border-[#E6E4DD] text-xs font-medium text-[#141413] flex items-center gap-1 shrink-0 transition"
            title="Simpan layout ini sebagai preset baru"
          >
            <BookmarkPlus className="w-3.5 h-3.5" /> Preset
          </button>
        </div>

        {showSavePreset && (
          <div className="flex items-center gap-2">
            <input
              type="text"
              placeholder="Nama preset (mis: Facecam Kanan Bawah)"
              value={presetName}
              onChange={(e) => setPresetName(e.target.value)}
              className="flex-1 rounded-lg bg-white border border-[#D4D1C7] px-2.5 py-1.5 text-xs text-[#141413] focus:outline-none focus:border-[#141413]"
            />
            <button
              type="button"
              onClick={handleCreatePreset}
              className="px-3 py-1.5 rounded-lg bg-[#141413] hover:bg-[#2A2A27] text-white text-xs font-semibold transition"
            >
              Simpan
            </button>
          </div>
        )}
      </div>

      {/* SECTION 2: Interactive Crop Canvas (Gaming Split & Podcast Dual-Speaker) */}
      {isDualCropMode && (
        <div className="rounded-xl border border-[#E6E4DD] bg-[#FAF9F6] p-3.5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="font-display text-xs font-bold text-[#141413] flex items-center gap-2">
              <span className="w-5 h-5 rounded-md bg-[#141413] text-white text-[10px] font-mono font-semibold flex items-center justify-center">
                2
              </span>
              {isPodcastMode ? "Atur Area Speaker 1 & Speaker 2" : "Atur Area Facecam & Gameplay"}
            </div>
            <button
              type="button"
              onClick={handleResetCrop}
              className="text-[11px] text-[#5E5C56] hover:text-[#141413] flex items-center gap-1 transition"
              title="Reset kotak ke posisi default"
            >
              <RotateCcw className="w-3 h-3" /> Reset
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#5E5C56]">
            <div className="flex items-center gap-3">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-[#D94032]" />
                <strong className="text-[#141413]">Merah</strong> = {isPodcastMode ? "Speaker 1 (Atas)" : "Facecam (Atas)"}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-[#0D7A5F]" />
                <strong className="text-[#141413]">Hijau</strong> = {isPodcastMode ? "Speaker 2 (Bawah)" : "Gameplay (Bawah)"}
              </span>
            </div>
            <label className="inline-flex items-center gap-1.5 cursor-pointer text-[11px] text-[#141413]">
              <input
                type="checkbox"
                checked={cfg.split_divider ?? true}
                onChange={(e) => updateCfg((prev) => ({ ...prev, split_divider: e.target.checked }))}
                className="w-3.5 h-3.5"
              />
              Garis Pembatas
            </label>
          </div>

          <div
            ref={canvasRef}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            className="relative w-full aspect-video rounded-xl overflow-hidden border border-[#D4D1C7] bg-[#141413] select-none touch-none"
          >
            {thumbnailUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={mediaUrl(thumbnailUrl)}
                alt="Frame preview"
                draggable={false}
                className="w-full h-full object-cover opacity-85"
              />
            ) : (
              <div className="w-full h-full flex items-center justify-center text-xs text-[#8C8980]">
                Preview Frame 16:9
              </div>
            )}

            {/* Bottom / Gameplay / Speaker 2 box */}
            <div
              onPointerDown={(e) => startDrag(e, "gameplay", "move")}
              style={{
                left: `${cfg.gameplay_box.x * 100}%`,
                top: `${cfg.gameplay_box.y * 100}%`,
                width: `${cfg.gameplay_box.w * 100}%`,
                height: `${cfg.gameplay_box.h * 100}%`,
              }}
              className="absolute border-2 border-[#10B981] bg-[#10B981]/15 cursor-move"
            >
              <span className="absolute top-1 left-1 px-1.5 py-0.5 rounded bg-[#0D7A5F] text-[9px] font-bold text-white">
                {isPodcastMode ? "SPEAKER 2 (Bawah)" : "GAMEPLAY (Bawah)"}
              </span>
              <div
                onPointerDown={(e) => startDrag(e, "gameplay", "resize")}
                className="absolute right-0 bottom-0 w-4 h-4 bg-[#10B981] cursor-nwse-resize rounded-tl"
                title="Tarik untuk ubah ukuran"
              />
            </div>

            {/* Top / Facecam / Speaker 1 box */}
            <div
              onPointerDown={(e) => startDrag(e, "facecam", "move")}
              style={{
                left: `${cfg.facecam_box.x * 100}%`,
                top: `${cfg.facecam_box.y * 100}%`,
                width: `${cfg.facecam_box.w * 100}%`,
                height: `${cfg.facecam_box.h * 100}%`,
              }}
              className="absolute border-2 border-[#D94032] bg-[#D94032]/20 cursor-move"
            >
              <span className="absolute top-1 left-1 px-1.5 py-0.5 rounded bg-[#D94032] text-[9px] font-bold text-white">
                {isPodcastMode ? "SPEAKER 1 (Atas)" : "FACECAM (Atas)"}
              </span>
              <div
                onPointerDown={(e) => startDrag(e, "facecam", "resize")}
                className="absolute right-0 bottom-0 w-4 h-4 bg-[#D94032] cursor-nwse-resize rounded-tl"
                title="Tarik untuk ubah ukuran"
              />
            </div>
          </div>

          <div>
            <div className="flex justify-between text-[11px] text-[#5E5C56] mb-1">
              <span>Proporsi Tinggi Atas / Bawah</span>
              <span className="font-mono text-[#141413] font-medium">
                {Math.round(cfg.split_ratio * 100)}% Atas / {Math.round((1 - cfg.split_ratio) * 100)}% Bawah
              </span>
            </div>
            <input
              type="range"
              min={0.25}
              max={0.58}
              step={0.02}
              value={cfg.split_ratio}
              onChange={(e) =>
                updateCfg((prev) => ({ ...prev, split_ratio: Number(e.target.value) }))
              }
              className="w-full"
            />
          </div>
        </div>
      )}

      {/* SECTION 3: 16 Gaya Caption, 8 Gaya Hook & Marquee Ticker */}
      <div className="rounded-xl border border-[#E6E4DD] bg-[#FAF9F6] p-3.5 space-y-3">
        <div className="font-display text-xs font-bold text-[#141413] flex items-center gap-2">
          <span className="w-5 h-5 rounded-md bg-[#141413] text-white text-[10px] font-mono font-semibold flex items-center justify-center">
            {isDualCropMode ? "3" : "2"}
          </span>
          16 Gaya Caption, Hook Header & Ticker
        </div>

        {/* 16 Subtitle Styles Visual Picker */}
        <div className="rounded-xl bg-white border border-[#E6E4DD] p-2.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <label className="flex items-center gap-2 text-xs text-[#141413] cursor-pointer font-semibold">
              <input
                type="checkbox"
                checked={cfg.burn_subtitles}
                onChange={(e) =>
                  updateCfg((prev) => ({ ...prev, burn_subtitles: e.target.checked }))
                }
                className="w-4 h-4"
              />
              <Subtitles className="w-3.5 h-3.5 text-[#0D7A5F]" /> Auto Subtitle ({SUBTITLE_STYLES.length} Gaya)
            </label>
            {cfg.burn_subtitles && (
              <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-[#F5F4F0] text-[#141413]">
                {activeSubMeta.label}
              </span>
            )}
          </div>

          {cfg.burn_subtitles && (
            <>
              <div className="grid grid-cols-2 gap-1.5">
                {visibleSubStyles.map((st) => {
                  const active = cfg.subtitle_style === st.id;
                  return (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() =>
                        updateCfg((prev) => ({ ...prev, subtitle_style: st.id as SubtitleStyle }))
                      }
                      className={`rounded-lg border p-1.5 text-left transition ${
                        active
                          ? "border-[#141413] ring-2 ring-[#141413]/20 bg-[#FAF9F6]"
                          : "border-[#E6E4DD] bg-white hover:border-[#141413]/40"
                      }`}
                    >
                      <div
                        className="h-8 rounded-md flex items-center justify-center gap-1 px-1.5 text-[10px] font-black tracking-tight overflow-hidden relative"
                        style={{
                          backgroundColor: st.bg,
                          fontStyle: st.italic ? "italic" : "normal",
                          fontFamily: st.serif ? "Georgia, serif" : "inherit",
                          borderBottom: st.isPolaroid ? "4px solid #E5E7EB" : undefined,
                          borderTop: st.isTorn ? "2px dashed #D6CFC0" : undefined,
                        }}
                      >
                        <span
                          style={{
                            color: st.textColor,
                            textShadow: st.isGlitch
                              ? "-1.5px 0 #FF2A3C, 1.5px 0 #00E5FF"
                              : "none",
                          }}
                        >
                          {st.sampleBase}
                        </span>
                        <span
                          style={{
                            color: st.highlightColor,
                            textShadow: st.isGlitch
                              ? "-1.5px 0 #FF2A3C, 1.5px 0 #00E5FF"
                              : "none",
                          }}
                        >
                          {st.sampleHot}
                        </span>
                      </div>
                      <div className="mt-1 flex items-center justify-between gap-1 px-0.5">
                        <span className="text-[10px] font-semibold text-[#141413] truncate">
                          {st.label}
                        </span>
                        {st.tag && (
                          <span className="text-[8px] font-bold px-1 py-0.2 rounded bg-[#0D7A5F]/12 text-[#0D7A5F]">
                            {st.tag}
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={() => setShowAllSubStyles((v) => !v)}
                className="w-full py-1.5 rounded-lg bg-[#F5F4F0] hover:bg-[#EFEDE7] text-[11px] font-medium text-[#141413] flex items-center justify-center gap-1 transition"
              >
                {showAllSubStyles ? (
                  <>
                    <ChevronUp className="w-3.5 h-3.5" /> Sembunyikan Sebagian
                  </>
                ) : (
                  <>
                    <ChevronDown className="w-3.5 h-3.5" /> Lihat Semua {SUBTITLE_STYLES.length} Gaya Caption (+{SUBTITLE_STYLES.length - 8} lagi)
                  </>
                )}
              </button>
            </>
          )}
        </div>

        {/* 8 Hook Banner Styles */}
        <div className="rounded-xl bg-white border border-[#E6E4DD] p-2.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <label className="flex items-center gap-2 text-xs text-[#141413] cursor-pointer font-semibold">
              <input
                type="checkbox"
                checked={cfg.show_hook_banner ?? true}
                onChange={(e) =>
                  updateCfg((prev) => ({ ...prev, show_hook_banner: e.target.checked }))
                }
                className="w-4 h-4"
              />
              <Type className="w-3.5 h-3.5 text-[#5E5C56]" /> Hook Header (8 Gaya)
            </label>
            {(cfg.show_hook_banner ?? true) && (
              <div className="flex items-center gap-1 text-[11px] text-[#5E5C56]">
                <input
                  type="number"
                  min={1}
                  max={12}
                  step={0.5}
                  value={cfg.hook_banner_duration ?? 4}
                  onChange={(e) =>
                    updateCfg((prev) => ({
                      ...prev,
                      hook_banner_duration: Number(e.target.value),
                    }))
                  }
                  className="w-11 rounded-md bg-[#F5F4F0] border border-[#E6E4DD] px-1 py-0.5 text-center text-[#141413] font-mono"
                />
                <span>dtk</span>
              </div>
            )}
          </div>

          {(cfg.show_hook_banner ?? true) && (
            <>
              <div className="grid grid-cols-4 gap-1.5">
                {HOOK_STYLES.map((hs) => {
                  const active = (cfg.hook_style || "classic_dark") === hs.id;
                  return (
                    <button
                      key={hs.id}
                      type="button"
                      title={hs.desc}
                      onClick={() =>
                        updateCfg((prev) => ({ ...prev, hook_style: hs.id as HookStyle }))
                      }
                      className={`rounded-lg border p-1 text-center transition ${
                        active
                          ? "border-[#141413] ring-2 ring-[#141413]/20"
                          : "border-[#E6E4DD] hover:border-[#141413]/40"
                      }`}
                    >
                      <div
                        className="h-5 rounded flex items-center justify-center text-[8px] font-black uppercase truncate px-1"
                        style={{
                          backgroundColor: hs.bg,
                          color: hs.fg,
                          borderTop: hs.accent ? `2px solid ${hs.accent}` : undefined,
                        }}
                      >
                        HOOK
                      </div>
                      <div className="text-[9px] font-medium text-[#141413] truncate mt-0.5">
                        {hs.label}
                      </div>
                    </button>
                  );
                })}
              </div>

              <input
                type="text"
                placeholder={`Auto dari judul klip: "${clip.title.slice(0, 40)}"`}
                value={cfg.hook_banner_text || ""}
                onChange={(e) =>
                  updateCfg((prev) => ({ ...prev, hook_banner_text: e.target.value }))
                }
                className="w-full rounded-lg bg-[#F5F4F0] border border-[#E6E4DD] focus:bg-white focus:border-[#141413] px-2.5 py-1.5 text-xs text-[#141413] placeholder:text-[#8C8980] focus:outline-none"
              />
            </>
          )}
        </div>

        {/* Marquee Running Text Ticker */}
        <div className="rounded-xl bg-white border border-[#E6E4DD] p-2.5 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <label className="flex items-center gap-2 text-xs text-[#141413] cursor-pointer font-semibold">
              <input
                type="checkbox"
                checked={cfg.marquee_enabled ?? false}
                onChange={(e) =>
                  updateCfg((prev) => ({ ...prev, marquee_enabled: e.target.checked }))
                }
                className="w-4 h-4"
              />
              <Megaphone className="w-3.5 h-3.5 text-[#5E5C56]" /> Running Text (Marquee Ticker)
            </label>
            {(cfg.marquee_enabled ?? false) && (
              <div className="flex items-center gap-1">
                {(["top", "bottom"] as const).map((pos) => (
                  <button
                    key={pos}
                    type="button"
                    onClick={() => updateCfg((prev) => ({ ...prev, marquee_position: pos }))}
                    className={`px-2 py-0.5 rounded text-[10px] font-semibold border ${
                      (cfg.marquee_position || "top") === pos
                        ? "bg-[#141413] text-white border-[#141413]"
                        : "bg-[#F5F4F0] text-[#5E5C56] border-[#E6E4DD]"
                    }`}
                  >
                    {pos === "top" ? "Atas" : "Bawah"}
                  </button>
                ))}
              </div>
            )}
          </div>

          {(cfg.marquee_enabled ?? false) && (
            <div className="space-y-2">
              <input
                type="text"
                placeholder={`Teks berjalan (default: "${clip.title.slice(0, 34)}")`}
                value={cfg.marquee_text || ""}
                onChange={(e) =>
                  updateCfg((prev) => ({ ...prev, marquee_text: e.target.value }))
                }
                className="w-full rounded-lg bg-[#F5F4F0] border border-[#E6E4DD] focus:bg-white focus:border-[#141413] px-2.5 py-1.5 text-xs text-[#141413] placeholder:text-[#8C8980] focus:outline-none"
              />
              <div className="grid grid-cols-4 gap-1.5">
                {MARQUEE_STYLES.map((ms) => {
                  const active = (cfg.marquee_style || "lime_dark") === ms.id;
                  return (
                    <button
                      key={ms.id}
                      type="button"
                      onClick={() =>
                        updateCfg((prev) => ({ ...prev, marquee_style: ms.id as MarqueeStyle }))
                      }
                      className={`rounded-md py-1 px-1 text-[9px] font-bold border transition ${
                        active ? "ring-2 ring-[#141413] border-[#141413]" : "border-[#E6E4DD]"
                      }`}
                      style={{ backgroundColor: ms.bg, color: ms.fg }}
                    >
                      {ms.label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* SECTION 4: Raw-to-Edited Visual Polish & Anti-Copyright Watermark */}
      <div className="rounded-xl border border-[#E6E4DD] bg-[#FAF9F6] p-3.5 space-y-3">
        <div className="font-display text-xs font-bold text-[#141413] flex items-center gap-2">
          <span className="w-5 h-5 rounded-md bg-[#141413] text-white text-[10px] font-mono font-semibold flex items-center justify-center">
            {isDualCropMode ? "4" : "3"}
          </span>
          Visual Polish & Watermark Anti-Copyright
        </div>

        {/* Auto Enhance + Frame Border */}
        <div className="rounded-xl bg-white border border-[#E6E4DD] p-2.5 space-y-2.5">
          <div>
            <div className="text-[11px] font-semibold text-[#141413] flex items-center gap-1.5 mb-1.5">
              <Sparkles className="w-3.5 h-3.5 text-[#0D7A5F]" /> Auto Enhance Warna (Raw → Edited)
            </div>
            <div className="grid grid-cols-5 gap-1">
              {ENHANCE_PRESETS.map((ep) => {
                const active = (cfg.enhance_preset || "none") === ep.id;
                return (
                  <button
                    key={ep.id}
                    type="button"
                    onClick={() =>
                      updateCfg((prev) => ({ ...prev, enhance_preset: ep.id as EnhancePreset }))
                    }
                    className={`rounded-lg border p-1 text-center transition ${
                      active
                        ? "border-[#141413] bg-[#FAF9F6] ring-1 ring-[#141413]"
                        : "border-[#E6E4DD] hover:border-[#141413]/40"
                    }`}
                  >
                    <div className={`h-3 rounded bg-gradient-to-r ${ep.swatch} mb-1`} />
                    <div className="text-[9px] font-medium text-[#141413] leading-tight truncate">
                      {ep.label.split(" ")[0]}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <div className="text-[11px] font-semibold text-[#141413] flex items-center gap-1.5 mb-1.5">
              <Frame className="w-3.5 h-3.5 text-[#5E5C56]" /> Border / Glow Frame
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {FRAME_BORDERS.map((fb) => {
                const active = (cfg.frame_border || "none") === fb.id;
                return (
                  <button
                    key={fb.id}
                    type="button"
                    onClick={() =>
                      updateCfg((prev) => ({ ...prev, frame_border: fb.id as FrameBorder }))
                    }
                    className={`rounded-lg border px-2 py-1 text-[10px] font-semibold flex items-center gap-1.5 transition ${
                      active
                        ? "bg-[#141413] text-white border-[#141413]"
                        : "bg-[#F5F4F0] text-[#141413] border-[#E6E4DD] hover:border-[#141413]/40"
                    }`}
                  >
                    <span
                      className="w-2.5 h-2.5 rounded-full border border-black/25 shrink-0"
                      style={{
                        backgroundColor: fb.color === "transparent" ? "#D4D1C7" : fb.color,
                      }}
                    />
                    <span className="truncate">{fb.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Anti-Copyright Text Watermark + Micro Shield */}
        <div className="rounded-xl bg-white border border-[#E6E4DD] p-2.5 space-y-2.5">
          <label className="flex items-center justify-between gap-2 text-xs text-[#141413] cursor-pointer font-semibold">
            <span className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={cfg.text_watermark_enabled ?? false}
                onChange={(e) =>
                  updateCfg((prev) => ({ ...prev, text_watermark_enabled: e.target.checked }))
                }
                className="w-4 h-4"
              />
              <Shield className="w-3.5 h-3.5 text-[#0D7A5F]" /> Watermark Teks Anti-Copyright
            </span>
            <span className="text-[10px] text-[#8C8980] font-normal">Tanpa perlu PNG</span>
          </label>

          {(cfg.text_watermark_enabled ?? false) && (
            <div className="space-y-2 pl-0.5">
              <input
                type="text"
                placeholder="Nama channel / handle (mis: @clippergaming.id)"
                value={cfg.text_watermark || ""}
                onChange={(e) =>
                  updateCfg((prev) => ({ ...prev, text_watermark: e.target.value }))
                }
                className="w-full rounded-lg bg-[#F5F4F0] border border-[#E6E4DD] focus:bg-white focus:border-[#141413] px-2.5 py-1.5 text-xs text-[#141413] placeholder:text-[#8C8980] focus:outline-none"
              />
              <div className="grid grid-cols-2 gap-1.5">
                {TEXT_WM_MODES.map((wm) => {
                  const active = (cfg.text_watermark_mode || "drifting") === wm.id;
                  return (
                    <button
                      key={wm.id}
                      type="button"
                      title={wm.desc}
                      onClick={() =>
                        updateCfg((prev) => ({
                          ...prev,
                          text_watermark_mode: wm.id as TextWatermarkMode,
                        }))
                      }
                      className={`rounded-lg border px-2 py-1 text-left transition ${
                        active
                          ? "bg-[#141413] text-white border-[#141413]"
                          : "bg-[#F5F4F0] text-[#5E5C56] border-[#E6E4DD] hover:text-[#141413]"
                      }`}
                    >
                      <div className="text-[10px] font-semibold leading-tight">{wm.label}</div>
                    </button>
                  );
                })}
              </div>
              <div>
                <div className="flex justify-between text-[10px] text-[#5E5C56] mb-0.5">
                  <span>Transparansi Watermark Teks</span>
                  <span className="font-mono font-semibold text-[#141413]">
                    {Math.round((cfg.text_watermark_opacity ?? 0.35) * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0.12}
                  max={0.85}
                  step={0.03}
                  value={cfg.text_watermark_opacity ?? 0.35}
                  onChange={(e) =>
                    updateCfg((prev) => ({
                      ...prev,
                      text_watermark_opacity: Number(e.target.value),
                    }))
                  }
                  className="w-full"
                />
              </div>
            </div>
          )}

          {/* Anti-Copyright Micro-Shield */}
          <label className="flex items-start gap-2 pt-1 border-t border-[#F0EEE8] cursor-pointer">
            <input
              type="checkbox"
              checked={cfg.anti_copyright_shield ?? false}
              onChange={(e) =>
                updateCfg((prev) => ({ ...prev, anti_copyright_shield: e.target.checked }))
              }
              className="w-4 h-4 mt-0.5"
            />
            <div className="text-[11px] leading-snug">
              <div className="font-semibold text-[#141413]">Anti-Duplicate Micro-Shield</div>
              <div className="text-[10px] text-[#8C8980]">
                Tambah micro-zoom 1.03× + sharpen halus otomatis agar frame unik & tajam.
              </div>
            </div>
          </label>

          {/* Existing PNG Campaign Watermark */}
          <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-[#F0EEE8]">
            <label className="flex items-center gap-2 text-xs text-[#141413] cursor-pointer font-medium">
              <input
                type="checkbox"
                checked={cfg.use_watermark ?? true}
                onChange={(e) =>
                  updateCfg((prev) => ({ ...prev, use_watermark: e.target.checked }))
                }
                className="w-4 h-4"
              />
              <ImageIcon className="w-3.5 h-3.5 text-[#0D7A5F]" /> Logo PNG Campaign
            </label>
            {!watermarkUrl && onOpenCampaignTab ? (
              <button
                type="button"
                onClick={onOpenCampaignTab}
                className="text-[11px] text-[#0D7A5F] hover:underline font-medium"
              >
                + Upload PNG
              </button>
            ) : (
              <span className="text-[10px] font-medium text-[#0D7A5F]">PNG siap</span>
            )}
          </div>

          {/* Live Mini 9:16 Safe-Zone & Style Preview */}
          <button
            type="button"
            onClick={() => setShowSafeZone((v) => !v)}
            className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-[#F5F4F0] hover:bg-[#EFEDE7] border border-[#E6E4DD] text-[11px] text-[#141413] transition"
          >
            <span className="flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-[#0D7A5F]" />
              Live Preview Gaya & Safe-Zone 9:16
            </span>
            {showSafeZone ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>

          {showSafeZone && (
            <div className="flex items-center gap-3 pt-1">
              <div
                className="relative w-[108px] aspect-[9/16] rounded-lg overflow-hidden bg-[#141413] shrink-0"
                style={{
                  border:
                    activeBorderMeta.id === "none"
                      ? "1px solid #D4D1C7"
                      : activeBorderMeta.id === "polaroid"
                        ? "3px solid #FAF8F5"
                        : `2px solid ${activeBorderMeta.color}`,
                  boxShadow:
                    activeBorderMeta.id === "neon_lime" ||
                    activeBorderMeta.id === "neon_cyan" ||
                    activeBorderMeta.id === "gold_glow"
                      ? `inset 0 0 8px ${activeBorderMeta.color}80`
                      : undefined,
                }}
              >
                <div
                  className="w-full h-full"
                  style={{ filter: getEnhanceCssFilter(cfg.enhance_preset) }}
                >
                  {isDualCropMode ? (
                    <>
                      <div
                        style={{ height: `${cfg.split_ratio * 100}%` }}
                        className="w-full bg-[#D94032]/25 border-b border-white/40 flex items-center justify-center text-[7px] text-rose-100 font-bold"
                      >
                        {isPodcastMode ? "SPEAKER 1" : "FACECAM"}
                      </div>
                      <div
                        style={{ height: `${(1 - cfg.split_ratio) * 100}%` }}
                        className="w-full bg-[#0D7A5F]/25 flex items-center justify-center text-[7px] text-emerald-100 font-bold"
                      >
                        {isPodcastMode ? "SPEAKER 2" : "GAMEPLAY"}
                      </div>
                    </>
                  ) : cfg.mode === "talking_head" ? (
                    <div className="w-full h-full bg-[#1C1B1A] flex items-center justify-center p-2">
                      <div
                        className="w-full h-[58%] bg-[#2E2D2B] flex items-center justify-center text-[6px] text-white/80 font-bold"
                        style={{
                          border:
                            cfg.frame_border === "polaroid"
                              ? "2px solid #FAF8F5"
                              : `1.5px solid ${activeBorderMeta.color === "transparent" ? "#FFFFFF" : activeBorderMeta.color}`,
                          borderBottomWidth: cfg.frame_border === "polaroid" ? "9px" : undefined,
                        }}
                      >
                        TALKING HEAD
                      </div>
                    </div>
                  ) : (
                    <div className="w-full h-full bg-[#242422] flex items-center justify-center text-[7px] text-white/70 text-center px-1">
                      {cfg.mode === "blur_fit" ? "16:9 + BLUR" : "FULL 9:16"}
                    </div>
                  )}
                </div>

                {/* Marquee Preview */}
                {(cfg.marquee_enabled ?? false) && (
                  <div
                    className={`absolute inset-x-0 text-[5px] font-black uppercase truncate px-1 py-0.5 text-center ${
                      (cfg.marquee_position || "top") === "top" ? "top-[4%]" : "bottom-[9%]"
                    }`}
                    style={{
                      backgroundColor:
                        MARQUEE_STYLES.find((m) => m.id === (cfg.marquee_style || "lime_dark"))?.bg ||
                        "#B8FF00",
                      color:
                        MARQUEE_STYLES.find((m) => m.id === (cfg.marquee_style || "lime_dark"))?.fg ||
                        "#111111",
                    }}
                  >
                    {(cfg.marquee_text || clip.title).toUpperCase()}
                  </div>
                )}

                {/* PNG Watermark Preview */}
                {(cfg.use_watermark ?? true) && watermarkUrl && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={mediaUrl(watermarkUrl)}
                    alt="WM"
                    style={{
                      left: `${(watermarkConfig?.x ?? 0.5) * 100}%`,
                      top: `${(watermarkConfig?.y ?? 0.13) * 100}%`,
                      width: `${(watermarkConfig?.scale ?? 0.28) * 100}%`,
                      opacity: watermarkConfig?.opacity ?? 0.9,
                    }}
                    className="absolute -translate-x-1/2 -translate-y-1/2 pointer-events-none"
                  />
                )}

                {/* Text Watermark Preview */}
                {(cfg.text_watermark_enabled ?? false) && (cfg.text_watermark || "").trim() && (
                  <div
                    style={{ opacity: cfg.text_watermark_opacity ?? 0.35 }}
                    className={`absolute pointer-events-none text-[6px] font-bold text-white drop-shadow ${
                      cfg.text_watermark_mode === "static_corner"
                        ? "top-[10%] right-1.5"
                        : cfg.text_watermark_mode === "diagonal_subtle"
                          ? "top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 -rotate-24 text-[8px]"
                          : "top-[42%] left-1/2 -translate-x-1/2"
                    }`}
                  >
                    {cfg.text_watermark}
                  </div>
                )}

                {/* Hook Banner Preview */}
                {(cfg.show_hook_banner ?? true) && (
                  <div
                    className="absolute top-[14%] inset-x-1.5 text-[5.5px] font-black text-center py-0.5 px-1 rounded-sm line-clamp-2 shadow"
                    style={{
                      backgroundColor: activeHookMeta.bg,
                      color: activeHookMeta.fg,
                      borderTop: activeHookMeta.accent ? `1.5px solid ${activeHookMeta.accent}` : undefined,
                      fontStyle: cfg.hook_style === "estetik" ? "italic" : "normal",
                      fontFamily: cfg.hook_style === "estetik" ? "Georgia, serif" : "inherit",
                    }}
                  >
                    {(cfg.hook_banner_text || clip.title).toUpperCase()}
                  </div>
                )}

                {/* Subtitle Preview */}
                {cfg.burn_subtitles && (
                  <div className="absolute bottom-[21%] inset-x-1.5 flex justify-center">
                    <div
                      className="px-1 py-0.5 rounded-sm text-center text-[6px] font-black leading-tight"
                      style={{
                        backgroundColor:
                          activeSubMeta.isTorn ||
                          activeSubMeta.isPolaroid ||
                          activeSubMeta.isPill ||
                          activeSubMeta.isBox
                            ? activeSubMeta.bg
                            : "transparent",
                        color: activeSubMeta.textColor,
                        fontStyle: activeSubMeta.italic ? "italic" : "normal",
                        fontFamily: activeSubMeta.serif ? "Georgia, serif" : "inherit",
                        textShadow: activeSubMeta.isGlitch
                          ? "-1px 0 #FF2A3C, 1px 0 #00E5FF"
                          : "0 1px 2px rgba(0,0,0,0.85)",
                      }}
                    >
                      <span>{activeSubMeta.sampleBase} </span>
                      <span style={{ color: activeSubMeta.highlightColor }}>
                        {activeSubMeta.sampleHot}
                      </span>
                    </div>
                  </div>
                )}

                <div className="absolute right-0.5 bottom-[18%] w-2.5 h-[32%] rounded bg-rose-500/20 border border-rose-500/40 pointer-events-none" />
                <div className="absolute bottom-0 inset-x-0 h-[16%] bg-rose-500/20 border-t border-rose-500/40 pointer-events-none flex items-center justify-center text-[5px] text-rose-100">
                  UI CAPTION
                </div>
              </div>

              <div className="text-[11px] text-[#5E5C56] space-y-1 leading-relaxed">
                <p>
                  <strong className="text-[#141413]">{activeSubMeta.label}</strong> + Hook{" "}
                  <strong className="text-[#141413]">{activeHookMeta.label}</strong>
                </p>
                <p className="text-[10px]">
                  Klik <strong>Terapkan ke Semua Klip</strong> di bawah agar seluruh hasil auto-clip
                  langsung memakai gaya ini (judul hook tetap unik tiap klip!).
                </p>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Footer Actions */}
      <div className="flex items-center justify-between gap-2 pt-1">
        <button
          type="button"
          disabled={applyingAll}
          onClick={handleApplyAll}
          className="flex-1 py-2 px-3 rounded-xl text-xs font-semibold bg-[#0D7A5F] hover:bg-[#0A624C] text-white flex items-center justify-center gap-1.5 transition disabled:opacity-50 shadow-sm"
        >
          {applyingAll ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Layers className="w-3.5 h-3.5" />}
          Terapkan ke Semua Klip
        </button>
        <button
          type="button"
          onClick={() => onSaveNow(cfg)}
          disabled={saveState === "saving"}
          className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-[#141413] hover:bg-[#2A2A27] text-white flex items-center gap-1 transition"
          title="Simpan sekarang juga"
        >
          <Check className="w-3.5 h-3.5" /> Simpan
        </button>
      </div>

      {status && <div className="text-xs font-medium text-[#0D7A5F] text-center">{status}</div>}
    </div>
  );
}
