"use client";

import { useEffect, useMemo, useState } from "react";
import {
  BadgeCheck,
  Coins,
  ExternalLink,
  Hash,
  Image as ImageIcon,
  Save,
  ShieldAlert,
  Trash2,
  Upload,
} from "lucide-react";
import { api, mediaUrl } from "@/lib/api";
import type { ClipItem, ProjectDetail, WatermarkConfig } from "@/lib/types";

interface Props {
  project: ProjectDetail;
  activeClip: ClipItem | null;
  onProjectReload: () => void;
  onClipUpdated: (updated: ClipItem) => void;
}

const DEFAULT_WM: WatermarkConfig = {
  enabled: true,
  x: 0.5,
  y: 0.13,
  scale: 0.28,
  opacity: 0.9,
};

export function CampaignPanel({ project, activeClip, onProjectReload, onClipUpdated }: Props) {
  const [name, setName] = useState(project.campaign_name || "");
  const [hashtags, setHashtags] = useState(project.campaign_hashtags || "");
  const [brief, setBrief] = useState(project.campaign_brief || "");
  const [cpm, setCpm] = useState(project.campaign_cpm ?? 3000);
  const [minViews, setMinViews] = useState(project.campaign_min_views ?? 5000);
  const [payoutMode, setPayoutMode] = useState<"per_video" | "akumulasi">(
    project.campaign_payout_mode || "per_video"
  );
  const [wmCfg, setWmCfg] = useState<WatermarkConfig>(project.watermark_config || DEFAULT_WM);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState("");

  // Active clip submission tracking
  const [postUrl, setPostUrl] = useState(activeClip?.post_url || "");
  const [postViews, setPostViews] = useState(activeClip?.post_views ?? 0);
  const [claimStatus, setClaimStatus] = useState<NonNullable<ClipItem["claim_status"]>>(
    activeClip?.claim_status || "draft"
  );

  useEffect(() => {
    setName(project.campaign_name || "");
    setHashtags(project.campaign_hashtags || "");
    setBrief(project.campaign_brief || "");
    setCpm(project.campaign_cpm ?? 3000);
    setMinViews(project.campaign_min_views ?? 5000);
    setPayoutMode(project.campaign_payout_mode || "per_video");
    setWmCfg(project.watermark_config || DEFAULT_WM);
  }, [project.id, project.campaign_name, project.campaign_hashtags, project.campaign_brief, project.campaign_cpm, project.campaign_min_views, project.campaign_payout_mode, project.watermark_config]);

  useEffect(() => {
    setPostUrl(activeClip?.post_url || "");
    setPostViews(activeClip?.post_views ?? 0);
    setClaimStatus(activeClip?.claim_status || "draft");
  }, [activeClip?.id, activeClip?.post_url, activeClip?.post_views, activeClip?.claim_status]);

  // Payout Calculation: (Views Valid / 1000) * CPM
  const stats = useMemo(() => {
    const validClips = project.clips.filter((c) => c.claim_status !== "rejected");
    const totalViews = validClips.reduce((acc, c) => acc + (c.post_views || 0), 0);
    let eligibleViews = 0;
    let eligibleClips = 0;

    if (payoutMode === "akumulasi") {
      if (totalViews >= minViews) {
        eligibleViews = totalViews;
        eligibleClips = validClips.filter((c) => (c.post_views || 0) > 0).length;
      }
    } else {
      for (const c of validClips) {
        const v = c.post_views || 0;
        if (v >= minViews) {
          eligibleViews += v;
          eligibleClips += 1;
        }
      }
    }
    const estimatedRp = Math.round((eligibleViews / 1000) * (cpm || 0));
    return { totalViews, eligibleViews, eligibleClips, estimatedRp };
  }, [project.clips, cpm, minViews, payoutMode]);

  const handleSaveCampaign = async () => {
    setSaving(true);
    setMsg("");
    try {
      await api.updateCampaign(project.id, {
        campaign_name: name,
        campaign_hashtags: hashtags,
        campaign_brief: brief,
        campaign_cpm: cpm,
        campaign_min_views: minViews,
        campaign_payout_mode: payoutMode,
        watermark_config: wmCfg,
      });
      onProjectReload();
      setMsg("Brief, Hashtag Wajib, & Watermark tersimpan!");
      setTimeout(() => setMsg(""), 2500);
    } finally {
      setSaving(false);
    }
  };

  const handleUploadWatermark = async (file: File) => {
    setSaving(true);
    try {
      await api.uploadWatermark(project.id, file);
      onProjectReload();
      setMsg("Template Watermark PNG berhasil diupload!");
      setTimeout(() => setMsg(""), 2500);
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteWatermark = async () => {
    setSaving(true);
    try {
      await api.deleteWatermark(project.id);
      onProjectReload();
    } finally {
      setSaving(false);
    }
  };

  const handleSaveClipTracker = async () => {
    if (!activeClip) return;
    setSaving(true);
    try {
      const updated = await api.updateClip(activeClip.id, {
        post_url: postUrl.trim(),
        post_views: Number(postViews) || 0,
        claim_status: claimStatus,
      });
      onClipUpdated(updated);
      setMsg("Status upload & views klip tersimpan!");
      setTimeout(() => setMsg(""), 2000);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Payout Summary Card */}
      <div className="rounded-xl border border-[#0D7A5F]/25 bg-[#0D7A5F]/6 p-3.5 space-y-2.5">
        <div className="flex items-center justify-between">
          <span className="font-display text-xs font-bold text-[#0D7A5F] flex items-center gap-1.5">
            <Coins className="w-4 h-4" /> Estimasi Payout Campaign (CPM)
          </span>
          <span className="text-[11px] font-mono text-[#5E5C56]">
            Rp {(cpm || 0).toLocaleString("id-ID")}/1k views
          </span>
        </div>
        <div className="grid grid-cols-3 gap-2 text-center">
          <div className="rounded-xl bg-white border border-[#E6E4DD] p-2">
            <div className="text-[10px] text-[#8C8980]">Total Views</div>
            <div className="text-sm font-bold text-[#141413] font-mono">
              {stats.totalViews.toLocaleString("id-ID")}
            </div>
          </div>
          <div className="rounded-xl bg-white border border-[#E6E4DD] p-2">
            <div className="text-[10px] text-[#8C8980]">Klip Eligible</div>
            <div className="text-sm font-bold text-[#141413] font-mono">
              {stats.eligibleClips} klip
            </div>
          </div>
          <div className="rounded-xl bg-white border border-[#E6E4DD] p-2">
            <div className="text-[10px] text-[#8C8980]">Est. Payout</div>
            <div className="text-sm font-bold text-[#0D7A5F] font-mono">
              Rp {stats.estimatedRp.toLocaleString("id-ID")}
            </div>
          </div>
        </div>
      </div>

      {/* Active Clip Submission Tracker */}
      {activeClip && (
        <div className="rounded-xl border border-[#E6E4DD] bg-[#FAF9F6] p-3.5 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="font-display text-xs font-bold text-[#141413] flex items-center gap-1.5">
              <BadgeCheck className="w-3.5 h-3.5 text-[#0D7A5F]" /> Tracker Upload Klip Aktif
            </span>
            {activeClip.safety_status === "warning" ? (
              <span className="text-[10px] px-2 py-0.5 rounded-md bg-[#D94032]/10 text-[#B32D22] border border-[#D94032]/25 flex items-center gap-1 font-medium">
                <ShieldAlert className="w-3 h-3" /> Cek Rules
              </span>
            ) : (
              <span className="text-[10px] px-2 py-0.5 rounded-md bg-[#0D7A5F]/10 text-[#0D7A5F] border border-[#0D7A5F]/20 font-medium">
                Aman Rules
              </span>
            )}
          </div>

          {activeClip.safety_notes && (
            <div className="rounded-lg bg-[#D94032]/8 border border-[#D94032]/25 p-2 text-[11px] text-[#B32D22]">
              {activeClip.safety_notes}
            </div>
          )}

          <div className="flex gap-1.5">
            <input
              type="url"
              placeholder="Tempel link TikTok / Shorts / Reels..."
              value={postUrl}
              onChange={(e) => setPostUrl(e.target.value)}
              className="flex-1 rounded-lg bg-white border border-[#E6E4DD] px-2.5 py-1.5 text-xs text-[#141413] placeholder:text-[#8C8980] focus:outline-none focus:border-[#141413]"
            />
            {postUrl && (
              <a
                href={postUrl}
                target="_blank"
                rel="noreferrer"
                className="p-2 rounded-lg bg-white border border-[#E6E4DD] hover:bg-[#EFEDE7] text-[#141413] transition"
                title="Buka link video"
              >
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            )}
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[10px] text-[#5E5C56] mb-0.5">Jumlah Views</label>
              <input
                type="number"
                min={0}
                step={500}
                value={postViews}
                onChange={(e) => setPostViews(Number(e.target.value))}
                className="w-full rounded-lg bg-white border border-[#E6E4DD] px-2.5 py-1.5 text-xs font-mono text-[#141413] focus:outline-none focus:border-[#141413]"
              />
            </div>
            <div>
              <label className="block text-[10px] text-[#5E5C56] mb-0.5">Status Claim</label>
              <select
                value={claimStatus}
                onChange={(e) =>
                  setClaimStatus(e.target.value as NonNullable<ClipItem["claim_status"]>)
                }
                className="w-full rounded-lg bg-white border border-[#E6E4DD] px-2.5 py-1.5 text-xs text-[#141413] focus:outline-none focus:border-[#141413]"
              >
                <option value="draft">Draft</option>
                <option value="posted">Sudah Upload</option>
                <option value="submitted">Submitted G-Form</option>
                <option value="approved">APPROVE / Cair</option>
                <option value="rejected">DITOLAK</option>
              </select>
            </div>
          </div>

          <button
            type="button"
            disabled={saving}
            onClick={handleSaveClipTracker}
            className="w-full py-1.5 rounded-xl bg-white hover:bg-[#EFEDE7] border border-[#E6E4DD] text-[#141413] text-xs font-semibold transition"
          >
            Update Status & Views Klip Ini
          </button>
        </div>
      )}

      {/* Campaign Watermark PNG */}
      <div className="rounded-xl border border-[#E6E4DD] bg-[#FAF9F6] p-3.5 space-y-3">
        <div className="flex items-center justify-between">
          <span className="font-display text-xs font-bold text-[#141413] flex items-center gap-1.5">
            <ImageIcon className="w-3.5 h-3.5 text-[#5E5C56]" /> Watermark PNG Campaign
          </span>
          {project.watermark_url && (
            <button
              type="button"
              onClick={handleDeleteWatermark}
              className="text-[11px] text-[#D94032] hover:underline flex items-center gap-1"
            >
              <Trash2 className="w-3 h-3" /> Hapus
            </button>
          )}
        </div>

        {project.watermark_url ? (
          <div className="flex items-center gap-3 p-2.5 rounded-xl bg-white border border-[#E6E4DD]">
            <div className="w-16 h-12 rounded-lg bg-[#141413] border border-[#E6E4DD] flex items-center justify-center p-1 overflow-hidden">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={`${mediaUrl(project.watermark_url)}?t=${encodeURIComponent(project.updated_at)}`}
                alt="Watermark"
                className="max-w-full max-h-full object-contain"
              />
            </div>
            <div className="flex-1 min-w-0">
              <div className="text-xs font-semibold text-[#0D7A5F]">Watermark Terpasang</div>
              <label className="text-[11px] text-[#5E5C56] hover:text-[#141413] cursor-pointer underline">
                Ganti PNG Watermark
                <input
                  type="file"
                  accept="image/png,image/webp,image/jpeg"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) handleUploadWatermark(f);
                  }}
                />
              </label>
            </div>
          </div>
        ) : (
          <label className="flex flex-col items-center justify-center gap-1 border border-dashed border-[#D4D1C7] hover:border-[#141413] rounded-xl p-4 cursor-pointer bg-white text-center transition">
            <Upload className="w-5 h-5 text-[#141413]" />
            <span className="text-xs font-semibold text-[#141413]">Upload Template Watermark PNG</span>
            <span className="text-[10px] text-[#8C8980]">
              Download dari channel #watermark Discord campaign, lalu tempel otomatis ke semua klip
            </span>
            <input
              type="file"
              accept="image/png,image/webp,image/jpeg"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleUploadWatermark(f);
              }}
            />
          </label>
        )}

        <div className="grid grid-cols-2 gap-2.5 text-[11px]">
          <div>
            <div className="flex justify-between text-[#5E5C56]">
              <span>Posisi X</span>
              <span className="font-mono text-[#141413]">{Math.round(wmCfg.x * 100)}%</span>
            </div>
            <input
              type="range"
              min={0.12}
              max={0.88}
              step={0.02}
              value={wmCfg.x}
              onChange={(e) => setWmCfg((p) => ({ ...p, x: Number(e.target.value) }))}
              className="w-full"
            />
          </div>
          <div>
            <div className="flex justify-between text-[#5E5C56]">
              <span>Posisi Y (Safe ~13%)</span>
              <span className="font-mono text-[#141413]">{Math.round(wmCfg.y * 100)}%</span>
            </div>
            <input
              type="range"
              min={0.06}
              max={0.78}
              step={0.02}
              value={wmCfg.y}
              onChange={(e) => setWmCfg((p) => ({ ...p, y: Number(e.target.value) }))}
              className="w-full"
            />
          </div>
          <div>
            <div className="flex justify-between text-[#5E5C56]">
              <span>Ukuran</span>
              <span className="font-mono text-[#141413]">{Math.round(wmCfg.scale * 100)}%</span>
            </div>
            <input
              type="range"
              min={0.12}
              max={0.55}
              step={0.02}
              value={wmCfg.scale}
              onChange={(e) => setWmCfg((p) => ({ ...p, scale: Number(e.target.value) }))}
              className="w-full"
            />
          </div>
          <div>
            <div className="flex justify-between text-[#5E5C56]">
              <span>Opasitas</span>
              <span className="font-mono text-[#141413]">{Math.round(wmCfg.opacity * 100)}%</span>
            </div>
            <input
              type="range"
              min={0.3}
              max={1.0}
              step={0.05}
              value={wmCfg.opacity}
              onChange={(e) => setWmCfg((p) => ({ ...p, opacity: Number(e.target.value) }))}
              className="w-full"
            />
          </div>
        </div>
      </div>

      {/* Campaign Brief, Mandatory Hashtags & CPM Settings */}
      <div className="rounded-xl border border-[#E6E4DD] bg-[#FAF9F6] p-3.5 space-y-3">
        <div className="font-display text-xs font-bold text-[#141413] flex items-center gap-1.5">
          <Hash className="w-3.5 h-3.5 text-[#5E5C56]" /> Brief Campaign & Hashtag Wajib
        </div>

        <div>
          <label className="block text-[11px] text-[#5E5C56] mb-1">Nama Campaign</label>
          <input
            type="text"
            placeholder="Contoh: Windah X Motion Klip / Mykonos Brevi Alloy"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="w-full rounded-lg bg-white border border-[#E6E4DD] px-2.5 py-1.5 text-xs text-[#141413] focus:outline-none focus:border-[#141413]"
          />
        </div>

        <div>
          <label className="block text-[11px] text-[#5E5C56] mb-1">
            Hashtag Wajib (otomatis ditempel persis ke semua caption klip!)
          </label>
          <input
            type="text"
            placeholder="#MotionKlip #EzClip #WindahBasudara"
            value={hashtags}
            onChange={(e) => setHashtags(e.target.value)}
            className="w-full rounded-lg bg-white border border-[#E6E4DD] px-2.5 py-1.5 text-xs font-mono text-[#0D7A5F] focus:outline-none focus:border-[#141413]"
          />
        </div>

        <div>
          <label className="block text-[11px] text-[#5E5C56] mb-1">
            Brief / Angle / Topik Target (dipakai mesin Auto-Clip Transkrip)
          </label>
          <textarea
            rows={2}
            placeholder="Paste arahan brief: misal fokus momen ngakak, reaksi jujur parfum, atau part horor..."
            value={brief}
            onChange={(e) => setBrief(e.target.value)}
            className="w-full rounded-lg bg-white border border-[#E6E4DD] px-2.5 py-1.5 text-xs text-[#141413] placeholder:text-[#8C8980] focus:outline-none focus:border-[#141413]"
          />
        </div>

        <div className="grid grid-cols-3 gap-2">
          <div>
            <label className="block text-[10px] text-[#5E5C56] mb-0.5">CPM (Rp/1k)</label>
            <input
              type="number"
              step={250}
              value={cpm}
              onChange={(e) => setCpm(Number(e.target.value))}
              className="w-full rounded-lg bg-white border border-[#E6E4DD] px-2 py-1.5 text-xs font-mono text-[#141413]"
            />
          </div>
          <div>
            <label className="block text-[10px] text-[#5E5C56] mb-0.5">Min Views</label>
            <input
              type="number"
              step={1000}
              value={minViews}
              onChange={(e) => setMinViews(Number(e.target.value))}
              className="w-full rounded-lg bg-white border border-[#E6E4DD] px-2 py-1.5 text-xs font-mono text-[#141413]"
            />
          </div>
          <div>
            <label className="block text-[10px] text-[#5E5C56] mb-0.5">Skema</label>
            <select
              value={payoutMode}
              onChange={(e) => setPayoutMode(e.target.value as "per_video" | "akumulasi")}
              className="w-full rounded-lg bg-white border border-[#E6E4DD] px-1.5 py-1.5 text-xs text-[#141413]"
            >
              <option value="per_video">Per Video</option>
              <option value="akumulasi">Akumulasi</option>
            </select>
          </div>
        </div>

        <button
          type="button"
          disabled={saving}
          onClick={handleSaveCampaign}
          className="w-full py-2 rounded-xl bg-[#141413] hover:bg-[#2A2A27] text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition"
        >
          <Save className="w-3.5 h-3.5" /> Simpan Pengaturan Campaign & Watermark
        </button>
        {msg && <div className="text-xs font-medium text-[#0D7A5F]">{msg}</div>}
      </div>
    </div>
  );
}
