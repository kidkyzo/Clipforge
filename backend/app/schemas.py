from typing import Any, Literal
from pydantic import BaseModel, Field


class CropBox(BaseModel):
    x: float = Field(ge=0.0, le=1.0)
    y: float = Field(ge=0.0, le=1.0)
    w: float = Field(gt=0.02, le=1.0)
    h: float = Field(gt=0.02, le=1.0)


SubtitleStyleType = Literal[
    "viral_yellow",
    "lime_box",
    "kertas_sobek",
    "estetik",
    "glitch",
    "polaroid",
    "split_tone",
    "neon_cyan",
    "hormozi_pop",
    "red_alert",
    "gold_luxury",
    "comic_pop",
    "bracket_focus",
    "karaoke_pill",
    "purple_hype",
    "clean_white",
]

HookStyleType = Literal[
    "classic_dark",
    "kertas_sobek",
    "lime_box",
    "estetik",
    "glitch",
    "polaroid",
    "red_breaking",
    "split_tape",
]

LayoutModeType = Literal[
    "split_screen",
    "podcast_split",
    "talking_head",
    "center",
    "blur_fit",
]

EnhancePresetType = Literal[
    "none",
    "viral_punch",
    "gaming_hdr",
    "aesthetic_warm",
    "dark_moody",
]

FrameBorderType = Literal[
    "none",
    "neon_lime",
    "neon_cyan",
    "white_clean",
    "polaroid",
    "gold_glow",
]

MarqueeStyleType = Literal[
    "lime_dark",
    "red_breaking",
    "white_minimal",
    "cyber_cyan",
]

TextWatermarkModeType = Literal[
    "static_corner",
    "drifting",
    "diagonal_subtle",
    "center_subtle",
]


class ReframeConfig(BaseModel):
    aspect_ratio: Literal["9:16", "16:9", "1:1", "4:5"] = "9:16"
    mode: LayoutModeType = "split_screen"
    facecam_box: CropBox = Field(
        default_factory=lambda: CropBox(x=0.72, y=0.65, w=0.26, h=0.32)
    )
    gameplay_box: CropBox = Field(
        default_factory=lambda: CropBox(x=0.15, y=0.05, w=0.70, h=0.90)
    )
    split_ratio: float = Field(default=0.36, ge=0.2, le=0.65)
    split_divider: bool = True
    burn_subtitles: bool = True
    subtitle_style: SubtitleStyleType = "viral_yellow"
    show_hook_banner: bool = True
    hook_style: HookStyleType = "classic_dark"
    hook_banner_text: str = ""
    hook_banner_duration: float = Field(default=4.0, ge=1.0, le=12.0)
    marquee_enabled: bool = False
    marquee_text: str = ""
    marquee_position: Literal["top", "bottom"] = "top"
    marquee_style: MarqueeStyleType = "lime_dark"
    enhance_preset: EnhancePresetType = "none"
    frame_border: FrameBorderType = "none"
    use_watermark: bool = True
    text_watermark_enabled: bool = False
    text_watermark: str = ""
    text_watermark_mode: TextWatermarkModeType = "drifting"
    text_watermark_opacity: float = Field(default=0.35, ge=0.1, le=0.9)
    anti_copyright_shield: bool = False


class WatermarkConfig(BaseModel):
    enabled: bool = True
    x: float = Field(default=0.5, ge=0.05, le=0.95)
    y: float = Field(default=0.13, ge=0.05, le=0.90)
    scale: float = Field(default=0.28, ge=0.08, le=0.70)
    opacity: float = Field(default=0.9, ge=0.15, le=1.0)


TransitionType = Literal[
    "none",
    "fade",
    "fadeblack",
    "fadewhite",
    "wipeleft",
    "wiperight",
    "slideleft",
    "slideright",
    "smoothleft",
    "smoothright",
    "zoomin",
    "circleopen",
]


