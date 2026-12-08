"use client";

import { useMemo, useState } from "react";
import { Check, Download, Edit3, Search } from "lucide-react";
import { API_BASE, api, formatTime } from "@/lib/api";
import type { ClipItem, TranscriptSegment } from "@/lib/types";

interface Props {
  projectId: string;
  segments: TranscriptSegment[];
  activeClip: ClipItem | null;
  currentTime: number;
  onSeek: (time: number) => void;
  onSegmentUpdated: (segId: number, text: string) => void;
}

export function TranscriptPanel({
  projectId,
  segments,
  activeClip,
  currentTime,
  onSeek,
  onSegmentUpdated,
}: Props) {
  const [query, setQuery] = useState("");
  const [onlyActiveClip, setOnlyActiveClip] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editText, setEditText] = useState("");
  const [saving, setSaving] = useState(false);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return segments.filter((s) => {
      if (onlyActiveClip && activeClip) {
        if (s.end_time < activeClip.start_time || s.start_time > activeClip.end_time) {
          return false;
        }
      }
      if (q && !s.text.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [segments, query, onlyActiveClip, activeClip]);

  const handleSave = async (segId: number) => {
    setSaving(true);
    try {
      await api.updateTranscriptSegment(projectId, segId, editText);
      onSegmentUpdated(segId, editText);
      setEditingId(null);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex flex-col h-full space-y-3">
      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <Search className="w-3.5 h-3.5 text-[#8C8980] absolute left-2.5 top-2.5" />
          <input
            type="text"
            placeholder="Cari kata di transkrip..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="w-full rounded-xl bg-[#F5F4F0] border border-[#E6E4DD] focus:bg-white focus:border-[#141413] pl-8 pr-3 py-1.5 text-xs text-[#141413] placeholder:text-[#8C8980] focus:outline-none transition"
          />
        </div>
        <a
          href={`${API_BASE}/api/projects/${projectId}/transcript/export?format=srt`}
          className="px-2.5 py-1.5 rounded-xl bg-[#F5F4F0] border border-[#E6E4DD] hover:border-[#141413]/40 text-[11px] font-medium text-[#141413] flex items-center gap-1 transition"
          title="Download SRT"
        >
          <Download className="w-3 h-3" /> SRT
        </a>
        <a
          href={`${API_BASE}/api/projects/${projectId}/transcript/export?format=txt`}
          className="px-2.5 py-1.5 rounded-xl bg-[#F5F4F0] border border-[#E6E4DD] hover:border-[#141413]/40 text-[11px] font-medium text-[#141413] flex items-center gap-1 transition"
          title="Download TXT"
        >
          <Download className="w-3 h-3" /> TXT
        </a>
      </div>

      {activeClip && (
        <div className="flex items-center justify-between text-xs px-0.5">
          <label className="flex items-center gap-2 text-[#5E5C56] cursor-pointer">
            <input
              type="checkbox"
              checked={onlyActiveClip}
              onChange={(e) => setOnlyActiveClip(e.target.checked)}
            />
            Filter hanya teks di klip aktif ({formatTime(activeClip.start_time)}–{formatTime(activeClip.end_time)})
          </label>
          <span className="text-[11px] font-mono text-[#8C8980]">{filtered.length} baris</span>
        </div>
      )}

      {segments.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[#D4D1C7] bg-[#FAF9F6] p-6 text-center text-xs text-[#5E5C56] leading-relaxed">
          Belum ada transkrip. Klik tombol <strong className="text-[#141413]">1. Transkrip</strong> di toolbar atas untuk transkripsi otomatis dengan GPU lokal.
        </div>
      ) : (
        <div className="space-y-1.5 overflow-y-auto max-h-[540px] pr-1">
          {filtered.map((seg) => {
            const isNow = currentTime >= seg.start_time && currentTime <= seg.end_time;
            const isEditing = editingId === seg.id;
            return (
              <div
                key={seg.id}
                className={`group rounded-xl border p-2.5 transition ${
                  isNow
                    ? "bg-[#0D7A5F]/8 border-[#0D7A5F]/40"
                    : "bg-[#FAF9F6] border-[#E6E4DD] hover:border-[#D4D1C7]"
                }`}
              >
                <div className="flex items-center justify-between mb-1">
                  <button
                    type="button"
                    onClick={() => onSeek(seg.start_time)}
                    className="text-[11px] font-mono text-[#0D7A5F] font-medium hover:underline"
                  >
                    {formatTime(seg.start_time)} → {formatTime(seg.end_time)}
                  </button>
                  {!isEditing && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingId(seg.id);
                        setEditText(seg.text);
                      }}
                      className="opacity-0 group-hover:opacity-100 text-[#8C8980] hover:text-[#141413] p-0.5 transition"
                      title="Edit teks subtitle"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                {isEditing ? (
                  <div className="space-y-1.5">
                    <textarea
                      rows={2}
                      value={editText}
                      onChange={(e) => setEditText(e.target.value)}
                      className="w-full rounded-lg bg-white border border-[#141413] px-2.5 py-1.5 text-xs text-[#141413] focus:outline-none"
                    />
                    <div className="flex justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="px-2 py-1 rounded text-[11px] text-[#5E5C56] hover:text-[#141413]"
                      >
                        Batal
                      </button>
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => handleSave(seg.id)}
                        className="px-2.5 py-1 rounded-lg text-[11px] bg-[#141413] hover:bg-[#2A2A27] text-white font-semibold flex items-center gap-1 transition"
                      >
                        <Check className="w-3 h-3" /> Simpan
                      </button>
                    </div>
                  </div>
                ) : (
                  <p
                    onClick={() => onSeek(seg.start_time)}
                    className="text-xs text-[#141413] leading-relaxed cursor-pointer"
                  >
                    {seg.text}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
