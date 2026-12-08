"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, Cpu, KeyRound, Save, Sparkles, Volume2, X } from "lucide-react";
import { api } from "@/lib/api";
import type { SystemInfo, VoiceOption } from "@/lib/types";

interface Props {
  open: boolean;
  onClose: () => void;
}

export function SettingsModal({ open, onClose }: Props) {
  const [settings, setSettings] = useState<Record<string, string>>({});
  const [sysInfo, setSysInfo] = useState<SystemInfo | null>(null);
  const [edgeVoices, setEdgeVoices] = useState<VoiceOption[]>([]);
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState("");

  useEffect(() => {
    if (!open) return;
    api.getSettings().then(setSettings).catch(() => {});
    api.getSystemInfo().then(setSysInfo).catch(() => {});
    api.getEdgeVoices().then(setEdgeVoices).catch(() => {});
  }, [open]);

  if (!open) return null;

  const setField = (key: string, val: string) =>
    setSettings((prev) => ({ ...prev, [key]: val }));

  const handleSave = async () => {
    setSaving(true);
    setSavedMsg("");
    try {
      const updated = await api.saveSettings(settings);
      setSettings(updated);
      setSavedMsg("Pengaturan tersimpan!");
      setTimeout(() => setSavedMsg(""), 2500);
    } finally {
      setSaving(false);
    }
  };

  const inputCls =
    "w-full rounded-xl bg-[#F5F4F0] border border-[#E6E4DD] focus:bg-white focus:border-[#141413] px-3 py-2 text-xs sm:text-sm text-[#141413] placeholder:text-[#8C8980] focus:outline-none transition";

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#141413]/45 backdrop-blur-sm p-4">
      <div className="w-full max-w-2xl rounded-2xl border border-[#E6E4DD] bg-white shadow-[0_24px_64px_-16px_rgba(20,20,18,0.28)] overflow-hidden flex flex-col max-h-[90vh]">
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#E6E4DD] bg-[#FAF9F6]">
          <div>
            <h2 className="font-display text-base font-bold text-[#141413] tracking-tight">
              Pengaturan ClipForge Studio
            </h2>
            <p className="text-xs text-[#5E5C56] mt-0.5">
              Konfigurasi GPU lokal, Video-to-Text (Whisper), External Audio, & Auto-Clipper
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup pengaturan"
            className="p-2 rounded-lg text-[#8C8980] hover:text-[#141413] hover:bg-[#EFEDE7] transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto space-y-6">
          {/* System Status */}
          {sysInfo && (
            <div className="rounded-xl border border-[#E6E4DD] bg-[#FAF9F6] p-4 flex flex-wrap gap-3 items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-white border border-[#E6E4DD] flex items-center justify-center text-[#0D7A5F]">
                  <Cpu className="w-5 h-5" />
                </div>
                <div>
                  <div className="font-display text-sm font-bold text-[#141413]">
                    {sysInfo.gpu_name || "CPU Mode"}
                  </div>
                  <div className="text-xs text-[#5E5C56] font-mono mt-0.5">
                    CUDA: {sysInfo.cuda_available ? "Aktif" : "CPU"} • NVENC:{" "}
                    {sysInfo.nvenc_available ? "Aktif" : "CPU"} • yt-dlp:{" "}
                    {sysInfo.ytdlp_available ? "Siap" : "Tidak Ditemukan"}
                  </div>
                </div>
              </div>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium bg-[#0D7A5F]/10 text-[#0D7A5F] border border-[#0D7A5F]/20">
                <CheckCircle2 className="w-3.5 h-3.5" />
                100% Lokal Siap Pakai
              </span>
            </div>
          )}

          {/* Video-to-Text Whisper */}
          <div className="space-y-3.5">
            <h3 className="font-display text-sm font-bold text-[#141413] flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[#0D7A5F]" /> Video-to-Text (Whisper GPU) & Render
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-xs text-[#5E5C56] mb-1.5">Model Whisper</label>
                <select
                  value={settings.whisper_model || "small"}
                  onChange={(e) => setField("whisper_model", e.target.value)}
                  className={inputCls}
                >
                  <option value="tiny">tiny (Paling cepat, akurasi dasar)</option>
                  <option value="base">base (Cepat)</option>
                  <option value="small">small (Seimbang — Rekomendasi)</option>
                  <option value="medium">medium (Akurasi tinggi)</option>
                  <option value="large-v3-turbo">large-v3-turbo (Terbaik di RTX)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs text-[#5E5C56] mb-1.5">Bahasa Default</label>
                <select
                  value={settings.whisper_language || "auto"}
                  onChange={(e) => setField("whisper_language", e.target.value)}
                  className={inputCls}
                >
                  <option value="auto">Auto Deteksi</option>
                  <option value="id">Bahasa Indonesia</option>
                  <option value="en">English</option>
                </select>
              </div>
            </div>

            <div className="flex flex-wrap gap-6 pt-1">
              <label className="flex items-center gap-2.5 text-xs sm:text-sm text-[#141413] cursor-pointer">
                <input
                  type="checkbox"
                  checked={(settings.use_gpu || "true") === "true"}
                  onChange={(e) => setField("use_gpu", e.target.checked ? "true" : "false")}
                  className="w-4 h-4 rounded"
                />
                Gunakan GPU CUDA untuk Transkripsi
              </label>
              <label className="flex items-center gap-2.5 text-xs sm:text-sm text-[#141413] cursor-pointer">
                <input
                  type="checkbox"
                  checked={(settings.use_nvenc || "true") === "true"}
                  onChange={(e) => setField("use_nvenc", e.target.checked ? "true" : "false")}
                  className="w-4 h-4 rounded"
                />
                Gunakan GPU NVENC untuk Render Video
              </label>
            </div>

            <div className="pt-1">
              <label className="block text-xs text-[#5E5C56] mb-1.5">
                YouTube Cookies Browser (Opsional — aktifkan jika YouTube sering 403 / age-restricted)
              </label>
              <select
                value={settings.ytdlp_cookies_browser || "none"}
                onChange={(e) => setField("ytdlp_cookies_browser", e.target.value)}
                className={inputCls}
              >
                <option value="none">Tanpa Cookies (Default)</option>
                <option value="chrome">Google Chrome</option>
                <option value="edge">Microsoft Edge</option>
                <option value="firefox">Mozilla Firefox</option>
                <option value="brave">Brave</option>
              </select>
            </div>
          </div>

          {/* External Audio */}
          <div className="space-y-3.5 border-t border-[#EFEDE7] pt-5">
            <h3 className="font-display text-sm font-bold text-[#141413] flex items-center gap-2">
              <Volume2 className="w-4 h-4 text-[#5E5C56]" /> External Audio (ElevenLabs & Edge-TTS Gratis)
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-xs text-[#5E5C56] mb-1.5">
                  ElevenLabs API Key <span className="text-[#8C8980]">(Opsional)</span>
                </label>
                <input
                  type="password"
                  placeholder="sk_..."
                  value={settings.elevenlabs_api_key || ""}
                  onChange={(e) => setField("elevenlabs_api_key", e.target.value)}
                  className={inputCls}
                />
              </div>
              <div>
                <label className="block text-xs text-[#5E5C56] mb-1.5">
                  Voice Default Edge-TTS (Gratis)
                </label>
                <select
                  value={settings.edge_tts_default_voice || "id-ID-ArdiNeural"}
                  onChange={(e) => setField("edge_tts_default_voice", e.target.value)}
                  className={inputCls}
                >
                  {edgeVoices.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <p className="text-xs text-[#8C8980] leading-relaxed">
              Kamu tetap bisa upload file MP3/WAV dari ElevenLabs kapan saja tanpa API key, atau
              langsung pakai Edge-TTS gratis di dalam studio.
            </p>
          </div>

          {/* Auto-Clipper Engine */}
          <div className="space-y-3.5 border-t border-[#EFEDE7] pt-5">
            <h3 className="font-display text-sm font-bold text-[#141413] flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-[#5E5C56]" /> Mesin Deteksi Momen Auto-Clipper
            </h3>
            <div>
              <label className="block text-xs text-[#5E5C56] mb-1.5">Provider Analisis</label>
              <select
                value={settings.llm_provider || "local"}
                onChange={(e) => setField("llm_provider", e.target.value)}
                className={inputCls}
              >
                <option value="local">
                  Lokal Hybrid Gratis (Audio Peak + Streamer NLP + YouTube Heatmap) — Tanpa API Key
                </option>
                <option value="ollama">Ollama Lokal (Opsional jika terpasang)</option>
                <option value="gemini">Google Gemini API (Opsional)</option>
                <option value="openai">OpenAI / Compatible API (Opsional)</option>
              </select>
            </div>

            {settings.llm_provider === "gemini" && (
              <div>
                <label className="block text-xs text-[#5E5C56] mb-1.5">Gemini API Key</label>
                <input
                  type="password"
                  placeholder="AIza..."
                  value={settings.gemini_api_key || ""}
                  onChange={(e) => setField("gemini_api_key", e.target.value)}
                  className={inputCls}
                />
              </div>
            )}

            {settings.llm_provider === "openai" && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-[#5E5C56] mb-1.5">OpenAI API Key</label>
                  <input
                    type="password"
                    placeholder="sk-..."
                    value={settings.openai_api_key || ""}
                    onChange={(e) => setField("openai_api_key", e.target.value)}
                    className={inputCls}
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#5E5C56] mb-1.5">Model</label>
                  <input
                    type="text"
                    value={settings.openai_model || "gpt-4o-mini"}
                    onChange={(e) => setField("openai_model", e.target.value)}
                    className={inputCls}
                  />
                </div>
              </div>
            )}

            {settings.llm_provider === "ollama" && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-[#5E5C56] mb-1.5">Ollama URL</label>
                  <input
                    type="text"
                    value={settings.ollama_url || "http://localhost:11434"}
                    onChange={(e) => setField("ollama_url", e.target.value)}
                    className={inputCls}
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#5E5C56] mb-1.5">Nama Model</label>
                  <input
                    type="text"
                    value={settings.ollama_model || "llama3.1"}
                    onChange={(e) => setField("ollama_model", e.target.value)}
                    className={inputCls}
                  />
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center justify-between px-6 py-4 border-t border-[#E6E4DD] bg-[#FAF9F6]">
          <span className="text-xs font-medium text-[#0D7A5F]">{savedMsg}</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl text-xs font-medium text-[#5E5C56] hover:text-[#141413] hover:bg-[#EFEDE7] transition"
            >
              Tutup
            </button>
            <button
              type="button"
              onClick={handleSave}
              disabled={saving}
              className="flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold bg-[#141413] text-white hover:bg-[#2A2A27] transition disabled:opacity-50"
            >
              <Save className="w-3.5 h-3.5" /> {saving ? "Menyimpan..." : "Simpan Pengaturan"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
