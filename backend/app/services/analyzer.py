import json
import math
import re
import wave
from collections import Counter
from pathlib import Path
from typing import Any, Callable

import httpx
import numpy as np

# ---------------------------------------------------------------------------
# Indonesian & English Social-Media Clipper Market Lexicons
# ---------------------------------------------------------------------------

STOPWORDS = {
    "yang", "dan", "di", "ke", "dari", "ini", "itu", "ada", "untuk", "dengan",
    "pada", "ya", "yah", "iya", "aja", "saja", "gak", "ga", "nggak", "enggak",
    "tidak", "bisa", "kalau", "kalo", "sama", "tapi", "terus", "kayak", "kaya",
    "jadi", "lagi", "udah", "sudah", "mau", "nih", "tuh", "kan", "sih", "dong",
    "deh", "kok", "nah", "apa", "aku", "gue", "gua", "lu", "lo", "kamu",
    "kita", "dia", "mereka", "bro", "guys", "bang", "mas", "kak", "cuy", "rek",
    "sini", "situ", "sana", "dulu", "gitu", "gini", "banget", "bgt", "biar",
    "the", "and", "that", "this", "for", "with", "you", "are", "was", "have",
    "from", "just", "like", "not", "but", "what", "when", "here", "there", "yeah",
    "okay", "right", "now", "well", "man", "dude",
}

# Genuine retention hook phrases (avoid bare "guys"/"bro" which match mundane chatter)
HOOK_OPENERS = [
    "kalian tau", "kalian tahu", "tau gak", "tahu nggak", "pernah gak",
    "pernah nggak", "jujur", "sumpah", "dengerin", "eh dengerin", "bayangin",
    "jadi gini", "ceritanya", "menurut gue", "menurut gua", "menurut aku",
    "rahasianya", "fakta", "masalahnya", "kenapa sih", "kok bisa", "liat nih",
    "lihat ini", "coba lihat", "jangan pernah", "hati-hati", "seriusan",
    "demi apa", "beneran", "parah banget", "gila sih", "tunggu dulu",
    "gak nyangka", "nggak nyangka", "ternyata", "padahal", "bayangkan",
    "listen", "honestly", "imagine", "did you know", "never", "watch this",
    "look at this", "the reason", "unpopular opinion", "plot twist", "no way",
    "you won't believe", "wait a second",
]

# Weak/boring/logistical openers we want to skip or penalize
FILLER_OPENERS = {
    "oke", "ok", "hmm", "emm", "eh", "anu", "ya", "iya", "nah", "terus",
    "halo", "thank you", "terima kasih", "makasih", "welcome", "selamat datang",
    "bentar", "tunggu bentar", "cek", "tes", "uh", "um", "sip", "yuk",
    "di sini", "di situ", "mana nih", "buka dulu",
}

LOGISTICAL_PATTERNS = [
    r"^(di sini|di situ|mana nih|buka dulu|bentar ya|tunggu bentar|cek mic|cek suara)\b",
    r"\b(caranya buka|cara buka|where'?s my|mana barang|buka youtube dulu|suara aman|kedengeran gak)\b",
    r"^(oke guys|halo guys|yo bro|di sini bro|wait bro|oke bro)[,.\s!?]*$",
]

# Market Content Archetypes (Indonesian + English streamer market)
MARKET_ARCHETYPES: dict[str, dict[str, Any]] = {
    "comedy": {
        "label": "Lucu / Roasting / Ngakak",
        "hashtags": ["#ngakak", "#klipstreamer", "#lucu", "#komedi", "#fyp"],
        "keywords": {
            "ngakak", "kocak", "lawak", "lucu", "ketawa", "wkwk", "haha", "roasting",
            "becanda", "bercanda", "goblok", "tolol", "bodoh", "bego", "aneh", "halu",
            "cringe", "bocil", "zonk", "apes", "sialan", "malu", "ketauan", "ketahuan",
            "prank", "troll", "trolling", "meme", "absurd", "receh", "kacau", "rusak",
            "berantakan", "hancur", "dimarahin", "ngamuk", "kesel", "emosi",
            "funny", "hilarious", "lmao", "roast", "stupid", "clown", "joke", "laugh",
            "chaos", "destroy", "destroyed", "prank",
        },
    },
    "story": {
        "label": "Opini / Curhat / Storytelling",
        "hashtags": ["#storytime", "#opini", "#relatable", "#podcastindo", "#fyp"],
        "keywords": {
            "jujur", "fakta", "sebenarnya", "realita", "masalahnya", "cerita", "ceritanya",
            "pengalaman", "waktu itu", "pernah", "menurut", "opini", "netizen",
            "toxic", "drama", "viral", "kontroversi", "pacar", "mantan", "cewek", "cowok",
            "nikah", "keluarga", "orang tua", "duit", "uang", "gaji", "kerja", "kuliah",
            "sekolah", "hidup", "capek", "stres", "mental", "sakit hati", "sukses",
            "gagal", "nyesel", "menyesal", "rahasia", "tips", "pelajaran", "saran",
            "klarifikasi", "alasan", "izin", "janji", "kecewa", "kaget", "shock",
            "honestly", "story", "truth", "advice", "toxic", "relationship", "money", "life",
        },
    },
    "gaming": {
        "label": "Gaming / Hype / Horor",
        "hashtags": ["#gamingindo", "#streamerindo", "#clutch", "#momenepic", "#fyp"],
        "keywords": {
            "anjir", "anjay", "gila", "parah", "mampus", "kaget", "astaga", "ya ampun",
            "gokil", "buset", "waduh", "mati", "menang", "kalah", "hoki", "curang",
            "cheater", "panik", "lari", "awas", "tolong", "setan", "hantu", "serem",
            "seram", "jumpscare", "horor", "clutch", "ace", "kill", "headshot", "boss",
            "rank", "ranked", "lose streak", "comeback", "gg", "insane", "crazy",
            "no way", "wtf", "omg", "scared", "panic", "dead", "win", "boom", "meledak",
            "pecah", "hancurin", "hancur", "challenge", "ekstrem", "bahaya",
        },
    },
}

