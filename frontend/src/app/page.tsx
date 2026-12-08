"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  Film,
  FolderOpen,
  HardDrive,
  Link2,
  Loader2,
  Plus,
  Search,
  Settings,
  SlidersHorizontal,
  Trash2,
  Tv,
  Upload,
} from "lucide-react";
import { api, formatTime, mediaUrl } from "@/lib/api";
import type { ProjectSummary } from "@/lib/types";
import { BrandLogo } from "@/components/BrandLogo";
import { NewProjectModal } from "@/components/NewProjectModal";
import { SettingsModal } from "@/components/SettingsModal";

type SourceFilter = "all" | "youtube" | "upload";

const WORKFLOW_SPEC = [
  { step: "01", label: "Ingest VOD", detail: "YouTube penuh, rentang jam, atau OBS" },
  { step: "02", label: "Whisper GPU", detail: "Transkrip per kata & export SRT" },
  { step: "03", label: "Voiceover Mix", detail: "ElevenLabs / TTS + auto-ducking" },
  { step: "04", label: "Reframe 9:16", detail: "Split-screen Facecam & batch render" },
];

export default function DashboardPage() {
  const router = useRouter();
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [backendError, setBackendError] = useState("");
  const [showNew, setShowNew] = useState(false);
  const [newInitialTab, setNewInitialTab] = useState<"youtube" | "upload">("youtube");
  const [showSettings, setShowSettings] = useState(false);

  // Workspace filter & search
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>("all");
  const [searchQuery, setSearchQuery] = useState("");

  // Functional quick-ingest YouTube URL bar right on the dashboard
  const [quickUrl, setQuickUrl] = useState("");
  const [quickBusy, setQuickBusy] = useState(false);
  const [quickError, setQuickError] = useState("");

  const loadData = useCallback(async () => {
    try {
      const projs = await api.listProjects();
      setProjects(projs);
      setBackendError("");
    } catch {
      setBackendError(
        "Tidak dapat terhubung ke backend ClipForge (http://127.0.0.1:8000). Pastikan server backend sedang berjalan."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const openNewProject = (tab: "youtube" | "upload" = "youtube") => {
    setNewInitialTab(tab);
    setShowNew(true);
  };

  const handleQuickIngest = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = quickUrl.trim();
    if (!trimmed) {
      openNewProject("youtube");
      return;
    }
    setQuickBusy(true);
    setQuickError("");
    try {
      const res = await api.createYoutubeProject({ url: trimmed, max_height: 1080 });
      setQuickUrl("");
      router.push(`/projects/${res.project_id}`);
    } catch (err: unknown) {
      setQuickError(
        err instanceof Error ? err.message : "Gagal memproses link YouTube. Coba lewat Opsi Lanjutan."
      );
    } finally {
      setQuickBusy(false);
    }
  };

  const handleDelete = async (e: React.MouseEvent, id: string, title: string) => {
    e.preventDefault();
    e.stopPropagation();
    if (!confirm(`Hapus project "${title}" beserta semua klipnya?`)) return;
    await api.deleteProject(id);
    setProjects((p) => p.filter((x) => x.id !== id));
  };

  const summaryStats = useMemo(() => {
    const totalClips = projects.reduce((acc, p) => acc + (p.clip_count ?? 0), 0);
    const totalExported = projects.reduce((acc, p) => acc + (p.exported_count ?? 0), 0);
    const ytCount = projects.filter((p) => p.source_type === "youtube").length;
    const uploadCount = projects.filter((p) => p.source_type !== "youtube").length;
    return { totalClips, totalExported, ytCount, uploadCount };
  }, [projects]);

  const filteredProjects = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return projects.filter((p) => {
      if (sourceFilter === "youtube" && p.source_type !== "youtube") return false;
      if (sourceFilter === "upload" && p.source_type === "youtube") return false;
      if (q) {
        const hay = `${p.title} ${p.channel_name || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [projects, sourceFilter, searchQuery]);

  return (
    <div className="min-h-screen bg-[#F5F4F0] text-[#141413] flex flex-col lg:flex-row">
      {/* LEFT STUDIO SIDEBAR */}
      <aside className="lg:w-[244px] shrink-0 bg-[#FFFFFF] border-b lg:border-b-0 lg:border-r border-[#E6E4DD] flex flex-col lg:sticky lg:top-0 lg:h-screen">
        {/* Brand Header */}
        <div className="h-16 px-5 border-b border-[#E6E4DD] flex items-center justify-between">
          <Link href="/" className="hover:opacity-85 transition">
            <BrandLogo />
          </Link>

          <button
            type="button"
            onClick={() => openNewProject("youtube")}
            className="lg:hidden inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#141413] text-white text-xs font-semibold"
          >
            <Plus className="w-3.5 h-3.5" /> Baru
          </button>
        </div>

        {/* Primary Sidebar Action + Navigation */}
        <div className="p-4 space-y-6 flex-1">
          <button
            type="button"
            onClick={() => openNewProject("youtube")}
            className="hidden lg:flex w-full items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#141413] hover:bg-[#2A2A27] text-white text-xs font-semibold transition shadow-[0_1px_2px_rgba(20,20,18,0.12)]"
          >
            <Plus className="w-4 h-4 stroke-[2.2]" />
            <span>Project Stream Baru</span>
          </button>

          <nav className="flex lg:flex-col gap-1 overflow-x-auto lg:overflow-visible">
            <div className="hidden lg:block px-2.5 pb-1.5 text-[10px] font-mono font-medium uppercase tracking-[0.12em] text-[#8C8980]">
              Library
            </div>
            {(
              [
                { id: "all", label: "Semua Project", icon: FolderOpen, count: projects.length },
                { id: "youtube", label: "YouTube VOD", icon: Tv, count: summaryStats.ytCount },
                { id: "upload", label: "Upload Lokal", icon: HardDrive, count: summaryStats.uploadCount },
              ] as const
            ).map((item) => {
              const Icon = item.icon;
              const active = sourceFilter === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setSourceFilter(item.id)}
                  className={`shrink-0 flex items-center justify-between gap-2.5 px-3 py-2 rounded-lg text-xs font-medium transition ${
                    active
                      ? "bg-[#EFEDE7] text-[#141413] font-semibold"
                      : "text-[#5E5C56] hover:bg-[#F5F4F0] hover:text-[#141413]"
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <Icon className={`w-4 h-4 ${active ? "text-[#141413]" : "text-[#8C8980]"}`} />
                    {item.label}
                  </span>
                  <span className="font-mono text-[11px] text-[#8C8980]">{item.count}</span>
                </button>
              );
            })}

            <div className="hidden lg:block pt-5 px-2.5 pb-1.5 text-[10px] font-mono font-medium uppercase tracking-[0.12em] text-[#8C8980]">
              Konfigurasi
            </div>
            <button
              type="button"
              onClick={() => setShowSettings(true)}
              className="shrink-0 flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium text-[#5E5C56] hover:bg-[#F5F4F0] hover:text-[#141413] transition"
            >
              <Settings className="w-4 h-4 text-[#8C8980]" />
              <span>Pengaturan Studio</span>
            </button>
          </nav>
        </div>
      </aside>

      {/* MAIN WORKSPACE */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Utility Bar — aligned symmetrically with content container */}
        <header className="h-16 border-b border-[#E6E4DD] bg-[#F5F4F0]/90 backdrop-blur-md sticky top-0 z-20 flex items-center">
          <div className="max-w-[1120px] mx-auto w-full px-6 lg:px-10 flex items-center justify-between gap-4">
            <div className="flex items-center gap-4 min-w-0">
              <h1 className="font-display text-base font-bold tracking-tight text-[#141413]">
                Workspace
              </h1>
              <div className="hidden sm:flex items-center gap-2 text-xs text-[#5E5C56] border-l border-[#D4D1C7] pl-4 font-mono">
                <span>{projects.length} project</span>
                <span className="text-[#C5C2B8]">/</span>
                <span>{summaryStats.totalClips} klip</span>
                <span className="text-[#C5C2B8]">/</span>
                <span className="text-[#0D7A5F] font-medium">
                  {summaryStats.totalExported} siap upload
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <div className="relative hidden md:block w-64">
                <Search className="w-3.5 h-3.5 text-[#8C8980] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Cari project atau channel..."
                  className="w-full rounded-lg bg-white border border-[#E6E4DD] pl-8 pr-3 py-1.5 text-xs text-[#141413] placeholder:text-[#8C8980] focus:outline-none focus:border-[#141413] transition"
                />
              </div>

              <button
                type="button"
                onClick={() => setShowSettings(true)}
                aria-label="Pengaturan"
                className="p-2 rounded-lg bg-white border border-[#E6E4DD] hover:border-[#D4D1C7] text-[#5E5C56] hover:text-[#141413] transition"
                title="Pengaturan"
              >
                <Settings className="w-4 h-4" />
              </button>
            </div>
          </div>
        </header>

        {/* Centered & Symmetrical Main Container */}
        <main className="flex-1 max-w-[1120px] mx-auto w-full px-6 lg:px-10 py-8 lg:py-10 space-y-9">
          {/* DIRECT FUNCTIONAL QUICK-INGEST WORKBENCH */}
          <section className="rounded-2xl bg-white border border-[#E6E4DD] shadow-[0_1px_3px_rgba(20,20,18,0.04)] overflow-hidden">
            <div className="p-7 lg:p-9 space-y-6">
              <div className="space-y-2.5 max-w-3xl">
                <div className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#0D7A5F] font-medium">
                  Auto Streamer Clipper — 100% Lokal di GPU
                </div>
                <h2 className="font-display text-2xl sm:text-[32px] font-bold tracking-[-0.025em] leading-[1.15] text-[#141413]">
                  Potong streaming panjang jadi puluhan klip vertikal siap upload.
                </h2>
                <p className="text-sm text-[#5E5C56] leading-relaxed max-w-2xl">
                  Tempel link YouTube VOD di bawah untuk langsung memproses, atau upload rekaman OBS
                  lokal. Transkripsi, deteksi momen hype, voiceover auto-ducking, dan render 9:16
                  berjalan sepenuhnya di PC kamu.
                </p>
              </div>

              {/* Live Functional Ingest Input Bar */}
              <form onSubmit={handleQuickIngest} className="space-y-3">
                <div className="flex flex-col sm:flex-row gap-2.5">
                  <div className="relative flex-1">
                    <Link2 className="w-4 h-4 text-[#8C8980] absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="url"
                      value={quickUrl}
                      onChange={(e) => {
                        setQuickUrl(e.target.value);
                        if (quickError) setQuickError("");
                      }}
                      placeholder="https://www.youtube.com/watch?v=... (Tempel link VOD streamer)"
                      className="w-full rounded-xl bg-[#F5F4F0] border border-[#E6E4DD] focus:bg-white focus:border-[#141413] pl-10 pr-4 py-3 text-sm text-[#141413] placeholder:text-[#8C8980] focus:outline-none transition"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={quickBusy}
                    className="shrink-0 inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl bg-[#141413] hover:bg-[#2A2A27] text-white font-semibold text-sm transition disabled:opacity-50"
                  >
                    {quickBusy ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <ArrowRight className="w-4 h-4" />
                    )}
                    <span>{quickBusy ? "Memproses..." : "Buat Project"}</span>
                  </button>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => openNewProject("upload")}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#F5F4F0] hover:bg-[#EFEDE7] border border-[#E6E4DD] text-xs font-medium text-[#141413] transition"
                    >
                      <Upload className="w-3.5 h-3.5 text-[#5E5C56]" />
                      Upload Video dari PC
                    </button>
                    <button
                      type="button"
                      onClick={() => openNewProject("youtube")}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white hover:bg-[#F5F4F0] border border-[#E6E4DD] text-xs font-medium text-[#5E5C56] hover:text-[#141413] transition"
                    >
                      <SlidersHorizontal className="w-3.5 h-3.5" />
                      Opsi Rentang Jam & Resolusi
                    </button>
                  </div>

                  <span className="text-[11px] font-mono text-[#8C8980]">
                    MP4 · MKV · MOV · YouTube Live/VOD
                  </span>
                </div>

                {quickError && (
                  <div className="rounded-lg bg-[#D94032]/8 border border-[#D94032]/25 px-3.5 py-2 text-xs text-[#B32D22]">
                    {quickError}
                  </div>
                )}
              </form>
            </div>

            {/* Clean Architectural 4-Stage Pipeline Footer */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 border-t border-[#E6E4DD] bg-[#FAF9F6] divide-y sm:divide-y-0 sm:divide-x divide-[#E6E4DD]">
              {WORKFLOW_SPEC.map((item) => (
                <div key={item.step} className="px-5 py-4 flex items-start gap-3">
                  <span className="font-mono text-[11px] font-semibold text-[#0D7A5F] mt-0.5 shrink-0">
                    {item.step}
                  </span>
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-[#141413]">{item.label}</div>
                    <div className="text-[11px] text-[#5E5C56] leading-snug mt-0.5">
                      {item.detail}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </section>

          {backendError && (
            <div className="rounded-xl border border-[#D94032]/30 bg-[#D94032]/6 px-4 py-3 text-sm text-[#A8271C] flex items-center justify-between gap-3">
              <span>{backendError}</span>
              <button
                type="button"
                onClick={loadData}
                className="shrink-0 px-3 py-1.5 rounded-lg bg-white border border-[#D94032]/30 text-xs font-semibold text-[#A8271C] hover:bg-[#D94032]/10 transition"
              >
                Coba Lagi
              </button>
            </div>
          )}

          {/* PROJECTS LIBRARY */}
          <section className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <h2 className="font-display text-lg font-bold tracking-tight text-[#141413]">
                  Daftar Project
                </h2>
                <span className="px-2 py-0.5 rounded-md bg-[#EFEDE7] text-[11px] font-mono text-[#5E5C56]">
                  {filteredProjects.length}
                </span>
              </div>

              <div className="flex items-center gap-1 p-0.5 rounded-lg bg-[#EFEDE7] border border-[#E6E4DD] text-xs">
                {(
                  [
                    { id: "all", label: "Semua" },
                    { id: "youtube", label: "YouTube" },
                    { id: "upload", label: "Lokal" },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setSourceFilter(tab.id)}
                    className={`px-3 py-1 rounded-md text-xs font-medium transition ${
                      sourceFilter === tab.id
                        ? "bg-white text-[#141413] shadow-[0_1px_2px_rgba(20,20,18,0.06)]"
                        : "text-[#5E5C56] hover:text-[#141413]"
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            {loading ? (
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
                {[1, 2, 3].map((n) => (
                  <div
                    key={n}
                    className="h-64 rounded-2xl bg-white border border-[#E6E4DD] animate-pulse"
                  />
                ))}
              </div>
            ) : filteredProjects.length === 0 ? (
              <div className="rounded-2xl bg-white border border-[#E6E4DD] px-7 py-10 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-6 shadow-[0_1px_2px_rgba(20,20,18,0.03)]">
                <div className="flex items-center gap-4">
                  <div className="w-11 h-11 rounded-xl bg-[#F5F4F0] border border-[#E6E4DD] flex items-center justify-center shrink-0">
                    <Film className="w-5 h-5 text-[#5E5C56]" />
                  </div>
                  <div className="space-y-1">
                    <h3 className="font-display text-sm sm:text-base font-bold text-[#141413]">
                      {projects.length === 0
                        ? "Belum ada project di workspace"
                        : "Tidak ada project yang cocok dengan filter"}
                    </h3>
                    <p className="text-xs sm:text-sm text-[#5E5C56] max-w-lg leading-relaxed">
                      {projects.length === 0
                        ? "Tempel link YouTube di kolom atas atau upload file rekaman video lokal untuk membuka Studio Editor."
                        : "Coba ubah kata kunci pencarian atau pilih tab Semua untuk melihat seluruh project."}
                    </p>
                  </div>
                </div>

                {projects.length === 0 ? (
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => openNewProject("youtube")}
                      className="px-4 py-2.5 rounded-xl bg-[#141413] hover:bg-[#2A2A27] text-white text-xs font-semibold transition"
                    >
                      + Stream Baru
                    </button>
                    <button
                      type="button"
                      onClick={() => openNewProject("upload")}
                      className="px-4 py-2.5 rounded-xl bg-[#F5F4F0] hover:bg-[#EFEDE7] border border-[#E6E4DD] text-[#141413] text-xs font-medium transition"
                    >
                      Upload PC
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setSourceFilter("all");
                      setSearchQuery("");
                    }}
                    className="px-3.5 py-2 rounded-xl bg-[#F5F4F0] border border-[#E6E4DD] text-xs font-medium text-[#141413] hover:bg-[#EFEDE7] transition"
                  >
                    Reset Filter
                  </button>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                {filteredProjects.map((p) => (
                  <Link
                    key={p.id}
                    href={`/projects/${p.id}`}
                    className="group rounded-2xl border border-[#E6E4DD] bg-white hover:border-[#141413]/40 overflow-hidden transition flex flex-col shadow-[0_1px_2px_rgba(20,20,18,0.04)] hover:shadow-[0_10px_28px_-14px_rgba(20,20,18,0.18)]"
                  >
                    <div className="relative aspect-video bg-[#141413] overflow-hidden">
                      {p.thumbnail_url ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={mediaUrl(p.thumbnail_url)}
                          alt={p.title}
                          className="w-full h-full object-cover group-hover:scale-[1.02] transition duration-300"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center text-[#5E5C56]">
                          <Film className="w-9 h-9" />
                        </div>
                      )}
                      <div className="absolute top-2.5 left-2.5 flex items-center gap-1.5">
                        <span className="px-2 py-0.5 rounded-md text-[10px] font-mono font-medium bg-white/95 text-[#141413] shadow-sm">
                          {p.source_type === "youtube" ? "YouTube" : "Lokal"}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-md text-[10px] font-mono font-medium shadow-sm ${
                            p.status === "ready"
                              ? "bg-[#0D7A5F] text-white"
                              : p.status === "error"
                                ? "bg-[#D94032] text-white"
                                : "bg-[#141413]/85 text-white"
                          }`}
                        >
                          {p.status}
                        </span>
                      </div>
                      {p.duration > 0 && (
                        <span className="absolute bottom-2 right-2 px-2 py-0.5 rounded-md bg-[#141413]/85 text-[11px] font-mono text-white">
                          {formatTime(p.duration)}
                        </span>
                      )}
                    </div>

                    <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                      <div className="space-y-0.5">
                        <h3 className="font-display font-semibold text-sm text-[#141413] line-clamp-2 group-hover:text-[#0D7A5F] transition">
                          {p.title}
                        </h3>
                        {p.channel_name && (
                          <p className="text-xs text-[#8C8980]">{p.channel_name}</p>
                        )}
                      </div>

                      <div className="flex items-center justify-between pt-3 border-t border-[#EFEDE7] text-xs">
                        <div className="flex items-center gap-3 font-mono text-[11px]">
                          <span className="text-[#5E5C56]">{p.clip_count ?? 0} klip</span>
                          <span className="text-[#0D7A5F] font-medium">
                            {p.exported_count ?? 0} siap upload
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={(e) => handleDelete(e, p.id, p.title)}
                          aria-label={`Hapus project ${p.title}`}
                          className="p-1.5 rounded-lg text-[#8C8980] hover:text-[#D94032] hover:bg-[#D94032]/8 transition"
                          title="Hapus project"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </section>
        </main>
      </div>

      <NewProjectModal
        open={showNew}
        initialTab={newInitialTab}
        onClose={() => setShowNew(false)}
        onCreated={(id) => {
          setShowNew(false);
          router.push(`/projects/${id}`);
        }}
      />
      <SettingsModal open={showSettings} onClose={() => setShowSettings(false)} />
    </div>
  );
}
