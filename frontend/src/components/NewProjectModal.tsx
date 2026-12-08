"use client";

import { useEffect, useState } from "react";
import { Loader2, Tv, Upload, X } from "lucide-react";
import { api } from "@/lib/api";

interface Props {
  open: boolean;
  initialTab?: "youtube" | "upload";
  onClose: () => void;
  onCreated: (projectId: string) => void;
}

export function NewProjectModal({ open, initialTab = "youtube", onClose, onCreated }: Props) {
  const [tab, setTab] = useState<"youtube" | "upload">(initialTab);
  const [url, setUrl] = useState("");
  const [title, setTitle] = useState("");
  const [startTime, setStartTime] = useState("");
  const [endTime, setEndTime] = useState("");
  const [maxHeight, setMaxHeight] = useState(1080);
  const [file, setFile] = useState<File | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (open) {
      setTab(initialTab);
      setError("");
    }
  }, [open, initialTab]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      if (tab === "youtube") {
        if (!url.trim()) throw new Error("Masukkan link YouTube streaming / VOD terlebih dahulu.");
        const res = await api.createYoutubeProject({
          url: url.trim(),
          title: title.trim() || undefined,
          start_time: startTime.trim() || undefined,
          end_time: endTime.trim() || undefined,
          max_height: maxHeight,
        });
        onCreated(res.project_id);
      } else {
        if (!file) throw new Error("Pilih file video lokal terlebih dahulu.");
        const res = await api.createUploadProject(file, title.trim());
        onCreated(res.project_id);
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Gagal membuat project.");
    } finally {
      setLoading(false);
    }
  };

  const fieldCls =
    "w-full rounded-xl bg-[#F5F4F0] border border-[#E6E4DD] focus:bg-white focus:border-[#141413] px-3.5 py-2.5 text-sm text-[#141413] placeholder:text-[#8C8980] focus:outline-none transition";

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#141413]/45 backdrop-blur-sm p-4">
      <div className="w-full max-w-lg rounded-2xl border border-[#E6E4DD] bg-white shadow-[0_24px_64px_-16px_rgba(20,20,18,0.28)] overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#E6E4DD] bg-[#FAF9F6]">
          <div>
            <h2 className="font-display text-base font-bold text-[#141413] tracking-tight">
              Mulai Project Streaming Baru
            </h2>
            <p className="text-xs text-[#5E5C56] mt-0.5">
              Impor VOD YouTube dengan rentang waktu atau upload rekaman PC
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup modal"
            className="p-2 rounded-lg text-[#8C8980] hover:text-[#141413] hover:bg-[#EFEDE7] transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-6 pt-5">
          <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[#EFEDE7] border border-[#E6E4DD]">
            <button
              type="button"
              onClick={() => setTab("youtube")}
              className={`flex items-center justify-center gap-2 py-2 rounded-lg text-xs font-semibold transition ${
                tab === "youtube"
                  ? "bg-white text-[#141413] shadow-[0_1px_2px_rgba(20,20,18,0.08)]"
                  : "text-[#5E5C56] hover:text-[#141413]"
              }`}
            >
              <Tv className="w-4 h-4" /> Link YouTube VOD
            </button>
            <button
              type="button"
              onClick={() => setTab("upload")}
              className={`flex items-center justify-center gap-2 py-2 rounded-lg text-xs font-semibold transition ${
                tab === "upload"
                  ? "bg-white text-[#141413] shadow-[0_1px_2px_rgba(20,20,18,0.08)]"
                  : "text-[#5E5C56] hover:text-[#141413]"
              }`}
            >
              <Upload className="w-4 h-4" /> Upload Video PC
            </button>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {tab === "youtube" ? (
            <>
              <div>
                <label className="block text-xs font-medium text-[#141413] mb-1.5">
                  URL YouTube Stream / Video
                </label>
                <input
                  type="url"
                  required
                  placeholder="https://www.youtube.com/watch?v=..."
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  className={fieldCls}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#5E5C56] mb-1.5">
                  Nama Project <span className="text-[#8C8980]">(Opsional — otomatis judul YouTube)</span>
                </label>
                <input
                  type="text"
                  placeholder="Contoh: Stream Windah Horror Malam Ini"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className={fieldCls}
                />
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs text-[#5E5C56] mb-1.5">Dari (Opsional)</label>
                  <input
                    type="text"
                    placeholder="00:15:00"
                    value={startTime}
                    onChange={(e) => setStartTime(e.target.value)}
                    className="w-full rounded-xl bg-[#F5F4F0] border border-[#E6E4DD] focus:bg-white focus:border-[#141413] px-3 py-2 text-xs font-mono text-[#141413] placeholder:text-[#8C8980] focus:outline-none transition"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#5E5C56] mb-1.5">Sampai (Opsional)</label>
                  <input
                    type="text"
                    placeholder="01:00:00"
                    value={endTime}
                    onChange={(e) => setEndTime(e.target.value)}
                    className="w-full rounded-xl bg-[#F5F4F0] border border-[#E6E4DD] focus:bg-white focus:border-[#141413] px-3 py-2 text-xs font-mono text-[#141413] placeholder:text-[#8C8980] focus:outline-none transition"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#5E5C56] mb-1.5">Resolusi Max</label>
                  <select
                    value={maxHeight}
                    onChange={(e) => setMaxHeight(Number(e.target.value))}
                    className="w-full rounded-xl bg-[#F5F4F0] border border-[#E6E4DD] focus:bg-white focus:border-[#141413] px-3 py-2 text-xs text-[#141413] focus:outline-none transition"
                  >
                    <option value={1080}>1080p HD</option>
                    <option value={720}>720p (Cepat)</option>
                  </select>
                </div>
              </div>
              <p className="rounded-xl bg-[#FAF9F6] border border-[#E6E4DD] px-3.5 py-2.5 text-xs text-[#5E5C56] leading-relaxed">
                Tips: Untuk VOD 4 jam, isi rentang waktu (misal{" "}
                <code className="text-[#141413] font-semibold">00:30:00</code> sampai{" "}
                <code className="text-[#141413] font-semibold">01:30:00</code>) agar download &
                transkripsi jauh lebih cepat.
              </p>
            </>
          ) : (
            <>
              <div>
                <label className="block text-xs font-medium text-[#141413] mb-1.5">
                  Pilih File Video (MP4 / MKV / MOV)
                </label>
                <label className="flex flex-col items-center justify-center gap-2 border border-dashed border-[#D4D1C7] hover:border-[#141413] rounded-2xl p-8 cursor-pointer bg-[#FAF9F6] hover:bg-[#F5F4F0] transition text-center">
                  <div className="w-10 h-10 rounded-xl bg-white border border-[#E6E4DD] flex items-center justify-center text-[#141413]">
                    <Upload className="w-5 h-5" />
                  </div>
                  <span className="text-sm text-[#141413] font-semibold">
                    {file ? file.name : "Klik untuk pilih video dari PC"}
                  </span>
                  <span className="text-xs text-[#8C8980]">
                    {file
                      ? `${(file.size / 1024 / 1024).toFixed(1)} MB`
                      : "Mendukung rekaman OBS / hasil download VOD"}
                  </span>
                  <input
                    type="file"
                    accept="video/*"
                    className="hidden"
                    onChange={(e) => setFile(e.target.files?.[0] || null)}
                  />
                </label>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#5E5C56] mb-1.5">
                  Nama Project (Opsional)
                </label>
                <input
                  type="text"
                  placeholder="Judul project..."
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className={fieldCls}
                />
              </div>
            </>
          )}

          {error && (
            <div className="rounded-xl bg-[#D94032]/8 border border-[#D94032]/25 px-3.5 py-2.5 text-xs text-[#B32D22]">
              {error}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-3 border-t border-[#EFEDE7]">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl text-xs font-medium text-[#5E5C56] hover:text-[#141413] hover:bg-[#EFEDE7] transition"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={loading}
              className="flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-semibold bg-[#141413] text-white hover:bg-[#2A2A27] transition disabled:opacity-50"
            >
              {loading && <Loader2 className="w-4 h-4 animate-spin" />}
              {tab === "youtube" ? "Download & Buka Studio" : "Upload & Buka Studio"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