PAYOFF_CUES = {
    "ternyata", "akhirnya", "ujung-ujungnya", "eh taunya", "eh tahunya", "langsung",
    "mampus", "menang", "kalah", "ngakak", "parah", "gila", "anjir", "sumpah",
    "plot twist", "gak nyangka", "nggak nyangka", "beneran", "serius", "mantap",
    "pecah", "auto", "meledak", "hancur", "rusak", "kacau", "astaga", "waduh",
    "literally", "actually", "insane", "crazy", "no way", "boom", "destroyed",
}

# Rules Compliance Guardrail (MotionKlip / Brand Campaign anti-rejection filter)
UNSAFE_RISK_TERMS = {
    "kontol", "memek", "ngentot", "jancok", "jancuk", "bangsat", "bajingan",
    "asu", "perek", "lonte", "pelacur", "bokep", "porno", "judol", "slot gacor",
    "judi online", "zeus slot", "penipu", "scam", "bunuh diri", "narkoba",
    "sabu", "ganja", "kafir", "rasis", "fuck", "motherfucker", "bitch", "porn",
}


def _check_content_safety(full_text: str) -> tuple[str, str, int]:
    """Check transcript against brand/MotionKlip rules (heavy profanity, gambling, NSFW, SARA)."""
    lower = full_text.lower()
    tokens = set(_tokenize(lower))
    flagged: list[str] = []
    for term in UNSAFE_RISK_TERMS:
        if " " in term:
            if term in lower:
                flagged.append(term)
        elif term in tokens:
            flagged.append(term)
    if not flagged:
        return "safe", "", 0
    preview = ", ".join(flagged[:3])
    note = f"Cek rules campaign: terdeteksi kata sensitif/kasar ({preview})"
    return "warning", note, len(flagged)


def _tokenize(text: str) -> list[str]:
    return [w for w in re.findall(r"[a-zA-Z0-9']+", text.lower()) if len(w) > 1]


def _content_tokens(text: str) -> set[str]:
    return {w for w in _tokenize(text) if w not in STOPWORDS and len(w) > 2}


def _is_logistical_opener(text: str) -> bool:
    cleaned = re.sub(r"\s+", " ", text.lower()).strip()
    if len(cleaned) < 6:
        return True
    for pat in LOGISTICAL_PATTERNS:
        if re.search(pat, cleaned):
            return True
    return False