class EditorKeyframe(BaseModel):
    id: str
    time: float = Field(ge=0.0)
    zoom: float = Field(default=1.0, ge=0.5, le=2.5)
    pan_x: float = Field(default=0.0, ge=-2.0, le=2.0)
    pan_y: float = Field(default=0.0, ge=-2.0, le=2.0)
    opacity: float = Field(default=1.0, ge=0.0, le=1.0)
    easing: Literal["linear", "ease_in_out"] = "ease_in_out"


class EditorVideoSegment(BaseModel):
    id: str
    source_start: float = Field(ge=0.0)
    source_end: float = Field(gt=0.0)
    speed: float = Field(default=1.0, ge=0.5, le=2.0)
    volume: float = Field(default=1.0, ge=0.0, le=2.0)
    mute: bool = False
    zoom: float = Field(default=1.0, ge=0.5, le=2.5)
    pan_x: float = Field(default=0.0, ge=-2.0, le=2.0)
    pan_y: float = Field(default=0.0, ge=-2.0, le=2.0)
    opacity: float = Field(default=1.0, ge=0.0, le=1.0)
    transition_in: TransitionType = "none"
    transition_duration: float = Field(default=0.4, ge=0.1, le=2.0)
    keyframes: list[EditorKeyframe] = Field(default_factory=list)


class EditorOverlayClip(BaseModel):
    id: str
    track: int = Field(default=2, ge=2, le=6)
    timeline_start: float = Field(default=0.0, ge=0.0)
    source_start: float = Field(ge=0.0)
    source_end: float = Field(gt=0.0)
    speed: float = Field(default=1.0, ge=0.5, le=2.0)
    volume: float = Field(default=0.0, ge=0.0, le=2.0)
    mute: bool = True
    zoom: float = Field(default=1.0, ge=0.5, le=2.5)
    pan_x: float = Field(default=0.0, ge=-2.0, le=2.0)
    pan_y: float = Field(default=0.0, ge=-2.0, le=2.0)
    opacity: float = Field(default=1.0, ge=0.0, le=1.0)
    fade_in: float = Field(default=0.35, ge=0.0, le=3.0)
    fade_out: float = Field(default=0.35, ge=0.0, le=3.0)
    transition_in: Literal["none", "fade", "slideleft", "slideright", "slideup"] = "fade"
    transition_out: Literal["none", "fade", "slideleft", "slideright", "slidedown"] = "fade"
    keyframes: list[EditorKeyframe] = Field(default_factory=list)


class EditorTextOverlay(BaseModel):
    id: str
    text: str
    start: float = Field(ge=0.0)
    end: float = Field(gt=0.0)
    x: float = Field(default=0.5, ge=0.05, le=0.95)
    y: float = Field(default=0.35, ge=0.05, le=0.95)
    font_size: int = Field(default=52, ge=24, le=110)
    color: str = "#FFFFFF"
    bg_color: str = "#000000"
    bold: bool = True


class EditorColorAdjust(BaseModel):
    brightness: float = Field(default=0.0, ge=-0.35, le=0.35)
    contrast: float = Field(default=1.0, ge=0.5, le=1.8)
    saturation: float = Field(default=1.0, ge=0.0, le=2.2)
    preset: Literal["none", "vivid", "cinematic", "warm", "bw"] = "none"


class EditorAudioSettings(BaseModel):
    ext_start: float = Field(default=0.0, ge=0.0)
    ext_volume: float = Field(default=1.0, ge=0.0, le=2.0)
    bgm_start: float = Field(default=0.0, ge=0.0)
    bgm_volume: float = Field(default=0.18, ge=0.0, le=1.0)
    orig_volume: float = Field(default=1.0, ge=0.0, le=2.0)
    fade_in: float = Field(default=0.0, ge=0.0, le=3.0)
    fade_out: float = Field(default=0.0, ge=0.0, le=3.0)


