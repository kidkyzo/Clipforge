"use client";

import { useEffect, useRef, useState } from "react";
import { AudioLines, Loader2, Mic, Music, Sliders, Trash2, Upload, Wand2 } from "lucide-react";
import { api, mediaUrl } from "@/lib/api";
import type { ClipItem, VoiceOption } from "@/lib/types";

export interface LiveAudioMixPatch {
  ext_start?: number;
  ext_volume?: number;
  orig_volume?: number;
  bgm_volume?: number;
  auto_ducking?: boolean;
  ducking_level?: number;
}

interface Props {
  clip: ClipItem;
  onUpdated: (updated: ClipItem) => void;
  onLiveMixChange?: (patch: LiveAudioMixPatch) => void;
  onOpenSettings: () => void;
}

export function ExternalAudioPanel({ clip, onUpdated, onLiveMixChange, onOpenSettings }: Props) {
  const [mode, setMode] = useState<"upload" | "tts">("upload");
  const [ttsProvider, setTtsProvider] = useState<"edge_tts" | "elevenlabs">("edge_tts");
  const [script, setScript] = useState(clip.ext_audio_script || "");
  const [edgeVoices, setEdgeVoices] = useState<VoiceOption[]>([]);
  const [elVoices, setElVoices] = useState<VoiceOption[]>([]);
  const [elConfigured, setElConfigured] = useState(false);
  const [voiceId, setVoiceId] = useState(clip.ext_audio_voice || "id-ID-ArdiNeural");
  const [rate, setRate] = useState("+5%");

  const [offset, setOffset] = useState(clip.ext_audio_offset ?? 0);
  const [extVol, setExtVol] = useState(clip.ext_audio_volume ?? 1.0);
  const [origVol, setOrigVol] = useState(clip.orig_audio_volume ?? 1.0);
  const [autoDucking, setAutoDucking] = useState(clip.auto_ducking ?? true);
  const [duckLevel, setDuckLevel] = useState(clip.ducking_level ?? 0.25);
  const [bgmVol, setBgmVol] = useState(clip.bgm_volume ?? 0.18);

  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState("");
  const [errMsg, setErrMsg] = useState("");
  const mixAutoSaveRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastClipIdRef = useRef<string>(clip.id);

  useEffect(() => {
    // Only reset local slider state when switching to a different clip (never clobber active slider drag!)
    if (lastClipIdRef.current !== clip.id) {
      lastClipIdRef.current = clip.id;
      setScript(clip.ext_audio_script || "");
      setOffset(clip.ext_audio_offset ?? 0);
      setExtVol(clip.ext_audio_volume ?? 1.0);
      setOrigVol(clip.orig_audio_volume ?? 1.0);
      setAutoDucking(clip.auto_ducking ?? true);
      setDuckLevel(clip.ducking_level ?? 0.25);
      setBgmVol(clip.bgm_volume ?? 0.18);
      if (clip.ext_audio_voice) setVoiceId(clip.ext_audio_voice);
      setErrMsg("");
      setStatusMsg("");
    }
  }, [
    clip.id,
    clip.ext_audio_script,
    clip.ext_audio_offset,
    clip.ext_audio_volume,
    clip.orig_audio_volume,
    clip.auto_ducking,
    clip.ducking_level,
    clip.bgm_volume,
    clip.ext_audio_voice,
  ]);

  useEffect(() => {
    return () => {
      if (mixAutoSaveRef.current) clearTimeout(mixAutoSaveRef.current);
    };
  }, []);

  const scheduleAutoSaveMix = (next: {
    offset: number;
    extVol: number;
    origVol: number;
    autoDucking: boolean;
    duckLevel: number;
    bgmVol: number;
  }) => {
    onLiveMixChange?.({
      ext_start: next.offset,
      ext_volume: next.extVol,
      orig_volume: next.origVol,
      bgm_volume: next.bgmVol,
      auto_ducking: next.autoDucking,
      ducking_level: next.duckLevel,
    });
    if (mixAutoSaveRef.current) clearTimeout(mixAutoSaveRef.current);
    mixAutoSaveRef.current = setTimeout(async () => {
      mixAutoSaveRef.current = null;
      try {
        const updated = await api.updateClip(clip.id, {
          ext_audio_offset: next.offset,
          ext_audio_volume: next.extVol,
          orig_audio_volume: next.origVol,
          auto_ducking: next.autoDucking,
          ducking_level: next.duckLevel,
          bgm_volume: next.bgmVol,
        });
        onUpdated(updated);
      } catch {
        // ignore transient errors; user can still click Save button
      }
    }, 350);
  };

  useEffect(() => {
    api.getEdgeVoices().then((v) => {
      setEdgeVoices(v);
      if (v.length > 0 && !clip.ext_audio_voice) setVoiceId(v[0].id);
    }).catch(() => {});
    api.getElevenLabsVoices()
      .then((res) => {
        setElConfigured(res.configured);
        setElVoices(res.voices);
      })
      .catch(() => {});
  }, [clip.ext_audio_voice]);

  const handleUploadFile = async (file: File) => {
    setBusy(true);
    setErrMsg("");
    setStatusMsg("");
    try {
      const updated = await api.uploadExternalAudio(clip.id, file);
      onUpdated(updated);
      setStatusMsg(`Audio eksternal "${file.name}" berhasil dipasang!`);
    } catch (e: unknown) {
      setErrMsg(e instanceof Error ? e.message : "Gagal upload audio.");
    } finally {
      setBusy(false);
    }
  };

  const handleGenerateTTS = async () => {
    if (!script.trim()) {
      setErrMsg("Tulis teks narasi / hook voiceover dulu.");
      return;
    }
    setBusy(true);
    setErrMsg("");
    setStatusMsg("");
    try {
      const selectedVoice =
        ttsProvider === "elevenlabs"
          ? elVoices.find((v) => v.id === voiceId)?.id || elVoices[0]?.id
          : edgeVoices.find((v) => v.id === voiceId)?.id || edgeVoices[0]?.id || "id-ID-ArdiNeural";

      const updated = await api.generateTTS(clip.id, {
        provider: ttsProvider,
        text: script,
        voice_id: selectedVoice,
        rate,
      });
      onUpdated(updated);
      setStatusMsg(
        ttsProvider === "elevenlabs"
          ? "Suara ElevenLabs berhasil dibuat!"
          : "Suara Edge-TTS (Gratis) berhasil dibuat!"
      );
    } catch (e: unknown) {
      setErrMsg(e instanceof Error ? e.message : "Gagal generate suara.");
    } finally {
      setBusy(false);
    }
  };

  const handleClearAudio = async () => {
    setBusy(true);
    try {
      const updated = await api.clearExternalAudio(clip.id);
      onUpdated(updated);
      setStatusMsg("Audio eksternal dihapus.");
    } finally {
      setBusy(false);
    }
  };

  const handleSaveMix = async () => {
    setBusy(true);
    setErrMsg("");
    try {
      const updated = await api.updateClip(clip.id, {
        ext_audio_offset: offset,
        ext_audio_volume: extVol,
        orig_audio_volume: origVol,
        auto_ducking: autoDucking,
        ducking_level: duckLevel,
        bgm_volume: bgmVol,
      });
      onUpdated(updated);
      setStatusMsg("Pengaturan mixing & auto-ducking disimpan!");
      setTimeout(() => setStatusMsg(""), 2200);
    } catch (e: unknown) {
      setErrMsg(e instanceof Error ? e.message : "Gagal menyimpan mixing.");
    } finally {
      setBusy(false);
    }
  };

  const activeVoices = ttsProvider === "elevenlabs" ? elVoices : edgeVoices;

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-[#E6E4DD] bg-[#FAF9F6] p-3.5">
        <div className="flex items-center justify-between mb-2.5">
          <span className="font-display text-xs font-bold text-[#141413] flex items-center gap-1.5">
            <AudioLines className="w-4 h-4 text-[#0D7A5F]" /> External Audio (ElevenLabs, dll.)
          </span>
          {clip.ext_audio_source !== "none" && (
            <span className="text-[10px] font-medium px-2 py-0.5 rounded-md bg-[#0D7A5F]/10 text-[#0D7A5F] border border-[#0D7A5F]/20">
              Terpasang ({clip.ext_audio_source})
            </span>
          )}
        </div>

        {/* Mode toggle */}
        <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[#EFEDE7] border border-[#E6E4DD] mb-3">
          <button
            type="button"
            onClick={() => setMode("upload")}
            className={`py-1.5 text-xs font-semibold rounded-lg flex items-center justify-center gap-1.5 transition ${
              mode === "upload"
                ? "bg-white text-[#141413] shadow-sm"
                : "text-[#5E5C56] hover:text-[#141413]"
            }`}
          >
            <Upload className="w-3.5 h-3.5" /> Upload MP3 / WAV
          </button>
          <button
            type="button"
            onClick={() => setMode("tts")}
            className={`py-1.5 text-xs font-semibold rounded-lg flex items-center justify-center gap-1.5 transition ${
              mode === "tts"
                ? "bg-white text-[#141413] shadow-sm"
                : "text-[#5E5C56] hover:text-[#141413]"
            }`}
          >
            <Wand2 className="w-3.5 h-3.5" /> Generate AI Voice
          </button>
        </div>

        {mode === "upload" ? (
          <label className="flex flex-col items-center justify-center gap-1.5 border border-dashed border-[#D4D1C7] hover:border-[#141413] rounded-xl p-5 cursor-pointer bg-white transition text-center">
            <Upload className="w-5 h-5 text-[#141413]" />
            <span className="text-xs font-semibold text-[#141413]">
              Drop / Pilih file audio eksternal
            </span>
            <span className="text-[11px] text-[#8C8980]">
              Hasil ElevenLabs, CapCut, Suno, atau rekaman mic (MP3 / WAV / M4A)
            </span>
            <input
              type="file"
              accept="audio/*"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleUploadFile(f);
              }}
            />
          </label>
        ) : (
          <div className="space-y-2.5">
            <div className="flex items-center gap-2">
              <select
                value={ttsProvider}
                onChange={(e) => {
                  const p = e.target.value as "edge_tts" | "elevenlabs";
                  setTtsProvider(p);
                  const list = p === "elevenlabs" ? elVoices : edgeVoices;
                  if (list.length > 0) setVoiceId(list[0].id);
                }}
                className="flex-1 rounded-lg bg-white border border-[#E6E4DD] px-2.5 py-1.5 text-xs text-[#141413] focus:outline-none focus:border-[#141413]"
              >
                <option value="edge_tts">Edge-TTS Neural (Gratis, Langsung Pakai)</option>
                <option value="elevenlabs">ElevenLabs API (Multilingual v2)</option>
              </select>
              {ttsProvider === "elevenlabs" && !elConfigured && (
                <button
                  type="button"
                  onClick={onOpenSettings}
                  className="text-[11px] px-2.5 py-1.5 rounded-lg bg-[#EFEDE7] text-[#141413] border border-[#D4D1C7] whitespace-nowrap font-medium hover:bg-[#E6E4DD] transition"
                >
                  Isi API Key
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 gap-2">
              <select
                value={voiceId}
                onChange={(e) => setVoiceId(e.target.value)}
                className="w-full rounded-lg bg-white border border-[#E6E4DD] px-2.5 py-1.5 text-xs text-[#141413] focus:outline-none focus:border-[#141413]"
              >
                {activeVoices.length === 0 ? (
                  <option value="">(Atur API Key ElevenLabs di Settings dulu)</option>
                ) : (
                  activeVoices.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name}
                    </option>
                  ))
                )}
              </select>

              {ttsProvider === "edge_tts" && (
                <div className="flex items-center justify-between text-xs text-[#5E5C56]">
                  <span>Kecepatan Bicara:</span>
                  <select
                    value={rate}
                    onChange={(e) => setRate(e.target.value)}
                    className="rounded-lg bg-white border border-[#E6E4DD] px-2 py-1 text-xs text-[#141413]"
                  >
                    <option value="-10%">Lebih Lambat (-10%)</option>
                    <option value="+0%">Normal (0%)</option>
                    <option value="+5%">Sedikit Cepat (+5%)</option>
                    <option value="+15%">Cepat / Hype (+15%)</option>
                  </select>
                </div>
              )}
            </div>

            <textarea
              rows={3}
              placeholder="Ketik teks hook/narasi/dubbing... Contoh: 'Kalian gak bakal nyangka reaksi streamer ini pas lihat bos terakhir muncul!'"
              value={script}
              onChange={(e) => setScript(e.target.value)}
              className="w-full rounded-xl bg-white border border-[#E6E4DD] px-3 py-2 text-xs text-[#141413] placeholder:text-[#8C8980] focus:outline-none focus:border-[#141413]"
            />

            <button
              type="button"
              onClick={handleGenerateTTS}
              disabled={busy}
              className="w-full py-2 rounded-xl text-xs font-semibold bg-[#141413] hover:bg-[#2A2A27] text-white flex items-center justify-center gap-1.5 transition disabled:opacity-50"
            >
              {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Mic className="w-3.5 h-3.5" />}
              Generate & Pasang ke Klip Ini
            </button>
          </div>
        )}

        {/* Active external audio preview */}
        {clip.ext_audio_url && (
          <div className="mt-3 p-2.5 rounded-xl bg-white border border-[#E6E4DD] space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold text-[#0D7A5F]">Preview Audio Eksternal</span>
              <button
                type="button"
                onClick={handleClearAudio}
                disabled={busy}
                className="text-[11px] text-[#D94032] hover:underline flex items-center gap-1"
              >
                <Trash2 className="w-3 h-3" /> Hapus
              </button>
            </div>
            <audio
              key={clip.ext_audio_url + clip.updated_at}
              controls
              src={`${mediaUrl(clip.ext_audio_url)}?t=${encodeURIComponent(clip.updated_at)}`}
              className="w-full h-8"
            />
          </div>
        )}
      </div>

      {/* Mixing & Auto-Ducking */}
      <div className="rounded-xl border border-[#E6E4DD] bg-[#FAF9F6] p-3.5 space-y-3">
        <div className="font-display text-xs font-bold text-[#141413] flex items-center gap-1.5">
          <Sliders className="w-3.5 h-3.5 text-[#5E5C56]" /> Mixing & Auto-Ducking Audio
        </div>

        <div>
          <div className="flex justify-between text-[11px] text-[#5E5C56] mb-1">
            <span>Mulai Audio Eksternal di detik ke-</span>
            <span className="text-[#141413] font-mono font-medium">{offset.toFixed(1)}s</span>
          </div>
          <input
            type="range"
            min={0}
            max={Math.max(1, Math.floor(clip.end_time - clip.start_time))}
            step={0.5}
            value={offset}
            onChange={(e) => {
              const v = Number(e.target.value);
              setOffset(v);
              scheduleAutoSaveMix({ offset: v, extVol, origVol, autoDucking, duckLevel, bgmVol });
            }}
            className="w-full"
          />
        </div>

        <div>
          <div className="flex justify-between text-[11px] text-[#5E5C56] mb-1">
            <span>Volume Audio Eksternal</span>
            <span className="text-[#141413] font-mono font-medium">{Math.round(extVol * 100)}%</span>
          </div>
          <input
            type="range"
            min={0}
            max={2.0}
            step={0.02}
            value={extVol}
            onChange={(e) => {
              const v = Number(e.target.value);
              setExtVol(v);
              scheduleAutoSaveMix({ offset, extVol: v, origVol, autoDucking, duckLevel, bgmVol });
            }}
            className="w-full"
          />
        </div>

        <div>
          <div className="flex justify-between text-[11px] text-[#5E5C56] mb-1">
            <span>Volume Suara Asli Streamer</span>
            <span className="text-[#141413] font-mono font-medium">{Math.round(origVol * 100)}%</span>
          </div>
          <input
            type="range"
            min={0}
            max={1.5}
            step={0.02}
            value={origVol}
            onChange={(e) => {
              const v = Number(e.target.value);
              setOrigVol(v);
              scheduleAutoSaveMix({ offset, extVol, origVol: v, autoDucking, duckLevel, bgmVol });
            }}
            className="w-full"
          />
        </div>

        <label className="flex items-start gap-2.5 pt-1 cursor-pointer">
          <input
            type="checkbox"
            checked={autoDucking}
            onChange={(e) => {
              const v = e.target.checked;
              setAutoDucking(v);
              scheduleAutoSaveMix({ offset, extVol, origVol, autoDucking: v, duckLevel, bgmVol });
            }}
            className="mt-0.5 w-4 h-4"
          />
          <div>
            <div className="text-xs font-semibold text-[#141413]">
              Aktifkan Auto-Ducking (Rekomendasi untuk Voiceover)
            </div>
            <div className="text-[11px] text-[#8C8980]">
              Suara pembicara otomatis mengecil saat audio eksternal berbunyi. Matikan jika audio
              eksternal dipakai sebagai backsound musik.
            </div>
          </div>
        </label>

        {autoDucking && (
          <div>
            <div className="flex justify-between text-[11px] text-[#5E5C56] mb-1">
              <span>Level Suara Streamer Saat Ducking</span>
              <span className="text-[#0D7A5F] font-mono font-semibold">{Math.round(duckLevel * 100)}%</span>
            </div>
            <input
              type="range"
              min={0.1}
              max={0.65}
              step={0.05}
              value={duckLevel}
              onChange={(e) => {
                const v = Number(e.target.value);
                setDuckLevel(v);
                scheduleAutoSaveMix({ offset, extVol, origVol, autoDucking, duckLevel: v, bgmVol });
              }}
              className="w-full"
            />
          </div>
        )}

        <button
          type="button"
          onClick={handleSaveMix}
          disabled={busy}
          className="w-full py-2 rounded-xl text-xs font-semibold bg-white hover:bg-[#EFEDE7] text-[#141413] border border-[#E6E4DD] transition"
        >
          Simpan Pengaturan Audio
        </button>
      </div>

      {/* Backsound / BGM Layer */}
      <div className="rounded-xl border border-[#E6E4DD] bg-[#FAF9F6] p-3.5 space-y-2.5">
        <div className="flex items-center justify-between">
          <span className="font-display text-xs font-bold text-[#141413] flex items-center gap-1.5">
            <Music className="w-3.5 h-3.5 text-[#5E5C56]" /> Backsound / BGM (Opsional)
          </span>
          {clip.bgm_url && (
            <button
              type="button"
              onClick={async () => {
                setBusy(true);
                try {
                  const updated = await api.clearBgm(clip.id);
                  onUpdated(updated);
                } finally {
                  setBusy(false);
                }
              }}
              className="text-[11px] text-[#D94032] hover:underline flex items-center gap-1"
            >
              <Trash2 className="w-3 h-3" /> Hapus
            </button>
          )}
        </div>

        {clip.bgm_url ? (
          <div className="space-y-2">
            <audio
              key={clip.bgm_url + clip.updated_at}
              controls
              src={`${mediaUrl(clip.bgm_url)}?t=${encodeURIComponent(clip.updated_at)}`}
              className="w-full h-8"
            />
            <div>
              <div className="flex justify-between text-[11px] text-[#5E5C56] mb-1">
                <span>Volume Backsound (auto-loop sesuai durasi klip)</span>
                <span className="font-mono text-[#141413] font-medium">{Math.round(bgmVol * 100)}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={1.0}
                step={0.02}
                value={bgmVol}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  setBgmVol(v);
                  scheduleAutoSaveMix({ offset, extVol, origVol, autoDucking, duckLevel, bgmVol: v });
                }}
                className="w-full"
              />
            </div>
          </div>
        ) : (
          <label className="flex items-center justify-center gap-2 border border-dashed border-[#D4D1C7] hover:border-[#141413] rounded-xl p-3 cursor-pointer bg-white text-xs text-[#5E5C56] hover:text-[#141413] transition">
            <Upload className="w-4 h-4" />
            <span>Upload Backsound / Musik (MP3/WAV)</span>
            <input
              type="file"
              accept="audio/*"
              className="hidden"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                setBusy(true);
                try {
                  const updated = await api.uploadBgm(clip.id, f);
                  onUpdated(updated);
                  setStatusMsg(`Backsound "${f.name}" terpasang!`);
                } catch (err: unknown) {
                  setErrMsg(err instanceof Error ? err.message : "Gagal upload backsound.");
                } finally {
                  setBusy(false);
                }
              }}
            />
          </label>
        )}
      </div>

      {statusMsg && <div className="text-xs font-medium text-[#0D7A5F]">{statusMsg}</div>}
      {errMsg && (
        <div className="text-xs text-[#B32D22] bg-[#D94032]/8 border border-[#D94032]/25 rounded-xl p-2.5">
          {errMsg}
        </div>
      )}
    </div>
  );
}