def detect_audio_peaks(
    wav_path: Path,
    window_sec: float = 0.5,
) -> dict[str, Any]:
    """Compute 0.5s RMS energy & local z-score reaction profile across the full video."""
    with wave.open(str(wav_path), "rb") as wf:
        sr = wf.getframerate()
        n_channels = wf.getnchannels()
        n_frames = wf.getnframes()
        raw = wf.readframes(n_frames)

    samples = np.frombuffer(raw, dtype=np.int16).astype(np.float32) / 32768.0
    if n_channels > 1:
        samples = samples.reshape(-1, n_channels).mean(axis=1)

    step = max(1, int(sr * window_sec))
    n_bins = max(1, len(samples) // step)
    trimmed = samples[: n_bins * step].reshape(n_bins, step)
    rms = np.sqrt(np.mean(trimmed**2, axis=1) + 1e-12)

    median = float(np.median(rms))
    std = float(np.std(rms)) + 1e-6
    p95 = float(np.percentile(rms, 95)) + 1e-6

    norm = np.clip((rms / p95) * 100.0, 0.0, 100.0)
    global_z = (rms - median) / std

    # Local contrast z-score against surrounding ~60s rolling baseline
    # (critical for 2-hour streams where mic gain or game volume shifts over time!)
    local_win = max(20, int(60.0 / window_sec))
    kernel = np.ones(local_win, dtype=np.float32) / local_win
    local_mean = np.convolve(rms, kernel, mode="same")
    local_sq = np.convolve(rms**2, kernel, mode="same")
    local_std = np.sqrt(np.maximum(1e-8, local_sq - local_mean**2))
    local_z = (rms - local_mean) / (local_std + 1e-5)

    # Blended reaction z-score
    blended_z = 0.55 * local_z + 0.45 * global_z

    peaks: list[dict[str, float]] = []
    for idx, (z, score) in enumerate(zip(blended_z, norm)):
        if z >= 1.2 and score >= 42.0:
            peaks.append(
                {
                    "time": round(idx * window_sec, 2),
                    "score": round(float(score), 1),
                    "z": round(float(z), 2),
                }
            )

    vis_step = max(1, len(norm) // 240)
    timeline = [
        {"t": round(i * window_sec, 1), "v": round(float(np.max(norm[i : i + vis_step])), 1)}
        for i in range(0, len(norm), vis_step)
    ]

    return {
        "window_sec": window_sec,
        "duration": round(len(samples) / sr, 2),
        "rms_norm": norm.tolist(),
        "z_scores": blended_z.tolist(),
        "peaks": peaks,
        "timeline": timeline,
    }


def _heatmap_score_in_range(heatmap: list[dict[str, Any]], start: float, end: float) -> float:
    if not heatmap:
        return 0.0
    vals = [
        float(h.get("value", 0.0))
        for h in heatmap
        if float(h.get("end_time", 0.0)) >= start and float(h.get("start_time", 0.0)) <= end
    ]
    if not vals:
        return 0.0
    return round(min(100.0, max(vals) * 100.0), 1)


def _audio_metrics_in_range(
    audio_analysis: dict[str, Any], start: float, end: float
) -> tuple[float, float, bool]:
    """Return (rms_hype_score, reaction_spike_score, has_big_reaction)."""
    rms_norm = audio_analysis.get("rms_norm") or []
    z_scores = audio_analysis.get("z_scores") or []
    w_sec = float(audio_analysis.get("window_sec") or 0.5)
    b0 = max(0, int(start / w_sec))
    b1 = min(len(rms_norm), int(end / w_sec))
    if b1 <= b0:
        return 0.0, 0.0, False

    win = rms_norm[b0:b1]
    peak = max(win)
    avg = sum(win) / len(win)
    rms_score = min(100.0, 0.55 * peak + 0.45 * avg)

    if z_scores and b1 <= len(z_scores):
        z_win = z_scores[b0:b1]
        max_z = max(z_win)
        spike_bins = sum(1 for z in z_win if z >= 1.35)
        # Dynamic contrast: bursts of laughter/screaming/excitement inside clip
        z_range = max_z - min(z_win)
        reaction = min(100.0, max(0.0, (max_z * 26.0) + min(28.0, spike_bins * 4.5) + min(18.0, z_range * 4.0)))
        has_big_reaction = max_z >= 1.9 or spike_bins >= 4
    else:
        reaction = rms_score * 0.8
        has_big_reaction = peak >= 82.0

    return round(rms_score, 2), round(reaction, 2), has_big_reaction


def _is_filler_segment(text: str) -> bool:
    t = re.sub(r"[^a-zA-Z0-9\s]", "", text.lower()).strip()
    if not t:
        return True
    words = t.split()
    if len(words) <= 2 and all(w in FILLER_OPENERS or w in STOPWORDS for w in words):
        return True
    return t in FILLER_OPENERS


def _is_sentence_end(text: str) -> bool:
    t = text.strip()
    return bool(t) and t[-1] in ".!?"


def _build_corpus_idf(segments: list[dict[str, Any]], slice_sec: float = 30.0) -> dict[str, float]:
    """Compute IDF across 30s slices of the full video to down-weight repetitive streamer tics."""
    slices: dict[int, set[str]] = {}
    for s in segments:
        bucket = int(float(s["start_time"]) // slice_sec)
        toks = _content_tokens(s["text"])
        if toks:
            slices.setdefault(bucket, set()).update(toks)
    num_docs = max(1, len(slices))
    df: Counter[str] = Counter()
    for toks in slices.values():
        for w in toks:
            df[w] += 1
    return {w: math.log((num_docs + 1.0) / (cnt + 1.0)) + 1.0 for w, cnt in df.items()}


def _score_topic_distinctiveness(full_text: str, idf: dict[str, float]) -> float:
    """Reward clips with rich, concrete, distinctive vocabulary rather than repetitive filler."""
    tokens = [w for w in _tokenize(full_text) if w not in STOPWORDS and len(w) > 2]
    if len(tokens) < 4:
        return 12.0
    unique = set(tokens)
    # Lexical diversity ratio (penalizes repeating the same 3 words over and over)
    diversity = len(unique) / max(1, len(tokens))
    # Top distinctive keywords by IDF
    idf_vals = sorted((idf.get(w, 1.5) for w in unique), reverse=True)
    top_k = idf_vals[:8]
    mean_top_idf = sum(top_k) / max(1, len(top_k))
    # Map typical IDF [1.2..4.5] + unique count + diversity into [10..100]
    richness = min(1.0, len(unique) / 22.0)
    idf_norm = min(1.0, max(0.0, (mean_top_idf - 1.0) / 3.0))
    score = 18.0 + (42.0 * idf_norm) + (24.0 * richness) + (16.0 * min(1.0, diversity / 0.65))
    return round(max(0.0, min(100.0, score)), 2)


def _score_hook_opening(opening_segs: list[dict[str, Any]]) -> tuple[float, bool]:
    """Score the first ~5.5 seconds of the clip: does it genuinely hook viewers immediately?"""
    if not opening_segs:
        return 0.0, False
    first_txt = opening_segs[0]["text"].strip()
    text = " ".join(s["text"].strip() for s in opening_segs).strip()
    lower = text.lower()
    meaningful = _content_tokens(text)

    score = 18.0
    has_strong_hook = False

    # Penalize boring logistical / housekeeping openers strongly
    if _is_filler_segment(first_txt) or _is_logistical_opener(first_txt):
        score -= 22.0

    matched_hooks = [h for h in HOOK_OPENERS if h in lower]
    if matched_hooks and len(meaningful) >= 3:
        score += min(32.0, 22.0 + (len(matched_hooks) - 1) * 7.0)
        has_strong_hook = True
    elif matched_hooks:
        score += 10.0

    # Intriguing question with substantive words (avoid "apa sih ini?" or "caranya buka?")
    if "?" in text:
        if len(meaningful) >= 4 and not _is_logistical_opener(first_txt):
            score += 18.0
            has_strong_hook = True
        else:
            score += 4.0

    if "!" in text:
        score += 14.0
        if len(meaningful) >= 3:
            has_strong_hook = True

    # Substantive information right in the opening 5 seconds
    if len(meaningful) >= 6:
        score += 18.0
    elif len(meaningful) >= 4:
        score += 10.0
    elif len(meaningful) <= 1:
        score -= 16.0

    # Numbers / comparisons / dramatic contrast in opening are strong retention hooks
    if re.search(r"\b\d+\b", text) or any(w in lower for w in ("pertama", "terakhir", "paling", "cuma", "sampai", "langsung")):
        score += 8.0

    return round(max(0.0, min(100.0, score)), 2), has_strong_hook


def _score_market_relevance(
    full_text: str,
    market_style: str,
    focus_terms: list[str],
) -> tuple[float, str, list[str], list[str]]:
    """Evaluate how appealing the spoken content is for TikTok / Shorts / Reels audiences."""
    lower = full_text.lower()
    tokens = set(_tokenize(lower))

    cat_scores: dict[str, float] = {}
    cat_hits: dict[str, list[str]] = {}

    for cat_key, meta in MARKET_ARCHETYPES.items():
        hits: list[str] = []
        for kw in meta["keywords"]:
            if " " in kw:
                if kw in lower:
                    hits.append(kw)
            elif kw in tokens:
                hits.append(kw)
        weight = 1.0
        if market_style != "auto":
            weight = 1.45 if cat_key == market_style else 0.72
        # Diminishing returns curve so 1 hit != 6 hits and doesn't saturate immediately
        raw_cat = 100.0 * (1.0 - math.exp(-0.32 * len(hits))) * weight
        cat_scores[cat_key] = min(100.0, raw_cat)
        cat_hits[cat_key] = hits

    best_cat = max(cat_scores, key=lambda k: cat_scores[k])
    best_cat_score = cat_scores[best_cat]
    if best_cat_score < 14.0:
        best_cat = market_style if market_style != "auto" else "story"

    # Strong boost if user entered custom focus keywords or campaign brief matched
    focus_hits = [ft for ft in focus_terms if ft in lower]
    focus_bonus = min(48.0, len(focus_hits) * 24.0)

    other_max = max((v for k, v in cat_scores.items() if k != best_cat), default=0.0)
    total = min(100.0, best_cat_score * 0.78 + other_max * 0.22 + focus_bonus)

    all_hits = focus_hits + cat_hits.get(best_cat, [])
    return round(total, 2), best_cat, all_hits[:5], focus_hits


def _score_narrative_arc(
    window_segs: list[dict[str, Any]],
    duration: float,
) -> tuple[float, float, list[str]]:
    """
    Score narrative completeness & conversational momentum:
    - Setup -> Escalation / Payoff
    - Topic cohesion across segments
    - Energetic conversational rhythm without boring dead-air gaps
    """
    if not window_segs:
        return 0.0, 0.0, []

    n = len(window_segs)
    mid = max(1, n // 2)
    first_half = " ".join(s["text"] for s in window_segs[:mid])
    second_half = " ".join(s["text"] for s in window_segs[mid:])

    # 1. Payoff & escalation in second half
    second_lower = second_half.lower()
    payoff_hits = [p for p in PAYOFF_CUES if p in second_lower]
    arc_score = 22.0 + min(36.0, len(payoff_hits) * 12.0)

    # Emotional/exclamation escalation in second half
    excl_second = second_half.count("!")
    if excl_second >= 2:
        arc_score += 14.0
    elif excl_second == 1:
        arc_score += 7.0

    # Question in first half answered/resolved in second half
    if "?" in first_half and len(_tokenize(second_half)) >= 14:
        arc_score += 14.0

    # Clean closing punctuation at end of clip
    if _is_sentence_end(window_segs[-1]["text"]):
        arc_score += 10.0

    # Topic cohesion: shared content words between first & second half
    t1 = _content_tokens(first_half)
    t2 = _content_tokens(second_half)
    if t1 and t2:
        overlap = len(t1 & t2)
        if overlap >= 3:
            arc_score += 16.0
        elif overlap == 2:
            arc_score += 11.0
        elif overlap == 1:
            arc_score += 5.0

    # 2. Speech flow & dead-air penalty
    total_words = sum(len(_tokenize(s["text"])) for s in window_segs)
    wps = total_words / max(1.0, duration)

    max_gap = 0.0
    total_silence = 0.0
    for i in range(1, len(window_segs)):
        gap = max(0.0, float(window_segs[i]["start_time"]) - float(window_segs[i - 1]["end_time"]))
        max_gap = max(max_gap, gap)
        if gap > 1.0:
            total_silence += gap

    # Ideal streamer conversational pacing: 1.9 - 4.4 words/sec
    if 2.0 <= wps <= 4.4:
        flow_score = 90.0
    elif 1.4 <= wps < 2.0 or 4.4 < wps <= 5.5:
        flow_score = 70.0
    elif 0.9 <= wps < 1.4:
        flow_score = 45.0
    else:
        flow_score = 25.0

    if max_gap > 3.5:
        flow_score -= 32.0
    elif max_gap > 2.2:
        flow_score -= 15.0
    if total_silence / max(1.0, duration) > 0.22:
        flow_score -= 22.0

    notes: list[str] = []
    if payoff_hits:
        notes.append("Ada punchline/klimaks")
    if max_gap <= 1.6 and wps >= 2.1:
        notes.append("Ritme padat")

    return round(min(100.0, arc_score), 2), round(max(0.0, min(100.0, flow_score)), 2), notes


def _build_market_title_and_caption(
    window_segs: list[dict[str, Any]],
    cat_key: str,
    matched_kw: list[str],
    idx: int,
    mandatory_hashtags: str = "",
) -> tuple[str, str, str]:
    """Generate a catchy social-media title, hook quote, and ready-to-paste caption + exact mandatory campaign hashtags."""
    best_line = ""
    best_score = -999.0
    for i, s in enumerate(window_segs):
        t = re.sub(r"\s+", " ", s["text"]).strip()
        if len(t) < 14 or _is_filler_segment(t):
            continue
        tl = t.lower()
        meaningful = _content_tokens(t)
        sc = float(len(meaningful)) * 2.2
        if _is_logistical_opener(t):
            sc -= 10.0
        if i <= 2:
            sc += 3.0
        if any(h in tl for h in HOOK_OPENERS):
            sc += 6.0
        sc += sum(3.5 for kw in matched_kw if kw in tl)
        if "?" in t and len(meaningful) >= 3:
            sc += 3.5
        if "!" in t:
            sc += 3.5
        if 24 <= len(t) <= 72:
            sc += 4.0
        if sc > best_score:
            best_score = sc
            best_line = t

    hook_quote = best_line or (window_segs[0]["text"].strip() if window_segs else "")
    cleaned = re.sub(r"\s+", " ", hook_quote).strip(" ,.-")
    if len(cleaned) >= 10:
        if len(cleaned) > 62:
            cleaned = cleaned[:59].rsplit(" ", 1)[0] + "..."
        title = cleaned[0].upper() + cleaned[1:]
    else:
        title = f"{MARKET_ARCHETYPES[cat_key]['label']} #{idx}"

    req_tags = [
        (t if t.startswith("#") else f"#{t}")
        for t in re.split(r"[\s,]+", mandatory_hashtags or "")
        if t.strip()
    ]

    all_text = " ".join(s["text"] for s in window_segs)
    freq = Counter(_content_tokens(all_text))
    dynamic_tags = [
        f"#{w}"
        for w, _ in freq.most_common(4)
        if w.isalpha() and 4 <= len(w) <= 14
    ][:2]
    base_tags = MARKET_ARCHETYPES[cat_key]["hashtags"]

    seen_lower: set[str] = set()
    ordered_tags: list[str] = []
    for tg in [*req_tags, *dynamic_tags, *base_tags]:
        tl = tg.lower()
        if tl not in seen_lower:
            seen_lower.add(tl)
            ordered_tags.append(tg)
    hashtags = " ".join(ordered_tags[:10])

    caption = f'"{title}" — Gimana menurut kalian? 👇\n\n{hashtags}'
    return title, hook_quote[:140], caption


def _is_too_close(cand: dict[str, Any], selected: list[dict[str, Any]], min_gap: float) -> bool:
    for s in selected:
        # Check overlap or insufficient temporal breathing room
        if cand["start_time"] < s["end_time"] + min_gap and cand["end_time"] > s["start_time"] - min_gap:
            return True
    return False


def discover_clips_from_transcript(
    segments: list[dict[str, Any]],
    audio_analysis: dict[str, Any],
    heatmap: list[dict[str, Any]],
    max_clips: int = 15,
    min_duration: float = 20.0,
    max_duration: float = 55.0,
    market_style: str = "auto",
    focus_keywords: str = "",
    campaign_brief: str = "",
    campaign_hashtags: str = "",
) -> list[dict[str, Any]]:
    """
    Full-Video Curated Auto-Clipper:
    1. Evaluates clean transcript-bounded candidate windows across 100% of the video.
    2. Scores with continuous floating-point virality (Hook + Market + TF-IDF Topic Richness
       + Narrative Arc + Local Audio Reaction Spikes + YouTube Heatmap) — eliminating tie bias.
    3. Uses 2-phase Stratified Full-Video Curation:
       - Phase 1: Curates the single best highlight from every active time chapter across 0%..100%.
       - Phase 2: Fills remaining slots with the highest-scoring global moments (with chapter
         density caps and adaptive spacing so no 15-minute section hogs all clips).
    """
    if not segments:
        return []

    total_duration = float(audio_analysis.get("duration") or segments[-1]["end_time"])
    first_t = float(segments[0]["start_time"])
    last_t = float(segments[-1]["end_time"])
    active_span = max(1.0, last_t - first_t)

    explicit_focus = [k.strip().lower() for k in re.split(r"[,;\n]+", focus_keywords or "") if k.strip()]
    brief_terms = [w for w in _content_tokens(campaign_brief or "") if len(w) >= 4][:15]
    focus_terms = list(dict.fromkeys([*explicit_focus, *brief_terms]))

    # Corpus-wide TF-IDF across the full video to spot genuinely distinct topics
    idf_map = _build_corpus_idf(segments, slice_sec=30.0)

    # Identify clean, strong starting segment indices across the entire transcript
    start_indices: list[int] = []
    for i, seg in enumerate(segments):
        txt = seg["text"].strip()
        if not txt or _is_filler_segment(txt):
            continue
        if i == 0:
            start_indices.append(i)
            continue
        prev = segments[i - 1]
        gap = float(seg["start_time"]) - float(prev["end_time"])
        prev_ended = _is_sentence_end(prev["text"])
        has_hook = any(h in txt.lower() for h in HOOK_OPENERS)
        if gap >= 0.65 or prev_ended or has_hook or (i % 3 == 0):
            start_indices.append(i)

    # Evaluate natural multi-length windows from every clean start across the entire video
    candidates: list[dict[str, Any]] = []
    ideal_len = (min_duration + max_duration) * 0.55

    for si in start_indices:
        st_time = float(segments[si]["start_time"])
        if total_duration - st_time < min_duration * 0.75:
            continue

        best_end_idx = None
        best_end_bonus = -999.0
        end_options: list[int] = []

        for ei in range(si, len(segments)):
            en_time = float(segments[ei]["end_time"])
            dur = en_time - st_time
            if dur < min_duration:
                continue
            if dur > max_duration:
                break

            next_gap = (
                float(segments[ei + 1]["start_time"]) - en_time
                if ei + 1 < len(segments)
                else 2.0
            )
            end_bonus = 0.0
            if next_gap >= 0.8:
                end_bonus += 15.0
            if _is_sentence_end(segments[ei]["text"]):
                end_bonus += 12.0
            if any(p in segments[ei]["text"].lower() for p in PAYOFF_CUES):
                end_bonus += 14.0
            end_bonus -= abs(dur - ideal_len) * 0.42

            if end_bonus > best_end_bonus:
                best_end_bonus = end_bonus
                best_end_idx = ei
            if next_gap >= 1.2 or _is_sentence_end(segments[ei]["text"]):
                end_options.append(ei)

        if best_end_idx is None:
            continue

        chosen_ends = [best_end_idx]
        for alt in end_options:
            if abs(float(segments[alt]["end_time"]) - float(segments[best_end_idx]["end_time"])) >= 10.0:
                chosen_ends.append(alt)
                break

        for ei in chosen_ends:
            win_segs = segments[si : ei + 1]
            clip_start = max(0.0, float(win_segs[0]["start_time"]) - 0.25)
            next_start = (
                float(segments[ei + 1]["start_time"]) if ei + 1 < len(segments) else total_duration
            )
            clip_end = min(total_duration, float(win_segs[-1]["end_time"]) + 0.6, next_start)
            dur = clip_end - clip_start
            if dur < min_duration * 0.85:
                continue

            opening_segs = [s for s in win_segs if float(s["start_time"]) <= clip_start + 5.5]
            full_text = " ".join(s["text"].strip() for s in win_segs)

            # Skip clips with too little actual spoken substance
            if len(_content_tokens(full_text)) < 5:
                continue

            hook_score, has_strong_hook = _score_hook_opening(opening_segs)
            market_score, cat_key, matched_kw, focus_hits = _score_market_relevance(
                full_text, market_style, focus_terms
            )
            topic_score = _score_topic_distinctiveness(full_text, idf_map)
            arc_score, flow_score, arc_notes = _score_narrative_arc(win_segs, dur)
            audio_rms, audio_reaction, has_big_reaction = _audio_metrics_in_range(
                audio_analysis, clip_start, clip_end
            )
            hm_score = _heatmap_score_in_range(heatmap, clip_start, clip_end)

            transcript_composite = (
                0.28 * hook_score
                + 0.30 * market_score
                + 0.18 * topic_score
                + 0.16 * arc_score
                + 0.08 * flow_score
            )
            # Combine local audio reaction dynamics + RMS + YouTube Most Replayed heatmap
            audio_combined = 0.65 * audio_reaction + 0.35 * audio_rms
            confirm_score = max(audio_combined, hm_score) if heatmap else audio_combined

            # Balanced multimodal score (74% Transcript Intelligence, 26% Audio Reaction/Heatmap)
            raw_viral = 0.74 * transcript_composite + 0.26 * confirm_score

            # Boost when explicit focus keywords / campaign brief matched
            if focus_hits:
                raw_viral += min(16.0, 10.0 + len(focus_hits) * 3.0)
            # Synergy boost when strong hook + strong audio reaction coincide
            if has_strong_hook and has_big_reaction:
                raw_viral += 5.5
            if hm_score >= 70.0:
                raw_viral += 6.0

            # Brand/MotionKlip safety check
            safety_status, safety_notes, risk_count = _check_content_safety(full_text)
            if risk_count > 0:
                raw_viral = max(15.0, raw_viral - min(20.0, risk_count * 7.5))

            reasons: list[str] = []
            if has_strong_hook:
                reasons.append("Hook awal kuat")
            if has_big_reaction:
                reasons.append("Lonjakan reaksi/tawa")
            if hm_score >= 65:
                reasons.append("Most Replayed YT")
            if focus_hits:
                reasons.append(f"Fokus: {', '.join(focus_hits[:2])}")
            elif matched_kw:
                reasons.append(f"Topik: {', '.join(matched_kw[:2])}")
            reasons.extend(arc_notes[:1])
            if not reasons:
                reasons.append(MARKET_ARCHETYPES[cat_key]["label"])

            candidates.append(
                {
                    "start_time": round(clip_start, 2),
                    "end_time": round(clip_end, 2),
                    "mid_time": 0.5 * (clip_start + clip_end),
                    "raw_score": round(raw_viral, 4),
                    "transcript_score": int(round(min(99, max(20, transcript_composite)))),
                    "audio_hype_score": int(round(min(99, max(0, audio_combined)))),
                    "heatmap_score": int(round(hm_score)),
                    "category": MARKET_ARCHETYPES[cat_key]["label"],
                    "cat_key": cat_key,
                    "matched_kw": matched_kw,
                    "win_segs": win_segs,
                    "safety_status": safety_status,
                    "safety_notes": safety_notes,
                    "reason": " • ".join(reasons[:3]),
                }
            )

    if not candidates:
        return []

    # Calibrate display viral_score (52..97) using continuous percentile + absolute quality
    # so clips are clearly differentiated and never stuck in flat ties like 58/59/60.
    raw_vals = np.array([c["raw_score"] for c in candidates], dtype=np.float32)
    p25 = float(np.percentile(raw_vals, 25))
    p95 = float(np.percentile(raw_vals, 95))
    span = max(8.0, p95 - p25)
    for c in candidates:
        rel = (c["raw_score"] - p25) / span  # ~0 at p25, ~1 at p95
        calibrated = 55.0 + 39.0 * max(-0.25, min(1.08, rel))
        # Keep slight anchoring to raw quality so poor videos don't artificially hit 96
        anchored = 0.65 * calibrated + 0.35 * min(96.0, c["raw_score"] * 1.15)
        c["viral_score"] = int(round(max(42, min(98, anchored))))

    # -----------------------------------------------------------------------
    # 2-Phase Stratified Full-Video Curation
    # -----------------------------------------------------------------------
    # Determine number of temporal chapters spanning 0%..100% of the active video
    if active_span >= 3600:
        target_chapters = min(max_clips, max(8, min(14, int(round(active_span / 450.0)))))
    elif active_span >= 1200:
        target_chapters = min(max_clips, max(5, min(10, int(round(active_span / 300.0)))))
    else:
        target_chapters = min(max_clips, max(3, min(6, int(round(active_span / 150.0)))))
    num_chapters = max(1, min(max_clips, target_chapters))
    chapter_len = active_span / num_chapters

    # Adaptive minimum spacing between clips so highlights breathe across the timeline
    avg_slot = active_span / max(1, max_clips)
    min_gap = max(12.0, min(75.0, avg_slot * 0.25))

    # Bucket candidates by chapter
    chapters: dict[int, list[dict[str, Any]]] = {i: [] for i in range(num_chapters)}
    for cand in candidates:
        ch_idx = int((cand["mid_time"] - first_t) / chapter_len)
        ch_idx = max(0, min(num_chapters - 1, ch_idx))
        cand["chapter"] = ch_idx
        chapters[ch_idx].append(cand)

    for ch_idx in chapters:
        chapters[ch_idx].sort(key=lambda c: c["raw_score"], reverse=True)

    # Quality floor so dead/silent chapters aren't forced in
    chapter_quality_floor = float(np.percentile(raw_vals, 40))

    selected: list[dict[str, Any]] = []
    chapter_counts: Counter[int] = Counter()

    # Phase 1: Pick the SINGLE best curated highlight from every chapter across 0%..100%
    # Process chapters ordered by their top candidate's quality so boundary conflicts favor better moments
    chapter_order = sorted(
        (ch for ch, lst in chapters.items() if lst),
        key=lambda ch: chapters[ch][0]["raw_score"],
        reverse=True,
    )
    for ch_idx in chapter_order:
        if len(selected) >= max_clips:
            break
        for cand in chapters[ch_idx]:
            if cand["raw_score"] < chapter_quality_floor:
                break
            if not _is_too_close(cand, selected, min_gap=min_gap * 0.65):
                selected.append(cand)
                chapter_counts[ch_idx] += 1
                break

    # Phase 2: Fill remaining slots with globally highest-scoring moments across the FULL video
    # while capping per-chapter density so one section can't monopolize all clips
    max_per_chapter = max(2, int(math.ceil((max_clips / num_chapters) * 1.85)))
    global_sorted = sorted(candidates, key=lambda c: c["raw_score"], reverse=True)

    for cand in global_sorted:
        if len(selected) >= max_clips:
            break
        if chapter_counts[cand["chapter"]] >= max_per_chapter:
            continue
        if not _is_too_close(cand, selected, min_gap=min_gap):
            selected.append(cand)
            chapter_counts[cand["chapter"]] += 1

    # Phase 3: Gentle fallback if we still have fewer than max_clips (relax gap & chapter cap)
    if len(selected) < max_clips:
        for cand in global_sorted:
            if len(selected) >= max_clips:
                break
            if not _is_too_close(cand, selected, min_gap=8.0):
                selected.append(cand)
                chapter_counts[cand["chapter"]] += 1

    # Sort chronologically and build market-ready titles + captions
    selected.sort(key=lambda c: c["start_time"])
    final_clips: list[dict[str, Any]] = []
    for idx, c in enumerate(selected, start=1):
        title, hook_text, caption_text = _build_market_title_and_caption(
            c["win_segs"], c["cat_key"], c["matched_kw"], idx, mandatory_hashtags=campaign_hashtags
        )
        final_clips.append(
            {
                "title": title,
                "hook_text": hook_text,
                "category": c["category"],
                "caption_text": caption_text,
                "safety_status": c["safety_status"],
                "safety_notes": c["safety_notes"],
                "reason": c["reason"],
                "start_time": c["start_time"],
                "end_time": c["end_time"],
                "viral_score": c["viral_score"],
                "transcript_score": c["transcript_score"],
                "audio_hype_score": c["audio_hype_score"],
                "heatmap_score": c["heatmap_score"],
            }
        )
    return final_clips


def _call_llm_provider(prompt: str, settings: dict[str, str]) -> str:
    provider = settings.get("llm_provider", "local")
    if provider == "gemini" and settings.get("gemini_api_key"):
        key = settings["gemini_api_key"]
        url = f"https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key={key}"
        resp = httpx.post(url, json={"contents": [{"parts": [{"text": prompt}]}]}, timeout=90.0)
        resp.raise_for_status()
        return resp.json()["candidates"][0]["content"]["parts"][0]["text"]
    if provider == "openai" and settings.get("openai_api_key"):
        base = settings.get("openai_base_url", "https://api.openai.com/v1").rstrip("/")
        resp = httpx.post(
            f"{base}/chat/completions",
            headers={"Authorization": f"Bearer {settings['openai_api_key']}"},
            json={
                "model": settings.get("openai_model", "gpt-4o-mini"),
                "messages": [{"role": "user", "content": prompt}],
                "temperature": 0.4,
            },
            timeout=90.0,
        )
        resp.raise_for_status()
        return resp.json()["choices"][0]["message"]["content"]
    if provider == "ollama":
        base = settings.get("ollama_url", "http://localhost:11434").rstrip("/")
        resp = httpx.post(
            f"{base}/api/generate",
            json={"model": settings.get("ollama_model", "llama3.1"), "prompt": prompt, "stream": False},
            timeout=120.0,
        )
        resp.raise_for_status()
        return resp.json().get("response", "")
    return ""


def refine_clips_with_llm(
    segments: list[dict[str, Any]],
    audio_peaks: list[dict[str, float]],
    settings: dict[str, str],
    max_clips: int = 15,
    min_duration: float = 20.0,
    max_duration: float = 55.0,
    market_style: str = "auto",
) -> list[dict[str, Any]] | None:
    """Optional LLM clip finder that chunks across the FULL video instead of truncating at 600 lines."""
    provider = settings.get("llm_provider", "local")
    if provider == "local" or not segments:
        return None

    chunk_size = 450
    chunks = [segments[i : i + chunk_size] for i in range(0, len(segments), chunk_size)]
    per_chunk = max(2, math.ceil(max_clips / max(1, len(chunks))) + 1)

    all_cleaned: list[dict[str, Any]] = []
    for chunk in chunks:
        c_start = float(chunk[0]["start_time"])
        c_end = float(chunk[-1]["end_time"])
        transcript_lines = [
            f"[{s['start_time']:.1f}-{s['end_time']:.1f}] {s['text']}" for s in chunk
        ]
        chunk_peaks = [
            p["time"]
            for p in sorted(
                (p for p in audio_peaks if c_start <= p["time"] <= c_end),
                key=lambda x: x["score"],
                reverse=True,
            )[:15]
        ]
        prompt = (
            f"Kamu adalah editor klip viral TikTok/Shorts/Reels untuk streamer (fokus market: {market_style}).\n"
            f"Berdasarkan bagian TRANSKRIP ({c_start:.0f}s - {c_end:.0f}s) di bawah, temukan maksimal {per_chunk} klip TERBAIK "
            f"berdurasi {int(min_duration)}-{int(max_duration)} detik yang punya hook kuat di awal, cerita utuh/lucu/relatable, dan penutup pas.\n"
            f"Abaikan obrolan basa-basi atau teknis. Referensi puncak audio (detik): {chunk_peaks}\n\n"
            f"Transkrip:\n" + "\n".join(transcript_lines) + "\n\n"
            "Balas HANYA JSON array valid:\n"
            '[{"title":"Judul hook","category":"Lucu / Opini / Gaming","caption_text":"Caption singkat + hashtag","start_time":12.5,"end_time":48.0,"viral_score":88,"hook_text":"Kalimat pembuka","reason":"Alasan viral"}]'
        )
        raw_text = _call_llm_provider(prompt, settings)
        m = re.search(r"\[[\s\S]*\]", raw_text)
        if not m:
            continue
        parsed = json.loads(m.group(0))
        for item in parsed[:per_chunk]:
            st = float(item.get("start_time", 0))
            en = float(item.get("end_time", st + min_duration))
            if en > st + 5:
                all_cleaned.append(
                    {
                        "title": str(item.get("title") or "Klip Viral")[:90],
                        "category": str(item.get("category") or "Viral Streamer")[:40],
                        "caption_text": str(item.get("caption_text") or "")[:300],
                        "start_time": round(st, 2),
                        "end_time": round(en, 2),
                        "viral_score": int(item.get("viral_score", 80)),
                        "audio_hype_score": 75,
                        "transcript_score": 88,
                        "heatmap_score": 0,
                        "hook_text": str(item.get("hook_text") or "")[:140],
                        "reason": str(item.get("reason") or "Dipilih oleh AI LLM"),
                    }
                )

    if not all_cleaned:
        return None
    all_cleaned.sort(key=lambda c: c["viral_score"], reverse=True)
    selected: list[dict[str, Any]] = []
    for cand in all_cleaned:
        if not _is_too_close(cand, selected, min_gap=8.0):
            selected.append(cand)
            if len(selected) >= max_clips:
                break
    selected.sort(key=lambda c: c["start_time"])
    return selected


def run_hybrid_analysis(
    wav_path: Path,
    segments: list[dict[str, Any]],
    heatmap: list[dict[str, Any]],
    settings: dict[str, str],
    max_clips: int = 15,
    min_duration: float = 20.0,
    max_duration: float = 55.0,
    market_style: str = "auto",
    focus_keywords: str = "",
    campaign_brief: str = "",
    campaign_hashtags: str = "",
    use_llm: bool = False,
    progress_cb: Callable[[float, str], None] | None = None,
) -> dict[str, Any]:
    if not segments:
        raise ValueError(
            "Transkrip belum tersedia! Jalankan '1. Video-to-Text' terlebih dahulu agar Auto-Clipper dapat memotong berdasarkan isi pembicaraan & hook market."
        )

    if progress_cb:
        progress_cb(15.0, "Menganalisis grafik energi & lonjakan reaksi audio di seluruh video...")
    audio_analysis = detect_audio_peaks(wav_path)

    clips: list[dict[str, Any]] | None = None
    engine_used = f"transcript_curated_{market_style}"

    if use_llm and settings.get("llm_provider", "local") != "local":
        if progress_cb:
            progress_cb(50.0, f"Mencari momen terbaik di seluruh video dengan LLM ({settings.get('llm_provider')})...")
        try:
            clips = refine_clips_with_llm(
                segments,
                audio_analysis["peaks"],
                settings,
                max_clips=max_clips,
                min_duration=min_duration,
                max_duration=max_duration,
                market_style=market_style,
            )
            if clips:
                engine_used = f"llm_{settings.get('llm_provider')}"
        except Exception:
            clips = None

    if not clips:
        if progress_cb:
            progress_cb(
                55.0,
                f"Mengkurasi momen terbaik dari seluruh durasi video ({len(segments)} baris transkrip)...",
            )
        clips = discover_clips_from_transcript(
            segments=segments,
            audio_analysis=audio_analysis,
            heatmap=heatmap,
            max_clips=max_clips,
            min_duration=min_duration,
            max_duration=max_duration,
            market_style=market_style,
            focus_keywords=focus_keywords,
            campaign_brief=campaign_brief,
            campaign_hashtags=campaign_hashtags,
        )

    if progress_cb:
        progress_cb(95.0, f"Ditemukan {len(clips)} klip terkurasi mencakup seluruh durasi video!")

    return {
        "engine_used": engine_used,
        "timeline": audio_analysis["timeline"],
        "peaks_count": len(audio_analysis["peaks"]),
        "clips": clips,
    }
