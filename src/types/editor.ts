export type AspectRatioKey = '16:9' | '9:16' | '1:1' | '4:5';

export type TrackType = 'video' | 'overlay' | 'audio' | 'text';

export type ClipKind = 'video' | 'image' | 'audio' | 'text';

export type TextAnimation =
  | 'none'
  | 'fade'
  | 'slide-up'
  | 'slide-down'
  | 'slide-left'
  | 'slide-right'
  | 'zoom';

export type EditorTab =
  | 'media'
  | 'audio'
  | 'text'
  | 'stickers'
  | 'effects'
  | 'transitions'
  | 'filters'
  | 'captions';

export type FitMode = 'fit' | 'fill' | 'actual';

export interface MediaAsset {
  id: string;
  name: string;
  kind: 'video' | 'image' | 'audio';
  mimeType: string;
  /** Live URL usable in DOM/canvas (blob:, data:, or /src/assets/...) */
  src: string;
  /** Storage key if saved in OPFS or IndexedDB */
  storageKey?: string;
  /** True if built-in bundled asset or synthesized audio */
  isBuiltIn?: boolean;
  /** Duration in seconds (default 5s for images) */
  duration: number;
  width?: number;
  height?: number;
  sizeBytes?: number;
  /** Thumbnail data URL */
  thumbnail?: string;
  /** Filmstrip frames for timeline */
  filmstrip?: string[];
  /** Normalized waveform peaks (0..1) */
  waveform?: number[];
  hasAudio?: boolean;
}

export interface TextStyleProps {
  text: string;
  fontFamily: string;
  fontSize: number;
  fontWeight: '400' | '600' | '700' | '800';
  italic: boolean;
  align: 'left' | 'center' | 'right';
  color: string;
  strokeColor: string;
  strokeWidth: number;
  shadowEnabled: boolean;
  shadowColor: string;
  shadowBlur: number;
  backgroundEnabled: boolean;
  backgroundColor: string;
  backgroundOpacity: number;
  backgroundPadding: number;
  backgroundRadius: number;
  lineHeight: number;
  letterSpacing: number;
  animIn: TextAnimation;
  animInDuration: number;
  animOut: TextAnimation;
  animOutDuration: number;
  preset?: 'title' | 'subtitle' | 'karaoke' | 'lower-third' | 'caption';
}

export interface ClipAdjustments {
  brightness: number; // 0..200, default 100
  contrast: number;   // 0..200, default 100
  saturation: number; // 0..200, default 100
  blur: number;       // 0..20, default 0
  sepia: number;      // 0..100, default 0
  grayscale: number;  // 0..100, default 0
}

export interface ClipProps {
  // Spatial transform (normalized offset -1..1 relative to canvas half-dimensions or percentage)
  x: number;        // -100..100 (% of canvas width)
  y: number;        // -100..100 (% of canvas height)
  scale: number;    // 0.1..4
  rotation: number; // -180..180 degrees
  flipH: boolean;
  flipV: boolean;
  opacity: number;  // 0..1
  // Media fit for video/image
  fit: 'cover' | 'contain';
  // Playback & audio
  speed: number;    // 0.25..4
  volume: number;   // 0..2 (1 = 100%)
  muted: boolean;
  fadeIn: number;   // seconds
  fadeOut: number;  // seconds
  // Basic canvas adjustments (also used for visual polish)
  adjust: ClipAdjustments;
  // Optional text properties
  text?: TextStyleProps;
}

export interface TimelineClip {
  id: string;
  kind: ClipKind;
  mediaId?: string;
  name: string;
  /** Resolved source URL at runtime (blank for text clips) */
  src: string;
  /** Timeline start time in seconds */
  start: number;
  /** Visible timeline duration in seconds (affected by speed) */
  duration: number;
  /** Source media trim-in time in seconds */
  in: number;
  /** Source media trim-out time in seconds */
  out: number;
  /** Source media total duration in seconds */
  sourceDuration: number;
  props: ClipProps;
}

export interface TimelineTrack {
  id: string;
  name: string;
  type: TrackType;
  muted: boolean;
  hidden: boolean;
  locked: boolean;
  clips: TimelineClip[];
}

export interface ProjectCanvas {
  w: number;
  h: number;
  fps: number;
  aspectRatio: AspectRatioKey;
  backgroundColor: string;
}

export interface EditorProject {
  version: number;
  id: string;
  name: string;
  canvas: ProjectCanvas;
  tracks: TimelineTrack[];
  media: MediaAsset[];
  updatedAt: number;
}

export const ASPECT_RATIO_PRESETS: Record<AspectRatioKey, { w: number; h: number; label: string }> = {
  '16:9': { w: 1920, h: 1080, label: '16:9' },
  '9:16': { w: 1080, h: 1920, label: '9:16' },
  '1:1': { w: 1080, h: 1080, label: '1:1' },
  '4:5': { w: 1080, h: 1350, label: '4:5' },
};

export const DEFAULT_ADJUSTMENTS: ClipAdjustments = {
  brightness: 100,
  contrast: 100,
  saturation: 100,
  blur: 0,
  sepia: 0,
  grayscale: 0,
};

export function createDefaultClipProps(overrides: Partial<ClipProps> = {}): ClipProps {
  return {
    x: 0,
    y: 0,
    scale: 1,
    rotation: 0,
    flipH: false,
    flipV: false,
    opacity: 1,
    fit: 'cover',
    speed: 1,
    volume: 1,
    muted: false,
    fadeIn: 0,
    fadeOut: 0,
    adjust: { ...DEFAULT_ADJUSTMENTS, ...(overrides.adjust || {}) },
    ...overrides,
  };
}

export interface ExportSettings {
  preset?: 'story' | 'custom';
  resolution: '480p' | '720p' | '1080p';
  fps: 24 | 30 | 60;
  bitrateMbps: number;
  quality?: 'compact' | 'balanced' | 'high';
  forceWidth?: number;
  forceHeight?: number;
  audioBitrateKbps?: number;
  fileSuffix?: string;
}

export interface ExportProgress {
  phase: 'preparing' | 'rendering' | 'audio' | 'finalizing' | 'done' | 'error' | 'cancelled';
  percent: number;
  currentFrame: number;
  totalFrames: number;
  etaSeconds: number;
  message: string;
  format?: 'mp4' | 'webm';
}
