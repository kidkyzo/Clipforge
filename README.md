# ClipForge Studio

Platform web lokal untuk **streamer clipper**: ubah 1 VOD / streaming YouTube panjang menjadi puluhan klip vertikal **9:16** siap upload lengkap dengan **Video-to-Text (GPU)**, **Hybrid Auto-Clipper gratis tanpa API LLM**, **External Audio Studio (ElevenLabs / Edge-TTS / Upload + Auto-Ducking)**, dan **Auto-Reframe 9:16 (Split-Screen Facecam + Gameplay)**.

## Cara Menjalankan

### 1-Klik (PowerShell)
```powershell
.\start.ps1
```

### Manual (2 Terminal)
**Terminal 1 — Backend (FastAPI + GPU Whisper + FFmpeg NVENC):**
```powershell
cd backend
uv run uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
```

**Terminal 2 — Frontend (Next.js Studio UI):**
```powershell
cd frontend
npm run dev
```

Buka browser di **http://localhost:3000**.

## Alur Kerja Clipper
1. **Stream Baru**: Paste link YouTube streamer (bisa isi rentang waktu misal `00:30:00`–`01:30:00` untuk VOD panjang) atau upload video dari PC.
2. **1. Video-to-Text**: Klik tombol di toolbar atas untuk transkripsi otomatis dengan `faster-whisper` di GPU RTX (hasil bisa dicari, diedit typo, dan export `.SRT` / `.TXT`).
3. **2. Auto-Clip Hybrid**: Deteksi otomatis 8–30+ momen viral tanpa perlu API key LLM (menggabungkan **Lonjakan Audio/Reaksi**, **Skor Transkrip Streamer ID/EN**, dan **YouTube Most-Replayed Heatmap**).
4. **Kolom External Audio**: Upload file `.mp3`/`.wav` hasil ElevenLabs/CapCut/rekaman sendiri **atau** generate suara langsung via **Edge-TTS (gratis)** / **ElevenLabs API**, lengkap dengan slider timing, volume, dan **Auto-Ducking** (`sidechaincompress`).
5. **Auto-Reframe 9:16 & Batch Export**: Geser kotak Merah (**Facecam**) dan kotak Biru (**Gameplay**), simpan sebagai Preset Streamer, terapkan ke semua klip, lalu klik **Batch Export** (GPU `h264_nvenc`).
