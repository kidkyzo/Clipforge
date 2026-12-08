import type {
  ClipItem,
  EditorTimelineConfig,
  JobInfo,
  ProjectDetail,
  ProjectSummary,
  ReframeConfig,
  ReframePreset,
  SystemInfo,
  VoiceOption,
  WatermarkConfig,
} from "./types";

export const API_BASE =
  process.env.NEXT_PUBLIC_API_URL?.replace(/\/$/, "") || "http://127.0.0.1:8000";

export function mediaUrl(path: string | null | undefined): string {
  if (!path) return "";
  if (path.startsWith("http")) return path;
  return `${API_BASE}${path}`;
}

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    cache: "no-store",
  });
  if (!res.ok) {
    let msg = `HTTP ${res.status}`;
    try {
      const data = await res.json();
      msg = data.detail || data.message || msg;
    } catch {
      // ignore
    }
    throw new Error(msg);
  }
  return res.json();
}

export const api = {
  // System & Settings
  getSystemInfo: () => req<SystemInfo>("/api/settings/system"),
  getSettings: () => req<Record<string, string>>("/api/settings"),
  saveSettings: (settings: Record<string, string>) =>
    req<Record<string, string>>("/api/settings", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ settings }),
    }),
  getEdgeVoices: () => req<VoiceOption[]>("/api/settings/voices/edge"),
  getElevenLabsVoices: () =>
    req<{ configured: boolean; voices: VoiceOption[] }>("/api/settings/voices/elevenlabs"),

  // Projects
  listProjects: () => req<ProjectSummary[]>("/api/projects"),
  getProject: (id: string) => req<ProjectDetail>(`/api/projects/${id}`),
  deleteProject: (id: string) => req<{ ok: boolean }>(`/api/projects/${id}`, { method: "DELETE" }),
  createYoutubeProject: (payload: {
    url: string;
    title?: string;
    start_time?: string;
    end_time?: string;
    max_height?: number;
  }) =>
    req<{ project_id: string; job: JobInfo }>("/api/projects/youtube", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),
  createUploadProject: (file: File, title: string) => {
    const fd = new FormData();
    fd.append("file", file);
    fd.append("title", title);
    return req<{ project_id: string; job: JobInfo }>("/api/projects/upload", {
      method: "POST",
      body: fd,
    });
  },
  retryDownload: (projectId: string) =>
    req<{ project_id: string; job: JobInfo }>(`/api/projects/${projectId}/retry-download`, {
      method: "POST",
    }),
  startTranscribe: (projectId: string, model_size?: string, language?: string) =>
    req<{ job: JobInfo }>(`/api/projects/${projectId}/transcribe`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model_size, language }),
    }),
  startAnalyze: (
    projectId: string,
    payload: {
      max_clips: number;
      min_duration: number;
      max_duration: number;
      market_style?: "auto" | "comedy" | "story" | "gaming";
      focus_keywords?: string;
      use_llm: boolean;
    }
  ) =>
    req<{ job: JobInfo }>(`/api/projects/${projectId}/analyze`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),
  updateTranscriptSegment: (projectId: string, segmentId: number, text: string) =>
    req<{ ok: boolean }>(`/api/projects/${projectId}/transcript/${segmentId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text }),
    }),
  applyReframeAll: (projectId: string, config: ReframeConfig, sourceClipId?: string) => {
    const qs = sourceClipId ? `?source_clip_id=${encodeURIComponent(sourceClipId)}` : "";
    return req<{ ok: boolean }>(`/api/projects/${projectId}/apply-reframe-all${qs}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(config),
    });
  },
  updateCampaign: (
    projectId: string,
    payload: {
      campaign_name?: string;
      campaign_hashtags?: string;
      campaign_brief?: string;
      campaign_cpm?: number;
      campaign_min_views?: number;
      campaign_payout_mode?: "per_video" | "akumulasi";
      watermark_config?: WatermarkConfig;
    }
  ) =>
    req<ProjectSummary>(`/api/projects/${projectId}/campaign`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),
  uploadWatermark: (projectId: string, file: File) => {
    const fd = new FormData();
    fd.append("file", file);
    return req<ProjectSummary>(`/api/projects/${projectId}/watermark`, {
      method: "POST",
      body: fd,
    });
  },
  deleteWatermark: (projectId: string) =>
    req<ProjectSummary>(`/api/projects/${projectId}/watermark`, { method: "DELETE" }),
  getProjectJobs: (projectId: string) => req<JobInfo[]>(`/api/projects/${projectId}/jobs`),

  // Clips
  createClip: (
    projectId: string,
    payload: { title: string; start_time: number; end_time: number; reason?: string; reframe?: ReframeConfig }
  ) =>
    req<ClipItem>(`/api/clips/project/${projectId}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),
  updateClip: (clipId: string, payload: Partial<ClipItem>) =>
    req<ClipItem>(`/api/clips/${clipId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),
  deleteClip: (clipId: string) => req<{ ok: boolean }>(`/api/clips/${clipId}`, { method: "DELETE" }),
  uploadExternalAudio: (clipId: string, file: File) => {
    const fd = new FormData();
    fd.append("file", file);
    return req<ClipItem & { ext_audio_duration?: number }>(`/api/clips/${clipId}/external-audio/upload`, {
      method: "POST",
      body: fd,
    });
  },
  generateTTS: (
    clipId: string,
    payload: {
      provider: "edge_tts" | "elevenlabs";
      text: string;
      voice_id?: string;
      rate?: string;
      stability?: number;
      similarity_boost?: number;
    }
  ) =>
    req<ClipItem & { ext_audio_duration?: number }>(`/api/clips/${clipId}/external-audio/tts`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),
  clearExternalAudio: (clipId: string) =>
    req<ClipItem>(`/api/clips/${clipId}/external-audio`, { method: "DELETE" }),
  uploadBgm: (clipId: string, file: File) => {
    const fd = new FormData();
    fd.append("file", file);
    return req<ClipItem>(`/api/clips/${clipId}/bgm/upload`, {
      method: "POST",
      body: fd,
    });
  },
  clearBgm: (clipId: string) =>
    req<ClipItem>(`/api/clips/${clipId}/bgm`, { method: "DELETE" }),
  renderClip: (
    clipId: string,
    payload?: {
      title?: string;
      start_time?: number;
      end_time?: number;
      reframe?: ReframeConfig;
      editor_config?: EditorTimelineConfig;
    }
  ) =>
    req<{ job: JobInfo }>(`/api/clips/${clipId}/render`, {
      method: "POST",
      headers: payload ? { "Content-Type": "application/json" } : undefined,
      body: payload ? JSON.stringify(payload) : undefined,
    }),
  batchRender: (
    projectId: string,
    clipIds?: string[],
    options?: { applyReframe?: ReframeConfig; sourceClipId?: string }
  ) =>
    req<{ job: JobInfo; count: number }>(`/api/clips/project/${projectId}/batch-render`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        clip_ids: clipIds || null,
        apply_reframe: options?.applyReframe || null,
        source_clip_id: options?.sourceClipId || null,
      }),
    }),
  openExportsFolder: (projectId: string) =>
    req<{ path: string }>(`/api/clips/project/${projectId}/open-exports`, { method: "POST" }),

  // Presets
  listPresets: () => req<ReframePreset[]>("/api/presets"),
  createPreset: (name: string, config: ReframeConfig) =>
    req<ReframePreset>("/api/presets", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, config }),
    }),
  deletePreset: (id: string) => req<{ ok: boolean }>(`/api/presets/${id}`, { method: "DELETE" }),
};

export function formatTime(sec: number): string {
  const s = Math.max(0, sec || 0);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = Math.floor(s % 60);
  if (h > 0) {
    return `${h}:${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`;
  }
  return `${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`;
}

export function parseTimeInput(raw: string): number | null {
  const cleaned = raw.trim().replace(",", ".");
  if (!cleaned) return null;
  const parts = cleaned.split(":");
  if (parts.length === 2) {
    const mins = Number(parts[0]);
    const secs = Number(parts[1]);
    if (!Number.isFinite(mins) || !Number.isFinite(secs) || mins < 0 || secs < 0) return null;
    return mins * 60 + secs;
  }
  if (parts.length === 3) {
    const hrs = Number(parts[0]);
    const mins = Number(parts[1]);
    const secs = Number(parts[2]);
    if (
      !Number.isFinite(hrs) ||
      !Number.isFinite(mins) ||
      !Number.isFinite(secs) ||
      hrs < 0 ||
      mins < 0 ||
      secs < 0
    ) {
      return null;
    }
    return hrs * 3600 + mins * 60 + secs;
  }
  const plain = Number(cleaned);
  if (Number.isFinite(plain) && plain >= 0) return plain * 60; // plain number treated as minutes
  return null;
}
