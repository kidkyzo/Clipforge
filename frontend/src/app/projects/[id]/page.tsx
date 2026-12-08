"use client";

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  AlertCircle,
  ArrowLeft,
  ArrowUpDown,
  AudioLines,
  Check,
  CheckCircle2,
  Coins,
  Copy,
  Download,
  FileText,
  Film,
  Flame,
  FolderOpen,
  Layers,
  Loader2,
  Play,
  Plus,
  RefreshCw,
  Repeat,
  Scissors,
  Settings,
  ShieldAlert,
  SlidersHorizontal,
  Smartphone,
  Sparkles,
  Trash2,
  Video,
  X,
} from "lucide-react";
import { API_BASE, api, formatTime, mediaUrl, parseTimeInput } from "@/lib/api";
import type {
  ClipItem,
  EditorTimelineConfig,
  ProjectDetail,
  ReframeConfig,
  WatermarkConfig,
} from "@/lib/types";
import { BrandLogo } from "@/components/BrandLogo";
import { CampaignPanel } from "@/components/CampaignPanel";
import { ExternalAudioPanel } from "@/components/ExternalAudioPanel";
import { ProVideoEditor } from "@/components/ProVideoEditor";
import { ReframeStudio } from "@/components/ReframeStudio";
import { SettingsModal } from "@/components/SettingsModal";
import { TranscriptPanel } from "@/components/TranscriptPanel";

type InspectorTab = "reframe" | "transcript" | "audio" | "campaign" | "export";

function formatLayoutModeLabel(mode?: string): string {
  switch (mode) {
    case "split_screen":
      return "Gaming Split";
    case "podcast_split":
      return "Podcast 2-Cam";
    case "talking_head":
      return "Talking Head";
    case "blur_fit":
      return "16:9 + Blur";
    case "center":
      return "Full 9:16";
    default:
      return "Full 9:16";
  }
}

function formatLayoutModeShort(mode?: string): string {
  switch (mode) {
    case "split_screen":
      return "Split";
    case "podcast_split":
      return "Podcast";
    case "talking_head":
      return "Talking";
    case "blur_fit":
      return "Blur";
    case "center":
      return "Full 9:16";
    default:
      return "9:16";
  }
}

function isBoxNearEqual(
  a?: { x: number; y: number; w: number; h: number },
  b?: { x: number; y: number; w: number; h: number }
): boolean {
  if (!a || !b) return true;
  return (
    Math.abs(a.x - b.x) < 0.005 &&
    Math.abs(a.y - b.y) < 0.005 &&
    Math.abs(a.w - b.w) < 0.005 &&
    Math.abs(a.h - b.h) < 0.005
  );
}

function isReframeStructurallyEqual(a: ReframeConfig, b: ReframeConfig): boolean {
  if (
    (a.aspect_ratio || "9:16") !== (b.aspect_ratio || "9:16") ||
    a.mode !== b.mode ||
    Boolean(a.burn_subtitles) !== Boolean(b.burn_subtitles) ||
    a.subtitle_style !== b.subtitle_style ||
    Boolean(a.show_hook_banner ?? true) !== Boolean(b.show_hook_banner ?? true) ||
    (a.hook_style || "classic_dark") !== (b.hook_style || "classic_dark") ||
    Boolean(a.marquee_enabled ?? false) !== Boolean(b.marquee_enabled ?? false) ||
    (a.marquee_position || "top") !== (b.marquee_position || "top") ||
    (a.marquee_style || "lime_dark") !== (b.marquee_style || "lime_dark") ||
    (a.enhance_preset || "none") !== (b.enhance_preset || "none") ||
    (a.frame_border || "none") !== (b.frame_border || "none") ||
    Boolean(a.use_watermark ?? true) !== Boolean(b.use_watermark ?? true) ||
    Boolean(a.text_watermark_enabled ?? false) !== Boolean(b.text_watermark_enabled ?? false) ||
    (a.text_watermark || "") !== (b.text_watermark || "") ||
    Boolean(a.anti_copyright_shield ?? false) !== Boolean(b.anti_copyright_shield ?? false)
  ) {
    return false;
  }
  if (a.mode === "split_screen" || a.mode === "podcast_split") {
    if (
      Math.abs((a.split_ratio ?? 0.36) - (b.split_ratio ?? 0.36)) >= 0.005 ||
      Boolean(a.split_divider ?? true) !== Boolean(b.split_divider ?? true) ||
      !isBoxNearEqual(a.facecam_box, b.facecam_box) ||
      !isBoxNearEqual(a.gameplay_box, b.gameplay_box)
    ) {
      return false;
    }
  }
  return true;
}

export default function ProjectStudioPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center bg-[#F5F4F0] text-[#5E5C56] gap-2.5 text-sm">
          <Loader2 className="w-5 h-5 animate-spin text-[#141413]" /> Memuat ClipForge Studio...
        </div>
      }
    >
      <ProjectStudioInner />
    </Suspense>
  );
}