class EditorTimelineConfig(BaseModel):
    enabled: bool = False
    segments: list[EditorVideoSegment] = Field(default_factory=list)
    video_layers: list[EditorOverlayClip] = Field(default_factory=list)
    text_overlays: list[EditorTextOverlay] = Field(default_factory=list)
    color: EditorColorAdjust = Field(default_factory=EditorColorAdjust)
    audio: EditorAudioSettings = Field(default_factory=EditorAudioSettings)
    subtitle_x: float = Field(default=0.5, ge=0.08, le=0.92)
    subtitle_y_margin: int = Field(default=390, ge=80, le=1750)
    subtitle_size: int = Field(default=62, ge=12, le=120)
    subtitle_width: float = Field(default=0.84, ge=0.16, le=0.96)
    subtitle_scale_y: int = Field(default=100, ge=50, le=180)
    hook_banner_x: float = Field(default=0.5, ge=0.08, le=0.92)
    hook_banner_y: float = Field(default=0.18, ge=0.05, le=0.92)
    hook_banner_size: int = Field(default=46, ge=14, le=100)


class UpdateCampaignRequest(BaseModel):
    campaign_name: str | None = None
    campaign_hashtags: str | None = None
    campaign_brief: str | None = None
    campaign_cpm: float | None = None
    campaign_min_views: int | None = None
    campaign_payout_mode: Literal["per_video", "akumulasi"] | None = None
    watermark_config: WatermarkConfig | None = None


class CreateYoutubeProjectRequest(BaseModel):
    url: str
    title: str | None = None
    start_time: str | None = None  # optional HH:MM:SS or MM:SS
    end_time: str | None = None
    max_height: int = 1080


class TranscribeRequest(BaseModel):
    model_size: str | None = None
    language: str | None = None


class AnalyzeRequest(BaseModel):
    max_clips: int = Field(default=15, ge=1, le=50)
    min_duration: float = Field(default=20.0, ge=8.0, le=120.0)
    max_duration: float = Field(default=55.0, ge=15.0, le=180.0)
    market_style: Literal["auto", "comedy", "story", "gaming"] = "auto"
    focus_keywords: str = ""
    use_llm: bool = False  # defaults to local transcript-first market engine


class TranscriptSegmentUpdate(BaseModel):
    text: str
    start_time: float | None = None
    end_time: float | None = None


class CreateClipRequest(BaseModel):
    title: str = "Klip Baru"
    start_time: float
    end_time: float
    reason: str = "Dipilih manual"
    hook_text: str = ""
    reframe: ReframeConfig | None = None


class UpdateClipRequest(BaseModel):
    title: str | None = None
    reason: str | None = None
    hook_text: str | None = None
    start_time: float | None = None
    end_time: float | None = None
    ext_audio_offset: float | None = None
    ext_audio_volume: float | None = None
    orig_audio_volume: float | None = None
    auto_ducking: bool | None = None
    ducking_level: float | None = None
    ext_audio_script: str | None = None
    ext_audio_voice: str | None = None
    bgm_volume: float | None = None
    caption_text: str | None = None
    post_url: str | None = None
    post_views: int | None = None
    claim_status: Literal["draft", "posted", "submitted", "approved", "rejected"] | None = None
    reframe: ReframeConfig | None = None
    editor_config: EditorTimelineConfig | None = None
    selected: bool | None = None


class GenerateTTSRequest(BaseModel):
    provider: Literal["edge_tts", "elevenlabs"] = "edge_tts"
    text: str
    voice_id: str | None = None
    rate: str = "+0%"  # for edge-tts e.g. "+10%", "-5%"
    stability: float = 0.5  # elevenlabs
    similarity_boost: float = 0.75  # elevenlabs


class BatchRenderRequest(BaseModel):
    clip_ids: list[str] | None = None  # if None, renders all selected clips
    apply_reframe: ReframeConfig | None = None  # optionally apply layout to all target clips atomically
    source_clip_id: str | None = None  # preserve active clip's custom hook_banner_text when applying


class RenderClipRequest(BaseModel):
    title: str | None = None
    start_time: float | None = None
    end_time: float | None = None
    reframe: ReframeConfig | None = None
    editor_config: EditorTimelineConfig | None = None


class CreatePresetRequest(BaseModel):
    name: str
    config: ReframeConfig


class UpdateSettingsRequest(BaseModel):
    settings: dict[str, Any]