function ProjectStudioInner() {
  const params = useParams<{ id: string }>();
  const projectId = params.id;

  const [project, setProject] = useState<ProjectDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [selectedClipId, setSelectedClipId] = useState<string | null>(null);
  const [workspaceMode, setWorkspaceMode] = useState<"autoclip" | "editor">("autoclip");
  const [rightTab, setRightTab] = useState<InspectorTab>("reframe");
  const [showSettings, setShowSettings] = useState(false);

  // Unified Auto-Clip drawer
  const [showAutoClipBar, setShowAutoClipBar] = useState(false);
  const [whisperModel, setWhisperModel] = useState("small");
  const [maxClips, setMaxClips] = useState(15);
  const [minDur, setMinDur] = useState(20);
  const [maxDur, setMaxDur] = useState(55);
  const [marketStyle, setMarketStyle] = useState<"auto" | "comedy" | "story" | "gaming">("auto");
  const [focusKeywords, setFocusKeywords] = useState("");
  const [analyzeWarn, setAnalyzeWarn] = useState("");
  const [copiedCaption, setCopiedCaption] = useState(false);

  // Clip list sorting
  const [clipSort, setClipSort] = useState<"time" | "score">("time");

  // Video playback state
  const videoRef = useRef<HTMLVideoElement>(null);
  const [currentTime, setCurrentTime] = useState(0);
  const [loopClip, setLoopClip] = useState(true);

  // Draft clip state (owned here so background polling NEVER wipes unsaved edits!)
  const [trimTitle, setTrimTitle] = useState("");
  const [trimStart, setTrimStart] = useState(0);
  const [trimEnd, setTrimEnd] = useState(30);
  const [trimStartText, setTrimStartText] = useState("00:00");
  const [trimEndText, setTrimEndText] = useState("00:30");
  const [savingTrim, setSavingTrim] = useState(false);
  const [trimSavedBadge, setTrimSavedBadge] = useState(false);

  const [draftReframe, setDraftReframe] = useState<ReframeConfig | null>(null);
  const [reframeSaveState, setReframeSaveState] = useState<"saved" | "saving" | "dirty">("saved");
  const [reframeScope, setReframeScope] = useState<"all" | "single">("all");
  const [showBatchConfirm, setShowBatchConfirm] = useState(false);
  const [batchStarting, setBatchStarting] = useState(false);
  const [needsRerenderMap, setNeedsRerenderMap] = useState<Record<string, boolean>>({});
  const lastSyncedClipIdRef = useRef<string | null>(null);
  const reframeDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const reframeScopeRef = useRef<"all" | "single">(reframeScope);
  useEffect(() => {
    reframeScopeRef.current = reframeScope;
  }, [reframeScope]);

  const loadProject = useCallback(async () => {
    try {
      const data = await api.getProject(projectId);
      setProject(data);
      setError("");
      setSelectedClipId((prev) => {
        if (prev && data.clips.some((c) => c.id === prev)) return prev;
        return data.clips[0]?.id || null;
      });
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Gagal memuat project.");
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    loadProject();
  }, [loadProject]);

  // Open Auto-Clip bar automatically when transcript is done but no clips yet
  useEffect(() => {
    if (project && project.transcript.length > 0 && project.clips.length === 0) {
      setShowAutoClipBar(true);
    }
  }, [project?.transcript.length, project?.clips.length]);

  // Active running job detection & polling
  const activeJob = useMemo(() => {
    if (!project?.jobs) return null;
    return project.jobs.find((j) => j.status === "queued" || j.status === "running") || null;
  }, [project]);

  const isBusyStatus =
    Boolean(activeJob) ||
    project?.status === "downloading" ||
    project?.status === "transcribing" ||
    project?.status === "analyzing" ||
    project?.clips.some((c) => c.export_status === "rendering");

  useEffect(() => {
    if (!isBusyStatus) return;
    const timer = setInterval(() => {
      loadProject();
    }, 1500);
    return () => clearInterval(timer);
  }, [isBusyStatus, loadProject]);

  const activeClip: ClipItem | null = useMemo(() => {
    if (!project || !selectedClipId) return null;
    return project.clips.find((c) => c.id === selectedClipId) || null;
  }, [project, selectedClipId]);

  // Sync draft state ONLY when switching to a different clip (never on polling refresh!)
  useEffect(() => {
    if (!activeClip) {
      lastSyncedClipIdRef.current = null;
      setDraftReframe(null);
      return;
    }
    if (lastSyncedClipIdRef.current !== activeClip.id) {
      if (reframeDebounceRef.current) {
        clearTimeout(reframeDebounceRef.current);
        reframeDebounceRef.current = null;
      }
      lastSyncedClipIdRef.current = activeClip.id;
      setTrimTitle(activeClip.title);
      setTrimStart(activeClip.start_time);
      setTrimEnd(activeClip.end_time);
      setTrimStartText(formatTime(activeClip.start_time));
      setTrimEndText(formatTime(activeClip.end_time));
      setDraftReframe(activeClip.reframe);
      setReframeSaveState("saved");
    }
  }, [activeClip]);

  // Cleanup debounce timer on unmount
  useEffect(() => {
    return () => {
      if (reframeDebounceRef.current) clearTimeout(reframeDebounceRef.current);
    };
  }, []);

  const updateClipInState = useCallback((updated: ClipItem) => {
    setProject((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        clips: prev.clips.map((c) => (c.id === updated.id ? updated : c)),
      };
    });
  }, []);

  const persistReframe = useCallback(
    async (clipId: string, nextCfg: ReframeConfig, scopeOverride?: "all" | "single") => {
      const effectiveScope = scopeOverride || reframeScopeRef.current;
      const shouldSyncAll = effectiveScope === "all" && (project?.clips.length ?? 0) > 1;
      setReframeSaveState("saving");
      try {
        if (shouldSyncAll) {
          await api.applyReframeAll(projectId, nextCfg, clipId);
          setProject((prev) => {
            if (!prev) return prev;
            return {
              ...prev,
              clips: prev.clips.map((c) => ({
                ...c,
                reframe: {
                  ...nextCfg,
                  hook_banner_text:
                    c.id === clipId
                      ? nextCfg.hook_banner_text || ""
                      : c.reframe.hook_banner_text || "",
                },
              })),
            };
          });
        } else {
          const updated = await api.updateClip(clipId, { reframe: nextCfg });
          updateClipInState(updated);
        }
        if (lastSyncedClipIdRef.current === clipId) {
          setReframeSaveState("saved");
        }
      } catch {
        if (lastSyncedClipIdRef.current === clipId) {
          setReframeSaveState("dirty");
        }
      }
    },
    [project?.clips.length, projectId, updateClipInState]
  );

  const handleReframeChange = useCallback(
    (nextCfg: ReframeConfig) => {
      if (!activeClip) return;
      const clipId = activeClip.id;
      const scope = reframeScopeRef.current;
      setDraftReframe(nextCfg);
      setReframeSaveState("dirty");
      if (scope === "all" && project) {
        const dirtyUpdates: Record<string, boolean> = {};
        for (const c of project.clips) {
          if (c.export_status === "done" || c.export_url) {
            dirtyUpdates[c.id] = true;
          }
        }
        if (Object.keys(dirtyUpdates).length > 0) {
          setNeedsRerenderMap((prev) => ({ ...prev, ...dirtyUpdates }));
        }
      } else if (activeClip.export_status === "done" || activeClip.export_url) {
        setNeedsRerenderMap((prev) => ({ ...prev, [clipId]: true }));
      }
      if (reframeDebounceRef.current) clearTimeout(reframeDebounceRef.current);
      reframeDebounceRef.current = setTimeout(() => {
        reframeDebounceRef.current = null;
        persistReframe(clipId, nextCfg, scope);
      }, 450);
    },
    [activeClip, persistReframe, project]
  );

  const handleSaveReframeNow = useCallback(
    async (cfgToSave?: ReframeConfig) => {
      if (!activeClip) return;
      const finalCfg = cfgToSave || draftReframe || activeClip.reframe;
      if (reframeDebounceRef.current) {
        clearTimeout(reframeDebounceRef.current);
        reframeDebounceRef.current = null;
      }
      await persistReframe(activeClip.id, finalCfg);
    },
    [activeClip, draftReframe, persistReframe]
  );

  const handleAppliedReframeAll = useCallback(
    async (appliedCfg: ReframeConfig) => {
      if (reframeDebounceRef.current) {
        clearTimeout(reframeDebounceRef.current);
        reframeDebounceRef.current = null;
      }
      const activeId = activeClip?.id;
      setDraftReframe(appliedCfg);
      setReframeSaveState("saved");
      setProject((prev) => {
        if (!prev) return prev;
        const nextDirty: Record<string, boolean> = {};
        for (const c of prev.clips) {
          if (c.export_url || c.export_status === "done") nextDirty[c.id] = true;
        }
        setNeedsRerenderMap((m) => ({ ...m, ...nextDirty }));
        return {
          ...prev,
          clips: prev.clips.map((c) => ({
            ...c,
            reframe: {
              ...appliedCfg,
              hook_banner_text:
                activeId && c.id === activeId
                  ? appliedCfg.hook_banner_text || ""
                  : c.reframe.hook_banner_text || "",
            },
          })),
        };
      });
      await loadProject();
    },
    [activeClip?.id, loadProject]
  );

  const seekTo = (t: number, autoPlay = false) => {
    const v = videoRef.current;
    if (!v) return;
    v.currentTime = Math.max(0, t);
    setCurrentTime(t);
    if (autoPlay) {
      v.play().catch(() => {});
    }
  };

  const flushPendingReframe = useCallback(() => {
    if (activeClip && reframeDebounceRef.current && draftReframe) {
      clearTimeout(reframeDebounceRef.current);
      reframeDebounceRef.current = null;
      void persistReframe(activeClip.id, draftReframe);
    }
  }, [activeClip, draftReframe, persistReframe]);

  const handleSelectClip = async (clip: ClipItem) => {
    if (activeClip && activeClip.id !== clip.id) {
      flushPendingReframe();
    }
    setSelectedClipId(clip.id);
    seekTo(clip.start_time, true);
  };

  const handleVideoTimeUpdate = () => {
    const v = videoRef.current;
    if (!v) return;
    setCurrentTime(v.currentTime);
    if (loopClip && activeClip && v.currentTime >= trimEnd) {
      v.currentTime = trimStart;
    }
  };

  const handleStartTranscribe = async () => {
    await api.startTranscribe(projectId, whisperModel);
    await loadProject();
  };

  const handleStartAnalyze = async () => {
    if (!project || project.transcript.length === 0) {
      setAnalyzeWarn(
        "Jalankan '1. Transkrip' dulu agar Auto-Clipper dapat mengkurasi momen terbaik di seluruh video."
      );
      return;
    }
    setAnalyzeWarn("");
    try {
      await api.startAnalyze(projectId, {
        max_clips: maxClips,
        min_duration: minDur,
        max_duration: maxDur,
        market_style: marketStyle,
        focus_keywords: focusKeywords,
        use_llm: false,
      });
      setShowAutoClipBar(false);
      await loadProject();
    } catch (e: unknown) {
      setAnalyzeWarn(e instanceof Error ? e.message : "Gagal menjalankan Auto-Clip.");
    }
  };

  const handleAddManualClip = async () => {
    const start = Math.max(0, Math.floor(currentTime));
    const end = Math.min(project?.duration || start + 30, start + 30);
    const created = await api.createClip(projectId, {
      title: `Klip Manual ${formatTime(start)}`,
      start_time: start,
      end_time: Math.max(start + 3, end),
      reason: "Ditambahkan manual dari posisi video",
      reframe: draftReframe || undefined,
    });
    await loadProject();
    setSelectedClipId(created.id);
    return created;
  };

  const handleCreateFullVideoClip = async () => {
    const fullEnd = Math.max(3, Number((project?.duration || 60).toFixed(2)));
    const created = await api.createClip(projectId, {
      title: "Video Full",
      start_time: 0,
      end_time: fullEnd,
      reason: "Video penuh untuk edit manual di Pro Editor",
      reframe: draftReframe || undefined,
    });
    await loadProject();
    setSelectedClipId(created.id);
    return created;
  };

  const handleOpenProEditor = async () => {
    if (!project?.video_url) return;
    if (project.clips.length === 0) {
      await handleCreateFullVideoClip();
    } else if (!activeClip) {
      setSelectedClipId(project.clips[0].id);
    }
    setWorkspaceMode("editor");
  };

  const handleRenderFromProEditor = async (clipId: string, editorCfg: EditorTimelineConfig) => {
    if (reframeDebounceRef.current) {
      clearTimeout(reframeDebounceRef.current);
      reframeDebounceRef.current = null;
    }
    const targetClip = project?.clips.find((c) => c.id === clipId);
    const reframeToUse =
      activeClip && activeClip.id === clipId
        ? draftReframe || activeClip.reframe
        : targetClip?.reframe;
    setReframeSaveState("saved");
    setNeedsRerenderMap((prev) => ({ ...prev, [clipId]: false }));
    await api.renderClip(clipId, {
      title: activeClip && activeClip.id === clipId ? trimTitle : targetClip?.title,
      reframe: reframeToUse,
      editor_config: editorCfg,
    });
    await loadProject();
  };

  const resolveTrimBounds = () => {
    const maxSec = project?.duration || 86400;
    const parsedStart = parseTimeInput(trimStartText);
    const parsedEnd = parseTimeInput(trimEndText);
    const nextStart = Math.max(0, Math.min(maxSec, parsedStart ?? trimStart));
    const nextEnd = Math.max(nextStart + 2, Math.min(maxSec, parsedEnd ?? trimEnd));
    return { nextStart: Number(nextStart.toFixed(2)), nextEnd: Number(nextEnd.toFixed(2)) };
  };

  const commitTrimStartInput = (raw: string) => {
    const parsed = parseTimeInput(raw);
    if (parsed === null) {
      setTrimStartText(formatTime(trimStart));
      return;
    }
    const maxSec = project?.duration || 86400;
    const clamped = Number(Math.max(0, Math.min(maxSec, parsed)).toFixed(2));
    setTrimStart(clamped);
    setTrimStartText(formatTime(clamped));
  };

  const commitTrimEndInput = (raw: string) => {
    const parsed = parseTimeInput(raw);
    if (parsed === null) {
      setTrimEndText(formatTime(trimEnd));
      return;
    }
    const maxSec = project?.duration || 86400;
    const clamped = Number(Math.max(0, Math.min(maxSec, parsed)).toFixed(2));
    setTrimEnd(clamped);
    setTrimEndText(formatTime(clamped));
  };

  const handleSaveTrim = async () => {
    if (!activeClip) return;
    setSavingTrim(true);
    try {
      const { nextStart, nextEnd } = resolveTrimBounds();
      setTrimStart(nextStart);
      setTrimEnd(nextEnd);
      setTrimStartText(formatTime(nextStart));
      setTrimEndText(formatTime(nextEnd));
      const updated = await api.updateClip(activeClip.id, {
        title: trimTitle,
        start_time: nextStart,
        end_time: nextEnd,
      });
      updateClipInState(updated);
      if (activeClip.export_url || activeClip.export_status === "done") {
        setNeedsRerenderMap((prev) => ({ ...prev, [activeClip.id]: true }));
      }
      setTrimSavedBadge(true);
      setTimeout(() => setTrimSavedBadge(false), 1800);
    } finally {
      setSavingTrim(false);
    }
  };

  const handleToggleSelect = async (clip: ClipItem) => {
    const updated = await api.updateClip(clip.id, { selected: !clip.selected });
    updateClipInState(updated);
  };

  const handleSelectAllToggle = async () => {
    if (!project || project.clips.length === 0) return;
    const allSelected = project.clips.every((c) => c.selected);
    const targetVal = !allSelected;
    setProject((prev) =>
      prev ? { ...prev, clips: prev.clips.map((c) => ({ ...c, selected: targetVal })) } : prev
    );
    await Promise.all(
      project.clips
        .filter((c) => c.selected !== targetVal)
        .map((c) => api.updateClip(c.id, { selected: targetVal }))
    );
  };

  const handleDeleteClip = async (clipId: string) => {
    await api.deleteClip(clipId);
    await loadProject();
  };

  const handleRenderSingle = async (clipId: string) => {
    // Cancel pending debounce and send the exact live trim + reframe config atomically to backend!
    if (reframeDebounceRef.current) {
      clearTimeout(reframeDebounceRef.current);
      reframeDebounceRef.current = null;
    }
    const isCurrent = activeClip && activeClip.id === clipId;
    const bounds = isCurrent ? resolveTrimBounds() : null;
    if (isCurrent && bounds) {
      setTrimStart(bounds.nextStart);
      setTrimEnd(bounds.nextEnd);
      setTrimStartText(formatTime(bounds.nextStart));
      setTrimEndText(formatTime(bounds.nextEnd));
    }
    const payload =
      isCurrent && bounds
        ? {
            title: trimTitle,
            start_time: bounds.nextStart,
            end_time: bounds.nextEnd,
            reframe: draftReframe || activeClip.reframe,
          }
        : undefined;

    setReframeSaveState("saved");
    setNeedsRerenderMap((prev) => ({ ...prev, [clipId]: false }));
    await api.renderClip(clipId, payload);
    setRightTab("export");
    await loadProject();
  };

  const executeBatchRender = async (syncActiveLayoutToSelected: boolean) => {
    setBatchStarting(true);
    try {
      const liveReframe = activeClip ? draftReframe || activeClip.reframe : undefined;
      if (activeClip) {
        if (reframeDebounceRef.current) {
          clearTimeout(reframeDebounceRef.current);
          reframeDebounceRef.current = null;
        }
        const { nextStart, nextEnd } = resolveTrimBounds();
        const updated = await api.updateClip(activeClip.id, {
          title: trimTitle,
          start_time: nextStart,
          end_time: nextEnd,
          reframe: liveReframe,
        });
        updateClipInState(updated);
        setReframeSaveState("saved");
      }
      setNeedsRerenderMap({});
      setShowBatchConfirm(false);
      await api.batchRender(
        projectId,
        undefined,
        syncActiveLayoutToSelected && liveReframe
          ? { applyReframe: liveReframe, sourceClipId: activeClip?.id }
          : undefined
      );
      await loadProject();
    } finally {
      setBatchStarting(false);
    }
  };

  const handleBatchRender = async () => {
    const liveReframe = activeClip ? draftReframe || activeClip.reframe : null;
    if (project && liveReframe) {
      const selectedClips = project.clips.filter((c) => c.selected);
      const mismatched = selectedClips.filter(
        (c) => c.id !== activeClip?.id && !isReframeStructurallyEqual(c.reframe, liveReframe)
      );
      if (mismatched.length > 0) {
        setShowBatchConfirm(true);
        return;
      }
    }
    await executeBatchRender(false);
  };

  const sortedClips = useMemo(() => {
    if (!project) return [];
    const list = [...project.clips];
    if (clipSort === "score") {
      list.sort((a, b) => b.viral_score - a.viral_score || a.start_time - b.start_time);
    } else {
      list.sort((a, b) => a.start_time - b.start_time);
    }
    return list;
  }, [project, clipSort]);

  const coverageStats = useMemo(() => {
    if (!project || project.clips.length === 0 || !project.duration) {
      return null;
    }
    const starts = project.clips.map((c) => c.start_time);
    const ends = project.clips.map((c) => c.end_time);
    const minT = Math.min(...starts);
    const maxT = Math.max(...ends);
    const spanPct = Math.min(100, Math.round(((maxT - minT) / project.duration) * 100));
    return { minT, maxT, spanPct };
  }, [project]);

  const selectedCount = project?.clips.filter((c) => c.selected).length ?? 0;
  const hasTranscript = (project?.transcript.length ?? 0) > 0;
  const hasClips = (project?.clips.length ?? 0) > 0;
  const activeClipNeedsRerender = activeClip ? Boolean(needsRerenderMap[activeClip.id]) : false;
  const effectiveReframe = draftReframe || activeClip?.reframe || null;

  const diffLayoutCount = useMemo(() => {
    if (!project || !effectiveReframe || !activeClip) return 0;
    return project.clips.filter(
      (c) => c.id !== activeClip.id && !isReframeStructurallyEqual(c.reframe, effectiveReframe)
    ).length;
  }, [project, effectiveReframe, activeClip]);

  const selectedMismatchedClips = useMemo(() => {
    if (!project || !effectiveReframe) return [];
    return project.clips.filter(
      (c) =>
        c.selected &&
        c.id !== activeClip?.id &&
        !isReframeStructurallyEqual(c.reframe, effectiveReframe)
    );
  }, [project, effectiveReframe, activeClip]);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F5F4F0] text-[#5E5C56] gap-2.5 text-sm">
        <Loader2 className="w-5 h-5 animate-spin text-[#141413]" /> Memuat ClipForge Studio...
      </div>
    );
  }

  if (error || !project) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-[#F5F4F0] gap-4 p-6">
        <p className="text-[#B32D22] text-sm">{error || "Project tidak ditemukan"}</p>
        <Link
          href="/"
          className="px-4 py-2 rounded-xl bg-white hover:bg-[#EFEDE7] border border-[#E6E4DD] text-[#141413] text-sm font-medium transition"
        >
          Kembali ke Dashboard
        </Link>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F5F4F0] text-[#141413] flex flex-col">
      {/* Studio Top Bar — Fixed 3-Zone Header (Identical in Auto-Clipper & Pro Editor!) */}
      <header className="sticky top-0 z-30 border-b border-[#E6E4DD] bg-white/95 backdrop-blur-md">
        <div className="w-full px-4 lg:px-5 h-14 grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-3">
          {/* LEFT ZONE: Brand + Back + Project Info */}
          <div className="flex items-center gap-2.5 min-w-0 justify-self-start">
            <Link
              href="/"
              className="hidden sm:inline-flex items-center hover:opacity-85 transition shrink-0"
              title="ClipForge Studio — Dashboard"
            >
              <BrandLogo compact />
            </Link>
            <div className="hidden sm:block h-5 w-px bg-[#E6E4DD] shrink-0" />
            <Link
              href="/"
              className="p-1.5 rounded-lg bg-[#F5F4F0] border border-[#E6E4DD] hover:border-[#141413]/40 text-[#5E5C56] hover:text-[#141413] transition shrink-0"
              title="Kembali ke Dashboard"
            >
              <ArrowLeft className="w-4 h-4" />
            </Link>
            <div className="min-w-0">
              <h1 className="font-display text-[13px] font-bold text-[#141413] truncate max-w-[160px] sm:max-w-[260px] lg:max-w-[340px] leading-tight">
                {project.title}
              </h1>
              <div className="text-[11px] text-[#5E5C56] flex items-center gap-1.5 font-mono leading-tight mt-0.5">
                <span className="text-[#141413] font-medium">{formatTime(project.duration)}</span>
                <span className="text-[#D4D1C7]">/</span>
                <span className="hidden md:inline">
                  {project.transcript.length.toLocaleString("id-ID")} baris
                </span>
                <span className="hidden md:inline text-[#D4D1C7]">/</span>
                <span className="text-[#0D7A5F] font-semibold">{project.clips.length} klip</span>
              </div>
            </div>
          </div>

          {/* CENTER ZONE: Locked Mode Switcher (Never jumps horizontally!) */}
          <div className="justify-self-center">
            <div className="inline-flex items-center rounded-xl bg-[#EFEDE7] border border-[#E6E4DD] p-0.5">
              <button
                type="button"
                onClick={() => setWorkspaceMode("autoclip")}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition ${
                  workspaceMode === "autoclip"
                    ? "bg-white text-[#141413] shadow-[0_1px_2px_rgba(20,20,18,0.08)]"
                    : "text-[#5E5C56] hover:text-[#141413]"
                }`}
              >
                <Sparkles
                  className={`w-3.5 h-3.5 ${
                    workspaceMode === "autoclip" ? "text-[#0D7A5F]" : "text-[#8C8980]"
                  }`}
                />
                <span>Auto-Clipper</span>
              </button>
              <button
                type="button"
                disabled={!project.video_url}
                onClick={handleOpenProEditor}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition disabled:opacity-40 ${
                  workspaceMode === "editor"
                    ? "bg-white text-[#141413] shadow-[0_1px_2px_rgba(20,20,18,0.08)]"
                    : "text-[#5E5C56] hover:text-[#141413]"
                }`}
                title="Buka editor timeline manual bergaya CapCut / Premiere Pro"
              >
                <Film
                  className={`w-3.5 h-3.5 ${
                    workspaceMode === "editor" ? "text-[#0D7A5F]" : "text-[#8C8980]"
                  }`}
                />
                <span>Pro Editor</span>
              </button>
            </div>
          </div>

          {/* RIGHT ZONE: Consistent Utility Actions */}
          <div className="flex items-center gap-2 justify-self-end">
            <button
              type="button"
              onClick={() => api.openExportsFolder(projectId)}
              className="px-2.5 py-1.5 rounded-lg bg-[#F5F4F0] border border-[#E6E4DD] hover:border-[#141413]/40 text-[#5E5C56] hover:text-[#141413] text-xs font-medium inline-flex items-center gap-1.5 transition"
              title="Buka folder hasil export"
            >
              <FolderOpen className="w-3.5 h-3.5" />
              <span className="hidden md:inline">Folder Export</span>
            </button>

            <button
              type="button"
              onClick={() => setShowSettings(true)}
              className="p-2 rounded-lg bg-[#F5F4F0] border border-[#E6E4DD] hover:border-[#141413]/40 text-[#5E5C56] hover:text-[#141413] transition"
              title="Pengaturan"
            >
              <Settings className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Auto-Clipper Secondary Action Bar (Matches Pro Editor Action Bar height & alignment!) */}
        {workspaceMode === "autoclip" && (
          <div className="border-t border-[#E6E4DD] bg-[#FAF9F6] px-4 lg:px-5 py-1.5 flex flex-wrap items-center justify-between gap-2">
            {/* Left: Pipeline Steps 1 & 2 */}
            <div className="flex flex-wrap items-center gap-2">
              <span className="hidden lg:inline font-mono text-[10px] uppercase tracking-[0.12em] text-[#8C8980] mr-1">
                Pipeline
              </span>

              {/* Step 1: Transcribe */}
              <div className="flex items-center rounded-xl bg-white border border-[#E6E4DD] p-0.5">
                <select
                  value={whisperModel}
                  onChange={(e) => setWhisperModel(e.target.value)}
                  className="bg-transparent text-xs text-[#141413] font-mono px-2 py-1 focus:outline-none"
                  title="Model Whisper Video-to-Text"
                >
                  <option value="tiny">tiny</option>
                  <option value="base">base</option>
                  <option value="small">small</option>
                  <option value="medium">medium</option>
                  <option value="large-v3-turbo">large-v3-turbo</option>
                </select>
                <button
                  type="button"
                  disabled={isBusyStatus || !project.video_url}
                  onClick={handleStartTranscribe}
                  className={`flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-semibold disabled:opacity-40 transition ${
                    hasTranscript
                      ? "bg-[#0D7A5F]/10 hover:bg-[#0D7A5F]/15 text-[#0D7A5F]"
                      : "bg-[#141413] hover:bg-[#2A2A27] text-white"
                  }`}
                >
                  {hasTranscript ? (
                    <CheckCircle2 className="w-3.5 h-3.5" />
                  ) : (
                    <FileText className="w-3.5 h-3.5" />
                  )}
                  1. Transkrip
                </button>
              </div>

              {/* Step 2: Unified Auto-Clip Button */}
              <button
                type="button"
                disabled={isBusyStatus || !project.video_url}
                onClick={() => setShowAutoClipBar((v) => !v)}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border transition disabled:opacity-40 ${
                  showAutoClipBar
                    ? "bg-[#141413] text-white border-[#141413]"
                    : hasClips
                      ? "bg-white hover:bg-[#EFEDE7] text-[#141413] border-[#D4D1C7]"
                      : "bg-[#141413] hover:bg-[#2A2A27] text-white border-[#141413]"
                }`}
              >
                <Sparkles className="w-3.5 h-3.5" />
                2. Auto-Clip
                <SlidersHorizontal className="w-3 h-3 opacity-80" />
              </button>
            </div>

            {/* Right: Step 3 Batch Export (Same spot as Pro Editor's Export 9:16!) */}
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={isBusyStatus || selectedCount === 0}
                onClick={handleBatchRender}
                className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-[#0D7A5F] hover:bg-[#0A634D] text-white text-xs font-semibold disabled:opacity-40 transition"
              >
                <Layers className="w-3.5 h-3.5" /> 3. Batch Export ({selectedCount})
              </button>
            </div>
          </div>
        )}

        {/* Unified Auto-Clip Settings Drawer */}
        {workspaceMode === "autoclip" && showAutoClipBar && (
          <div className="border-t border-[#E6E4DD] bg-white px-4 lg:px-5 py-3.5">
            <div className="w-full flex flex-wrap items-end gap-3">
              <div>
                <label className="block text-[10px] font-mono font-semibold uppercase tracking-wider text-[#5E5C56] mb-1">
                  Gaya Konten
                </label>
                <select
                  value={marketStyle}
                  onChange={(e) =>
                    setMarketStyle(e.target.value as "auto" | "comedy" | "story" | "gaming")
                  }
                  className="rounded-xl bg-white border border-[#E6E4DD] px-2.5 py-1.5 text-xs text-[#141413] focus:outline-none focus:border-[#141413]"
                >
                  <option value="auto">Auto Viral (Semua)</option>
                  <option value="comedy">Lucu / Roasting</option>
                  <option value="story">Story / Opini</option>
                  <option value="gaming">Gaming / Hype / Horor</option>
                </select>
              </div>

              <div>
                <label className="block text-[10px] font-mono font-semibold uppercase tracking-wider text-[#5E5C56] mb-1">
                  Jumlah Klip
                </label>
                <select
                  value={maxClips}
                  onChange={(e) => setMaxClips(Number(e.target.value))}
                  className="rounded-xl bg-white border border-[#E6E4DD] px-2.5 py-1.5 text-xs text-[#141413] focus:outline-none focus:border-[#141413]"
                >
                  <option value={8}>8 klip terbaik</option>
                  <option value={12}>12 klip terbaik</option>
                  <option value={15}>15 klip terbaik</option>
                  <option value={20}>20 klip terbaik</option>
                  <option value={30}>30 klip terbaik</option>
                </select>
              </div>

              <div>
                <label className="block text-[10px] font-mono font-semibold uppercase tracking-wider text-[#5E5C56] mb-1">
                  Durasi (detik)
                </label>
                <div className="flex items-center gap-1.5">
                  <input
                    type="number"
                    min={10}
                    max={120}
                    value={minDur}
                    onChange={(e) => setMinDur(Number(e.target.value))}
                    className="w-14 rounded-xl bg-white border border-[#E6E4DD] px-2 py-1.5 text-xs text-center font-mono text-[#141413]"
                  />
                  <span className="text-[#8C8980] text-xs">–</span>
                  <input
                    type="number"
                    min={15}
                    max={180}
                    value={maxDur}
                    onChange={(e) => setMaxDur(Number(e.target.value))}
                    className="w-14 rounded-xl bg-white border border-[#E6E4DD] px-2 py-1.5 text-xs text-center font-mono text-[#141413]"
                  />
                </div>
              </div>

              <div className="flex-1 min-w-[200px]">
                <label className="block text-[10px] font-mono font-semibold uppercase tracking-wider text-[#5E5C56] mb-1">
                  Fokus Topik Opsional
                </label>
                <input
                  type="text"
                  value={focusKeywords}
                  onChange={(e) => setFocusKeywords(e.target.value)}
                  placeholder="Contoh: hancur, prank, ngakak, horor, pacar..."
                  className="w-full rounded-xl bg-white border border-[#E6E4DD] px-3 py-1.5 text-xs text-[#141413] placeholder:text-[#8C8980] focus:outline-none focus:border-[#141413]"
                />
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={isBusyStatus || !hasTranscript}
                  onClick={handleStartAnalyze}
                  className="px-4 py-2 rounded-xl bg-[#141413] hover:bg-[#2A2A27] text-white text-xs font-semibold flex items-center gap-1.5 disabled:opacity-40 transition"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  Kurasi Seluruh Video
                </button>
                <button
                  type="button"
                  onClick={() => setShowAutoClipBar(false)}
                  className="p-2 rounded-lg text-[#8C8980] hover:text-[#141413] hover:bg-[#EFEDE7] transition"
                  title="Tutup panel"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="w-full mt-2 text-[11px] text-[#8C8980]">
              Mode Kurasi Penuh menganalisis hook, topik unik, lonjakan tawa/reaksi, & membagi video
              secara merata dari awal sampai akhir ({formatTime(project.duration)}).
            </div>
          </div>
        )}

        {/* Active Job Progress Banner */}
        {activeJob && (
          <div className="border-t border-[#0D7A5F]/20 bg-[#0D7A5F]/6 px-4 lg:px-5 py-2.5">
            <div className="w-full flex items-center gap-3">
              <Loader2 className="w-4 h-4 animate-spin text-[#0D7A5F] shrink-0" />
              <div className="flex-1 min-w-0">
                <div className="flex justify-between text-xs mb-1">
                  <span className="font-medium text-[#141413] truncate">{activeJob.message}</span>
                  <span className="font-mono text-[#0D7A5F] font-semibold">{Math.round(activeJob.progress)}%</span>
                </div>
                <div className="w-full h-1.5 rounded-full bg-[#E6E4DD] overflow-hidden">
                  <div
                    className="h-full bg-[#0D7A5F] transition-all duration-300"
                    style={{ width: `${Math.max(4, activeJob.progress)}%` }}
                  />
                </div>
              </div>
            </div>
          </div>
        )}

        {analyzeWarn && (
          <div className="border-t border-[#E6E4DD] bg-[#FAF9F6] px-4 py-2 text-xs text-[#141413] flex items-center justify-between gap-2">
            <span>{analyzeWarn}</span>
            <button onClick={() => setAnalyzeWarn("")} className="text-[#0D7A5F] font-semibold hover:underline">
              Tutup
            </button>
          </div>
        )}

        {project.status === "error" && project.error_message && (
          <div className="border-t border-[#D94032]/25 bg-[#D94032]/8 px-4 py-2 text-xs text-[#B32D22] flex flex-wrap items-center justify-between gap-2">
            <span className="flex-1 min-w-0">Error: {project.error_message}</span>
            <div className="flex items-center gap-2 shrink-0">
              {project.source_type === "youtube" && !project.video_url && (
                <button
                  type="button"
                  onClick={async () => {
                    await api.retryDownload(projectId);
                    await loadProject();
                  }}
                  className="px-3 py-1 rounded-lg bg-[#141413] hover:bg-[#2A2A27] text-white font-semibold flex items-center gap-1 transition"
                >
                  <RefreshCw className="w-3 h-3" /> Coba Download Ulang
                </button>
              )}
              <button onClick={loadProject} className="underline flex items-center gap-1">
                <RefreshCw className="w-3 h-3" /> Refresh
              </button>
            </div>
          </div>
        )}
      </header>

      {/* Main Workspace */}
      {workspaceMode === "editor" && activeClip && effectiveReframe ? (
        <ProVideoEditor
          project={project}
          clip={activeClip}
          reframe={effectiveReframe}
          isBusy={Boolean(isBusyStatus)}
          onSelectClip={(id) => {
            if (activeClip && activeClip.id !== id) {
              flushPendingReframe();
            }
            setSelectedClipId(id);
          }}
          onLoadFullVideo={handleCreateFullVideoClip}
          onOpenSettings={() => setShowSettings(true)}
          onClipUpdated={updateClipInState}
          onReframeChange={handleReframeChange}
          onWatermarkConfigChange={async (nextWm: WatermarkConfig) => {
            setProject((prev) => (prev ? { ...prev, watermark_config: nextWm } : prev));
            await api.updateCampaign(projectId, { watermark_config: nextWm });
          }}
          onRenderWithEditor={handleRenderFromProEditor}
        />
      ) : (
        <div className="w-full px-4 lg:px-5 py-4 grid grid-cols-1 lg:grid-cols-12 gap-4 flex-1 items-start">
          {/* LEFT COLUMN: Curated Clips List */}
          <aside className="lg:col-span-3 rounded-2xl border border-[#E6E4DD] bg-white flex flex-col overflow-hidden lg:h-[calc(100vh-134px)] lg:sticky lg:top-[118px] shadow-[0_1px_2px_rgba(20,20,18,0.04)]">
            <div className="px-3.5 py-3 border-b border-[#E6E4DD] bg-[#FAF9F6] space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-mono text-[11px] font-semibold uppercase tracking-wider text-[#5E5C56] flex items-center gap-1.5">
                  <Scissors className="w-3.5 h-3.5 text-[#141413]" />
                  Daftar Klip ({project.clips.length})
                </h2>
                <button
                  type="button"
                  disabled={!project.video_url}
                  onClick={handleAddManualClip}
                  className="px-2.5 py-1 rounded-lg bg-white hover:bg-[#EFEDE7] border border-[#E6E4DD] text-[11px] font-medium text-[#141413] flex items-center gap-1 disabled:opacity-40 transition"
                  title="Tambah klip manual dari posisi video saat ini"
                >
                  <Plus className="w-3 h-3" /> Manual
                </button>
              </div>

              {/* Full-video coverage map */}
              {coverageStats && project.duration > 0 && (
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[10px] text-[#5E5C56]">
                    <span>
                      Sebaran Klip ({formatTime(coverageStats.minT)} – {formatTime(coverageStats.maxT)})
                    </span>
                    <span className="font-mono text-[#0D7A5F] font-semibold">{coverageStats.spanPct}% video</span>
                  </div>
                  <div className="relative h-2 rounded-full bg-[#EFEDE7] border border-[#E6E4DD] overflow-hidden">
                    {project.clips.map((c) => {
                      const leftPct = (c.start_time / project.duration) * 100;
                      const widthPct = Math.max(
                        1.5,
                        ((c.end_time - c.start_time) / project.duration) * 100
                      );
                      const isCur = c.id === selectedClipId;
                      return (
                        <div
                          key={c.id}
                          style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                          className={`absolute top-0 bottom-0 rounded-full ${
                            isCur ? "bg-[#0D7A5F] z-10" : "bg-[#141413]/45"
                          }`}
                        />
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Quick Sort & Select All */}
              {project.clips.length > 0 && (
                <div className="flex items-center justify-between gap-2 pt-0.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setClipSort((s) => (s === "time" ? "score" : "time"))}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white border border-[#E6E4DD] text-[#141413] hover:bg-[#EFEDE7] transition"
                  >
                    <ArrowUpDown className="w-3 h-3 text-[#5E5C56]" />
                    {clipSort === "time" ? "Urut: Waktu" : "Urut: Skor Terbaik"}
                  </button>
                  <button
                    type="button"
                    onClick={handleSelectAllToggle}
                    className="text-[#5E5C56] hover:text-[#141413] underline-offset-2 hover:underline"
                  >
                    {selectedCount === project.clips.length ? "Batal Pilih" : "Pilih Semua"}
                  </button>
                </div>
              )}
            </div>

            <div className="p-2.5 space-y-2 overflow-y-auto flex-1">
              {project.clips.length === 0 ? (
                <div className="text-center py-12 px-4 space-y-3 text-xs text-[#8C8980]">
                  <Flame className="w-7 h-7 text-[#D4D1C7] mx-auto" />
                  <p className="text-[#141413] font-semibold">Belum ada klip terkurasi</p>
                  <p className="leading-relaxed">
                    {hasTranscript ? (
                      <>
                        Klik <strong className="text-[#141413]">2. Auto-Clip</strong> di atas untuk
                        mengkurasi momen terbaik dari seluruh durasi video.
                      </>
                    ) : (
                      <>
                        Jalankan <strong className="text-[#141413]">1. Transkrip</strong> dulu, lalu
                        klik <strong className="text-[#141413]">2. Auto-Clip</strong>.
                      </>
                    )}
                  </p>
                </div>
              ) : (
                sortedClips.map((c, idx) => {
                  const isSelectedCard = c.id === selectedClipId;
                  const scoreColor =
                    c.viral_score >= 82
                      ? "bg-[#0D7A5F]/10 text-[#0D7A5F] border-[#0D7A5F]/25"
                      : c.viral_score >= 68
                        ? "bg-[#141413]/8 text-[#141413] border-[#141413]/20"
                        : "bg-[#EFEDE7] text-[#5E5C56] border-[#E6E4DD]";

                  return (
                    <div
                      key={c.id}
                      onClick={() => handleSelectClip(c)}
                      className={`rounded-xl border p-2.5 cursor-pointer transition space-y-1.5 ${
                        isSelectedCard
                          ? "bg-[#FAF9F6] border-[#141413] shadow-[0_2px_8px_rgba(20,20,18,0.06)]"
                          : "bg-white border-[#E6E4DD] hover:border-[#B5B1A6]"
                      }`}
                    >
                      <div className="flex items-start gap-2">
                        <input
                          type="checkbox"
                          checked={c.selected}
                          onClick={(e) => e.stopPropagation()}
                          onChange={() => handleToggleSelect(c)}
                          className="mt-0.5 w-3.5 h-3.5 shrink-0"
                          title="Centang untuk Batch Export"
                        />
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center justify-between gap-1">
                            <span className="text-[11px] font-mono text-[#5E5C56]">
                              #{idx + 1} • {formatTime(c.start_time)}–{formatTime(c.end_time)} (
                              {Math.round(c.end_time - c.start_time)}s)
                            </span>
                            <span
                              className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded border text-[10px] font-mono font-bold ${scoreColor}`}
                            >
                              <Flame className="w-2.5 h-2.5" /> {c.viral_score}
                            </span>
                          </div>
                          <h3 className="text-xs font-semibold text-[#141413] line-clamp-2 mt-1 leading-snug">
                            {c.title}
                          </h3>
                          {c.reason && (
                            <p
                              title={c.reason}
                              className="text-[10px] text-[#8C8980] truncate mt-1"
                            >
                              {c.reason}
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center justify-between pt-1.5 border-t border-[#EFEDE7]">
                        <div className="flex items-center gap-1 flex-wrap">
                          <span
                            title={`Layout klip: ${formatLayoutModeLabel(
                              isSelectedCard ? effectiveReframe?.mode : c.reframe.mode
                            )} (${(isSelectedCard ? effectiveReframe?.aspect_ratio : c.reframe.aspect_ratio) || "9:16"})`}
                            className={`px-1.5 py-0.5 rounded text-[9px] font-medium border ${
                              (isSelectedCard ? effectiveReframe?.mode : c.reframe.mode) === "split_screen"
                                ? "bg-amber-50 text-amber-800 border-amber-200"
                                : "bg-[#FAF9F6] text-[#141413] border-[#D4D1C7]"
                            }`}
                          >
                            {formatLayoutModeShort(
                              isSelectedCard ? effectiveReframe?.mode : c.reframe.mode
                            )}
                          </span>
                          {c.category && (
                            <span className="px-1.5 py-0.5 rounded text-[9px] font-medium bg-[#EFEDE7] text-[#5E5C56] border border-[#E6E4DD]">
                              {c.category.split("/")[0].trim()}
                            </span>
                          )}
                          {c.safety_status === "warning" && (
                            <span
                              title={c.safety_notes || "Perlu cek rules campaign"}
                              className="px-1.5 py-0.5 rounded text-[9px] font-medium bg-[#D94032]/10 text-[#B32D22] flex items-center gap-0.5"
                            >
                              <ShieldAlert className="w-2.5 h-2.5" /> Rules
                            </span>
                          )}
                          {c.ext_audio_source !== "none" && (
                            <span className="px-1.5 py-0.5 rounded text-[9px] font-medium bg-[#141413]/8 text-[#141413]">
                              Audio
                            </span>
                          )}
                          {c.editor_config?.enabled && (
                            <span className="px-1.5 py-0.5 rounded text-[9px] font-semibold bg-[#141413] text-white">
                              Pro Edit
                            </span>
                          )}
                          {c.export_status === "done" && (
                            <span className="px-1.5 py-0.5 rounded text-[9px] font-medium bg-[#0D7A5F]/12 text-[#0D7A5F] flex items-center gap-0.5">
                              <CheckCircle2 className="w-2.5 h-2.5" /> 9:16
                            </span>
                          )}
                          {c.export_status === "rendering" && (
                            <span className="px-1.5 py-0.5 rounded text-[9px] font-medium bg-[#0D7A5F]/12 text-[#0D7A5F] flex items-center gap-0.5">
                              <Loader2 className="w-2.5 h-2.5 animate-spin" /> Render
                            </span>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDeleteClip(c.id);
                          }}
                          className="p-1 text-[#8C8980] hover:text-[#D94032] transition"
                          title="Hapus klip"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </aside>

          {/* CENTER COLUMN: Stage (Darkroom Video Player + Audio Peaks + Trim + Render CTA) */}
          <section className="lg:col-span-5 space-y-4">
            <div className="rounded-2xl border border-[#E6E4DD] bg-white overflow-hidden shadow-[0_1px_3px_rgba(20,20,18,0.05)]">
              {/* 16:9 Source Player in Darkroom Frame */}
              <div className="aspect-video bg-[#0E0E0D] relative flex items-center justify-center">
                {project.video_url ? (
                  <video
                    ref={videoRef}
                    src={mediaUrl(project.video_url)}
                    controls
                    onTimeUpdate={handleVideoTimeUpdate}
                    className="w-full h-full"
                  />
                ) : (
                  <div className="text-center space-y-2 text-[#8C8980]">
                    <Loader2 className="w-7 h-7 animate-spin text-white/70 mx-auto" />
                    <p className="text-xs">Sedang memproses video sumber...</p>
                  </div>
                )}
              </div>

              {/* Interactive Audio Spike Timeline */}
              {project.audio_peaks.length > 0 && (
                <div className="px-4 py-2.5 border-t border-[#E6E4DD] bg-[#FAF9F6]">
                  <div className="flex items-center justify-between text-[11px] text-[#5E5C56] mb-1.5">
                    <span>Grafik Reaksi Audio (Klik untuk lompat)</span>
                    <span className="font-mono text-[#141413] font-semibold">{formatTime(currentTime)}</span>
                  </div>
                  <div className="h-9 flex items-end gap-[2px] w-full overflow-hidden rounded-lg bg-white p-1 border border-[#E6E4DD]">
                    {project.audio_peaks.map((pt, i) => {
                      const inClip = activeClip && pt.t >= trimStart && pt.t <= trimEnd;
                      return (
                        <button
                          key={i}
                          type="button"
                          onClick={() => seekTo(pt.t, true)}
                          title={`${formatTime(pt.t)} — Energi ${pt.v}%`}
                          style={{ height: `${Math.max(12, pt.v)}%` }}
                          className={`flex-1 rounded-t-sm transition ${
                            inClip
                              ? "bg-[#0D7A5F]"
                              : pt.v >= 72
                                ? "bg-[#D94032]/75 hover:bg-[#D94032]"
                                : "bg-[#D4D1C7] hover:bg-[#8C8980]"
                          }`}
                        />
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Active Clip Trim & Primary Render Bar */}
              {activeClip ? (
                <div className="p-4 border-t border-[#E6E4DD] space-y-3.5">
                  {/* Title + Playback */}
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={trimTitle}
                      onChange={(e) => setTrimTitle(e.target.value)}
                      className="flex-1 rounded-xl bg-[#F5F4F0] border border-[#E6E4DD] focus:bg-white focus:border-[#141413] px-3 py-2 text-sm font-semibold text-[#141413] focus:outline-none transition"
                      placeholder="Judul klip..."
                    />
                    <button
                      type="button"
                      onClick={() => seekTo(trimStart, true)}
                      className="px-3 py-2 rounded-xl bg-[#F5F4F0] hover:bg-[#EFEDE7] border border-[#E6E4DD] text-xs font-semibold text-[#141413] flex items-center gap-1.5 shrink-0 transition"
                    >
                      <Play className="w-3.5 h-3.5" /> Putar
                    </button>
                    <button
                      type="button"
                      onClick={() => setLoopClip((v) => !v)}
                      className={`p-2 rounded-xl border text-xs transition ${
                        loopClip
                          ? "bg-[#141413] border-[#141413] text-white"
                          : "bg-[#F5F4F0] border-[#E6E4DD] text-[#8C8980] hover:text-[#141413]"
                      }`}
                      title="Loop klip otomatis"
                    >
                      <Repeat className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {/* Trim Start / End */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 items-end">
                    <div>
                      <label className="flex justify-between text-[11px] text-[#5E5C56] mb-1">
                        <span>Mulai</span>
                        <span className="text-[10px] font-mono text-[#8C8980]">mm:dd</span>
                      </label>
                      <input
                        type="text"
                        inputMode="numeric"
                        value={trimStartText}
                        onChange={(e) => {
                          const val = e.target.value;
                          setTrimStartText(val);
                          const parsed = parseTimeInput(val);
                          if (parsed !== null) setTrimStart(Number(parsed.toFixed(2)));
                        }}
                        onBlur={(e) => commitTrimStartInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") commitTrimStartInput(trimStartText);
                        }}
                        placeholder="00:00"
                        className="w-full rounded-xl bg-[#F5F4F0] border border-[#E6E4DD] focus:bg-white focus:border-[#141413] px-2.5 py-1.5 text-xs font-mono text-[#141413] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="flex justify-between text-[11px] text-[#5E5C56] mb-1">
                        <span>Selesai</span>
                        <span className="text-[10px] font-mono text-[#8C8980]">mm:dd</span>
                      </label>
                      <input
                        type="text"
                        inputMode="numeric"
                        value={trimEndText}
                        onChange={(e) => {
                          const val = e.target.value;
                          setTrimEndText(val);
                          const parsed = parseTimeInput(val);
                          if (parsed !== null) setTrimEnd(Number(parsed.toFixed(2)));
                        }}
                        onBlur={(e) => commitTrimEndInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") commitTrimEndInput(trimEndText);
                        }}
                        placeholder="00:30"
                        className="w-full rounded-xl bg-[#F5F4F0] border border-[#E6E4DD] focus:bg-white focus:border-[#141413] px-2.5 py-1.5 text-xs font-mono text-[#141413] focus:outline-none"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        const t = Number(currentTime.toFixed(1));
                        setTrimStart(t);
                        setTrimStartText(formatTime(t));
                      }}
                      className="px-2.5 py-1.5 rounded-xl bg-[#F5F4F0] hover:bg-[#EFEDE7] border border-[#E6E4DD] text-[11px] font-medium text-[#141413] transition"
                    >
                      Set Awal = Now
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const t = Number(currentTime.toFixed(1));
                        setTrimEnd(t);
                        setTrimEndText(formatTime(t));
                      }}
                      className="px-2.5 py-1.5 rounded-xl bg-[#F5F4F0] hover:bg-[#EFEDE7] border border-[#E6E4DD] text-[11px] font-medium text-[#141413] transition"
                    >
                      Set Akhir = Now
                    </button>
                  </div>

                  {/* Render Action Bar */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2.5 border-t border-[#EFEDE7]">
                    <div className="flex items-center gap-2 text-xs text-[#5E5C56]">
                      <span>
                        Durasi:{" "}
                        <strong className="text-[#141413] font-mono">
                          {Math.max(0, trimEnd - trimStart).toFixed(1)}s
                        </strong>
                      </span>
                      {trimSavedBadge && (
                        <span className="text-[11px] text-[#0D7A5F] font-medium flex items-center gap-0.5">
                          <Check className="w-3 h-3" /> Tersimpan
                        </span>
                      )}
                      {activeClipNeedsRerender && (
                        <span className="px-2 py-0.5 rounded-md bg-[#EFEDE7] border border-[#D4D1C7] text-[10px] font-medium text-[#141413] flex items-center gap-1">
                          <AlertCircle className="w-3 h-3" /> Setting berubah
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={handleOpenProEditor}
                        className="px-3 py-2 rounded-xl bg-[#F5F4F0] hover:bg-[#EFEDE7] border border-[#D4D1C7] text-[#141413] text-xs font-semibold flex items-center gap-1.5 transition"
                        title="Edit manual di Timeline (Split, Speed, Zoom, Teks, Warna)"
                      >
                        <Film className="w-3.5 h-3.5" /> Edit Timeline
                      </button>
                      <button
                        type="button"
                        disabled={savingTrim}
                        onClick={handleSaveTrim}
                        className="px-3 py-2 rounded-xl bg-white hover:bg-[#F5F4F0] border border-[#E6E4DD] text-xs font-medium text-[#141413] transition"
                      >
                        {savingTrim ? "Menyimpan..." : "Simpan Trim"}
                      </button>
                      <button
                        type="button"
                        disabled={isBusyStatus}
                        onClick={() => handleRenderSingle(activeClip.id)}
                        className="px-4 py-2 rounded-xl bg-[#0D7A5F] hover:bg-[#0A634D] text-white text-xs font-semibold flex items-center gap-1.5 disabled:opacity-40 transition"
                      >
                        {activeClip.export_status === "rendering" ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Video className="w-3.5 h-3.5" />
                        )}
                        {activeClip.export_url ? "Render Ulang 9:16" : "Render Klip 9:16"}
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="p-6 border-t border-[#E6E4DD] text-center text-xs text-[#8C8980]">
                  Pilih klip di sebelah kiri atau klik <strong className="text-[#141413]">+ Manual</strong> untuk mulai mengedit.
                </div>
              )}
            </div>

            {/* Quick Rendered Status Strip */}
            {activeClip && activeClip.export_url && (
              <div className="rounded-2xl border border-[#0D7A5F]/25 bg-[#0D7A5F]/6 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <CheckCircle2 className="w-4 h-4 text-[#0D7A5F] shrink-0" />
                  <div className="text-xs">
                    <div className="font-semibold text-[#141413]">
                      {activeClipNeedsRerender
                        ? "Hasil lama tersedia (ada perubahan layout belum di-render)"
                        : "Klip 9:16 siap upload!"}
                    </div>
                    <div className="text-[11px] text-[#5E5C56]">
                      Mode aktif:{" "}
                      <strong className="text-[#141413]">
                        {formatLayoutModeLabel(effectiveReframe?.mode)}
                      </strong>
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setRightTab("export")}
                    className="px-3 py-1.5 rounded-lg bg-white hover:bg-[#F5F4F0] border border-[#E6E4DD] text-xs font-medium text-[#141413] transition"
                  >
                    Lihat Preview
                  </button>
                  <a
                    href={`${API_BASE}/api/clips/${activeClip.id}/download`}
                    className="px-3 py-1.5 rounded-lg bg-[#0D7A5F] hover:bg-[#0A634D] text-white text-xs font-semibold flex items-center gap-1 transition"
                  >
                    <Download className="w-3.5 h-3.5" /> MP4
                  </a>
                </div>
              </div>
            )}
          </section>

          {/* RIGHT COLUMN: Clean 5-Tab Studio Inspector */}
          <aside className="lg:col-span-4 rounded-2xl border border-[#E6E4DD] bg-white flex flex-col overflow-hidden lg:h-[calc(100vh-134px)] lg:sticky lg:top-[118px] shadow-[0_1px_2px_rgba(20,20,18,0.04)]">
            <div className="grid grid-cols-5 border-b border-[#E6E4DD] bg-[#FAF9F6] p-1.5 gap-1">
              {(
                [
                  { id: "reframe", label: "Layout", icon: Smartphone },
                  { id: "transcript", label: "Teks", icon: FileText },
                  { id: "audio", label: "Audio", icon: AudioLines },
                  { id: "campaign", label: "Campaign", icon: Coins },
                  { id: "export", label: "Hasil", icon: Download },
                ] as const
              ).map((tab) => {
                const Icon = tab.icon;
                const isActive = rightTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setRightTab(tab.id)}
                    className={`relative py-2 px-1 rounded-xl text-[11px] font-semibold flex flex-col sm:flex-row items-center justify-center gap-1 transition ${
                      isActive
                        ? "bg-[#141413] text-white shadow-sm"
                        : "text-[#5E5C56] hover:text-[#141413] hover:bg-[#EFEDE7]"
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{tab.label}</span>
                    {tab.id === "export" && activeClip?.export_status === "done" && (
                      <span className="w-1.5 h-1.5 rounded-full bg-[#0D7A5F] absolute top-1.5 right-1.5" />
                    )}
                  </button>
                );
              })}
            </div>

            <div className="p-4 overflow-y-auto flex-1">
              {rightTab === "reframe" &&
                (activeClip && effectiveReframe ? (
                  <ReframeStudio
                    projectId={projectId}
                    thumbnailUrl={project.thumbnail_url}
                    watermarkUrl={project.watermark_url}
                    watermarkConfig={project.watermark_config}
                    clip={activeClip}
                    cfg={effectiveReframe}
                    saveState={reframeSaveState}
                    totalClipsCount={project.clips.length}
                    diffLayoutCount={diffLayoutCount}
                    applyScope={reframeScope}
                    onApplyScopeChange={setReframeScope}
                    onChange={handleReframeChange}
                    onSaveNow={handleSaveReframeNow}
                    onAppliedAll={handleAppliedReframeAll}
                    onOpenCampaignTab={() => setRightTab("campaign")}
                  />
                ) : (
                  <div className="text-center py-12 text-xs text-[#8C8980]">
                    Pilih salah satu klip di sebelah kiri untuk mengatur Auto-Reframe 9:16, Subtitle,
                    dan Hook Header.
                  </div>
                ))}

              {rightTab === "transcript" && (
                <TranscriptPanel
                  projectId={projectId}
                  segments={project.transcript}
                  activeClip={activeClip}
                  currentTime={currentTime}
                  onSeek={(t) => seekTo(t, true)}
                  onSegmentUpdated={(segId, text) => {
                    setProject((prev) =>
                      prev
                        ? {
                            ...prev,
                            transcript: prev.transcript.map((s) =>
                              s.id === segId ? { ...s, text } : s
                            ),
                          }
                        : prev
                    );
                  }}
                />
              )}

              {rightTab === "audio" &&
                (activeClip ? (
                  <ExternalAudioPanel
                    clip={activeClip}
                    onUpdated={updateClipInState}
                    onOpenSettings={() => setShowSettings(true)}
                  />
                ) : (
                  <div className="text-center py-12 text-xs text-[#8C8980]">
                    Pilih klip terlebih dahulu untuk menambahkan audio eksternal ElevenLabs / Upload
                    / Backsound.
                  </div>
                ))}

              {rightTab === "campaign" && (
                <CampaignPanel
                  project={project}
                  activeClip={activeClip}
                  onProjectReload={loadProject}
                  onClipUpdated={updateClipInState}
                />
              )}

              {rightTab === "export" &&
                (activeClip ? (
                  <div className="space-y-4">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="font-display text-xs font-bold text-[#141413]">
                        Preview Hasil {effectiveReframe?.aspect_ratio || "9:16"}
                      </h3>
                      <button
                        type="button"
                        disabled={isBusyStatus}
                        onClick={() => handleRenderSingle(activeClip.id)}
                        className="px-3 py-1.5 rounded-xl bg-[#0D7A5F] hover:bg-[#0A634D] text-white text-xs font-semibold flex items-center gap-1.5 disabled:opacity-40 transition"
                      >
                        {activeClip.export_status === "rendering" ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <RefreshCw className="w-3.5 h-3.5" />
                        )}
                        {activeClip.export_url ? "Render Ulang" : "Render Sekarang"}
                      </button>
                    </div>

                    {activeClipNeedsRerender && (
                      <div className="rounded-xl bg-[#FAF9F6] border border-[#D4D1C7] p-3 text-xs text-[#141413] flex items-center justify-between gap-2">
                        <span>
                          Pengaturan Layout/Trim berubah. Klik <strong>Render Ulang</strong> untuk
                          melihat hasil terbaru.
                        </span>
                      </div>
                    )}

                    {activeClip.export_error && (
                      <div className="rounded-xl bg-[#D94032]/8 border border-[#D94032]/25 p-3 text-xs text-[#B32D22]">
                        {activeClip.export_error}
                      </div>
                    )}

                    {activeClip.export_url ? (
                      <div className="space-y-3 flex flex-col items-center">
                        <div
                          className={`rounded-2xl overflow-hidden border-2 border-[#E6E4DD] bg-[#0E0E0D] shadow-lg ${
                            effectiveReframe?.aspect_ratio === "16:9"
                              ? "w-full aspect-video"
                              : effectiveReframe?.aspect_ratio === "1:1"
                                ? "w-[270px] aspect-square"
                                : effectiveReframe?.aspect_ratio === "4:5"
                                  ? "w-[260px] aspect-[4/5]"
                                  : "w-[245px] aspect-[9/16]"
                          }`}
                        >
                          <video
                            key={`${activeClip.export_url}-${activeClip.export_mtime || activeClip.updated_at}`}
                            src={`${mediaUrl(activeClip.export_url)}?v=${activeClip.export_mtime || encodeURIComponent(activeClip.updated_at)}`}
                            controls
                            className="w-full h-full object-contain"
                          />
                        </div>
                        <div className="flex items-center gap-2 w-full">
                          <a
                            href={`${API_BASE}/api/clips/${activeClip.id}/download`}
                            className="flex-1 py-2.5 rounded-xl bg-[#0D7A5F] hover:bg-[#0A634D] text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition"
                          >
                            <Download className="w-4 h-4" /> Download MP4
                          </a>
                          <button
                            type="button"
                            onClick={() => api.openExportsFolder(projectId)}
                            className="px-3 py-2.5 rounded-xl bg-[#F5F4F0] hover:bg-[#EFEDE7] border border-[#E6E4DD] text-[#141413] text-xs font-medium flex items-center gap-1 transition"
                          >
                            <FolderOpen className="w-4 h-4" /> Folder
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="rounded-2xl border border-dashed border-[#D4D1C7] bg-[#FAF9F6] py-12 px-5 text-center space-y-2 text-xs text-[#8C8980]">
                        <Video className="w-8 h-8 text-[#B5B1A6] mx-auto" />
                        <p className="text-[#141413] font-semibold">
                          Klip ini belum di-render ({effectiveReframe?.aspect_ratio || "9:16"})
                        </p>
                        <p className="leading-relaxed">
                          Atur framing di tab <strong className="text-[#141413]">Layout</strong> lalu
                          klik <strong className="text-[#0D7A5F]">Render Sekarang</strong>.
                        </p>
                      </div>
                    )}

                    {activeClip.caption_text && (
                      <div className="rounded-xl border border-[#E6E4DD] bg-[#FAF9F6] p-3 space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] font-semibold text-[#141413]">
                            Caption & Hashtag Siap Posting
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              navigator.clipboard?.writeText(activeClip.caption_text || "");
                              setCopiedCaption(true);
                              setTimeout(() => setCopiedCaption(false), 2000);
                            }}
                            className="px-2 py-1 rounded-lg bg-white hover:bg-[#EFEDE7] border border-[#E6E4DD] text-[11px] font-medium text-[#141413] flex items-center gap-1 transition"
                          >
                            {copiedCaption ? (
                              <Check className="w-3 h-3 text-[#0D7A5F]" />
                            ) : (
                              <Copy className="w-3 h-3" />
                            )}
                            {copiedCaption ? "Tersalin!" : "Copy"}
                          </button>
                        </div>
                        <p className="text-xs text-[#5E5C56] whitespace-pre-line leading-relaxed">
                          {activeClip.caption_text}
                        </p>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="text-center py-12 text-xs text-[#8C8980]">
                    Pilih klip terlebih dahulu.
                  </div>
                ))}
            </div>
          </aside>
        </div>
      )}

      {showBatchConfirm && effectiveReframe && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl bg-white border border-[#E6E4DD] shadow-2xl p-5 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1">
                <h3 className="font-display text-sm font-bold text-[#141413] flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
                  Layout Klip Terpilih Berbeda
                </h3>
                <p className="text-xs text-[#5E5C56] leading-relaxed">
                  Ada <strong className="text-[#141413]">{selectedMismatchedClips.length} dari {selectedCount} klip terpilih</strong>{" "}
                  yang masih memakai layout berbeda dari pengaturan yang sedang aktif (
                  <strong className="text-[#141413]">
                    {effectiveReframe.aspect_ratio || "9:16"} • {formatLayoutModeLabel(effectiveReframe.mode)}
                  </strong>
                  ).
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowBatchConfirm(false)}
                className="p-1 rounded-lg text-[#8C8980] hover:text-[#141413] hover:bg-[#EFEDE7] transition"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="rounded-xl bg-[#FAF9F6] border border-[#E6E4DD] p-3 text-[11px] text-[#5E5C56] space-y-1">
              <div>
                Layout aktif saat ini:{" "}
                <strong className="text-[#141413]">
                  {formatLayoutModeLabel(effectiveReframe.mode)} ({effectiveReframe.aspect_ratio || "9:16"})
                </strong>
              </div>
              <div>
                Layout klip lain:{" "}
                <strong className="text-amber-800">
                  {Array.from(
                    new Set(selectedMismatchedClips.map((c) => formatLayoutModeLabel(c.reframe.mode)))
                  ).join(", ")}
                </strong>
              </div>
              <p className="text-[10px] text-[#8C8980] pt-1">
                Jika disamakan, seluruh klip terpilih akan memakai layout &amp; style aktif (judul
                hook tetap mengikuti judul masing-masing klip).
              </p>
            </div>

            <div className="flex flex-col gap-2">
              <button
                type="button"
                disabled={batchStarting}
                onClick={() => executeBatchRender(true)}
                className="w-full py-2.5 px-3.5 rounded-xl bg-[#0D7A5F] hover:bg-[#0A634D] text-white text-xs font-semibold flex items-center justify-center gap-1.5 disabled:opacity-50 transition"
              >
                {batchStarting ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Layers className="w-3.5 h-3.5" />
                )}
                Samakan Semua ke {formatLayoutModeLabel(effectiveReframe.mode)} &amp; Export ({selectedCount})
              </button>
              <button
                type="button"
                disabled={batchStarting}
                onClick={() => executeBatchRender(false)}
                className="w-full py-2 px-3.5 rounded-xl bg-[#F5F4F0] hover:bg-[#EFEDE7] border border-[#E6E4DD] text-[#141413] text-xs font-medium disabled:opacity-50 transition"
              >
                Export Sesuai Layout Masing-Masing ({selectedCount})
              </button>
            </div>
          </div>
        </div>
      )}

      <SettingsModal open={showSettings} onClose={() => setShowSettings(false)} />
    </div>
  );
}
