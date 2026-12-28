import type { ClipAdjustments, EditorProject, TextAnimation, TimelineClip } from '../types/editor';

export function getProjectDuration(project: EditorProject): number {
  let maxEnd = 0;
  for (const track of project.tracks) {
    for (const clip of track.clips) {
      const end = clip.start + clip.duration;
      if (end > maxEnd) maxEnd = end;
    }
  }
  return Math.max(maxEnd, 5);
}

export function buildFilterString(adjust: ClipAdjustments): string {
  const parts: string[] = [];
  if (adjust.brightness !== 100) parts.push(`brightness(${adjust.brightness}%)`);
  if (adjust.contrast !== 100) parts.push(`contrast(${adjust.contrast}%)`);
  if (adjust.saturation !== 100) parts.push(`saturate(${adjust.saturation}%)`);
  if (adjust.blur > 0) parts.push(`blur(${adjust.blur}px)`);
  if (adjust.sepia > 0) parts.push(`sepia(${adjust.sepia}%)`);
  if (adjust.grayscale > 0) parts.push(`grayscale(${adjust.grayscale}%)`);
  return parts.length > 0 ? parts.join(' ') : 'none';
}

function easeOutCubic(t: number): number {
  const x = Math.max(0, Math.min(1, t));
  return 1 - Math.pow(1 - x, 3);
}

function easeInCubic(t: number): number {
  const x = Math.max(0, Math.min(1, t));
  return x * x * x;
}

function computeAnimState(
  anim: TextAnimation,
  progress: number, // 0..1 (0 = hidden, 1 = fully shown)
  canvasW: number,
  canvasH: number
): { alpha: number; dx: number; dy: number; scale: number } {
  if (anim === 'none' || progress >= 1) return { alpha: 1, dx: 0, dy: 0, scale: 1 };
  const p = Math.max(0, Math.min(1, progress));
  const slideX = canvasW * 0.08;
  const slideY = canvasH * 0.07;

  switch (anim) {
    case 'fade':
      return { alpha: p, dx: 0, dy: 0, scale: 1 };
    case 'slide-up':
      return { alpha: p, dx: 0, dy: (1 - p) * slideY, scale: 1 };
    case 'slide-down':
      return { alpha: p, dx: 0, dy: -(1 - p) * slideY, scale: 1 };
    case 'slide-left':
      return { alpha: p, dx: (1 - p) * slideX, dy: 0, scale: 1 };
    case 'slide-right':
      return { alpha: p, dx: -(1 - p) * slideX, dy: 0, scale: 1 };
    case 'zoom':
      return { alpha: p, dx: 0, dy: 0, scale: 0.72 + p * 0.28 };
    default:
      return { alpha: 1, dx: 0, dy: 0, scale: 1 };
  }
}

export class MediaResourceCache {
  private images = new Map<string, HTMLImageElement>();
  private videos = new Map<string, HTMLVideoElement>();
  private imagePromises = new Map<string, Promise<HTMLImageElement | null>>();
  private videoPromises = new Map<string, Promise<HTMLVideoElement | null>>();

  getImage(src: string): HTMLImageElement | null {
    if (!src) return null;
    const cached = this.images.get(src);
    if (cached && cached.complete && cached.naturalWidth > 0) return cached;
    if (!this.images.has(src)) {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.src = src;
      this.images.set(src, img);
    }
    return cached && cached.complete ? cached : null;
  }

  ensureImageLoaded(src: string): Promise<HTMLImageElement | null> {
    if (!src) return Promise.resolve(null);
    const cached = this.images.get(src);
    if (cached && cached.complete && cached.naturalWidth > 0) return Promise.resolve(cached);
    const existing = this.imagePromises.get(src);
    if (existing) return existing;

    const p = new Promise<HTMLImageElement | null>((resolve) => {
      const img = cached || new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        this.images.set(src, img);
        resolve(img);
      };
      img.onerror = () => resolve(null);
      if (!cached) {
        this.images.set(src, img);
        img.src = src;
      }
    });
    this.imagePromises.set(src, p);
    return p;
  }

  getVideo(clipKey: string, src: string): HTMLVideoElement | null {
    if (!src) return null;
    let video = this.videos.get(clipKey);
    if (!video || video.dataset.src !== src) {
      video = document.createElement('video');
      video.crossOrigin = 'anonymous';
      video.muted = true; // Audio is mixed via WebAudio engine
      video.playsInline = true;
      video.preload = 'auto';
      video.dataset.src = src;
      video.src = src;
      this.videos.set(clipKey, video);
    }
    return video;
  }

  ensureVideoReady(clipKey: string, src: string): Promise<HTMLVideoElement | null> {
    if (!src) return Promise.resolve(null);
    const existing = this.videoPromises.get(clipKey + '|' + src);
    const current = this.videos.get(clipKey);
    if (current && current.dataset.src === src && current.readyState >= 2) {
      return Promise.resolve(current);
    }
    if (existing) return existing;

    const p = new Promise<HTMLVideoElement | null>((resolve) => {
      const video = this.getVideo(clipKey, src);
      if (!video) {
        resolve(null);
        return;
      }
      if (video.readyState >= 2) {
        resolve(video);
        return;
      }
      const onLoaded = () => {
        video.removeEventListener('loadeddata', onLoaded);
        video.removeEventListener('error', onErr);
        resolve(video);
      };
      const onErr = () => {
        video.removeEventListener('loadeddata', onLoaded);
        video.removeEventListener('error', onErr);
        resolve(null);
      };
      video.addEventListener('loadeddata', onLoaded);
      video.addEventListener('error', onErr);
      video.load();
    });
    this.videoPromises.set(clipKey + '|' + src, p);
    return p;
  }

  pauseAllVideos(): void {
    this.videos.forEach((v) => {
      if (!v.paused) v.pause();
    });
  }

  async seekVideoExact(video: HTMLVideoElement, targetTime: number): Promise<void> {
    const safeTime = Math.max(0, Math.min(Math.max(0, (video.duration || 0) - 0.01), targetTime));
    if (Math.abs(video.currentTime - safeTime) < 0.015 && video.readyState >= 2) {
      return;
    }
    await new Promise<void>((resolve) => {
      let finished = false;
      const done = () => {
        if (finished) return;
        finished = true;
        video.removeEventListener('seeked', done);
        window.clearTimeout(timer);
        resolve();
      };
      const timer = window.setTimeout(done, 1200);
      video.addEventListener('seeked', done);
      video.currentTime = safeTime;
    });
  }

  dispose(): void {
    this.videos.forEach((v) => {
      v.pause();
      v.removeAttribute('src');
      v.load();
    });
    this.videos.clear();
    this.images.clear();
    this.imagePromises.clear();
    this.videoPromises.clear();
  }
}

export interface RenderOptions {
  isPlaying?: boolean;
  selectedClipId?: string | null;
  showSelectionOutline?: boolean;
  targetWidth?: number;
  targetHeight?: number;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    return `rgba(${r},${g},${b},${alpha})`;
  }
  if (clean.length === 6) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    return `rgba(${r},${g},${b},${alpha})`;
  }
  return hex;
}

function getClipFadeMultiplier(clip: TimelineClip, localTime: number): number {
  let mult = 1;
  if (clip.props.fadeIn > 0 && localTime < clip.props.fadeIn) {
    mult *= Math.max(0, localTime / clip.props.fadeIn);
  }
  const remaining = clip.duration - localTime;
  if (clip.props.fadeOut > 0 && remaining < clip.props.fadeOut) {
    mult *= Math.max(0, remaining / clip.props.fadeOut);
  }
  return mult;
}

function drawTextClip(
  ctx: CanvasRenderingContext2D,
  clip: TimelineClip,
  localTime: number,
  w: number,
  h: number,
  selected: boolean
) {
  const ts = clip.props.text;
  if (!ts || !ts.text) return;

  // Compute in/out animation state
  let animAlpha = 1;
  let animDx = 0;
  let animDy = 0;
  let animScale = 1;

  if (ts.animIn !== 'none' && ts.animInDuration > 0 && localTime < ts.animInDuration) {
    const prog = easeOutCubic(localTime / ts.animInDuration);
    const st = computeAnimState(ts.animIn, prog, w, h);
    animAlpha *= st.alpha;
    animDx += st.dx;
    animDy += st.dy;
    animScale *= st.scale;
  }

  const remaining = clip.duration - localTime;
  if (ts.animOut !== 'none' && ts.animOutDuration > 0 && remaining < ts.animOutDuration) {
    const prog = 1 - easeInCubic(1 - Math.max(0, remaining / ts.animOutDuration));
    const st = computeAnimState(ts.animOut, prog, w, h);
    animAlpha *= st.alpha;
    animDx += st.dx;
    animDy += st.dy;
    animScale *= st.scale;
  }

  const scaleFactor = Math.min(w, h) / 1080;
  const fontSize = Math.max(10, ts.fontSize * scaleFactor);
  const lines = ts.text.split('\n');
  const lineH = fontSize * (ts.lineHeight || 1.2);

  ctx.save();
  const cx = w / 2 + (clip.props.x / 100) * w + animDx;
  const cy = h / 2 + (clip.props.y / 100) * h + animDy;
  ctx.translate(cx, cy);
  ctx.rotate((clip.props.rotation * Math.PI) / 180);
  const fx = clip.props.flipH ? -1 : 1;
  const fy = clip.props.flipV ? -1 : 1;
  ctx.scale(clip.props.scale * animScale * fx, clip.props.scale * animScale * fy);
  ctx.globalAlpha = Math.max(0, Math.min(1, clip.props.opacity * animAlpha * getClipFadeMultiplier(clip, localTime)));

  ctx.font = `${ts.italic ? 'italic ' : ''}${ts.fontWeight} ${fontSize}px ${ts.fontFamily}`;
  ctx.textBaseline = 'middle';
  ctx.textAlign = ts.align;

  // Apply letterSpacing if supported
  const anyCtx = ctx as CanvasRenderingContext2D & { letterSpacing?: string };
  if ('letterSpacing' in anyCtx) {
    anyCtx.letterSpacing = `${(ts.letterSpacing || 0) * scaleFactor}px`;
  }

  let maxLineWidth = 0;
  for (const line of lines) {
    const m = ctx.measureText(line);
    if (m.width > maxLineWidth) maxLineWidth = m.width;
  }
  const totalHeight = lines.length * lineH;
  const padX = ts.backgroundPadding * scaleFactor * 1.4;
  const padY = ts.backgroundPadding * scaleFactor * 0.85;
  const boxW = maxLineWidth + padX * 2;
  const boxH = totalHeight + padY * 2;

  if (ts.backgroundEnabled) {
    ctx.save();
    ctx.fillStyle = hexToRgba(ts.backgroundColor, ts.backgroundOpacity);
    drawRoundedRect(ctx, -boxW / 2, -boxH / 2, boxW, boxH, ts.backgroundRadius * scaleFactor);
    ctx.fill();
    ctx.restore();
  }

  if (ts.shadowEnabled) {
    ctx.shadowColor = ts.shadowColor;
    ctx.shadowBlur = ts.shadowBlur * scaleFactor;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 3 * scaleFactor;
  } else {
    ctx.shadowColor = 'transparent';
    ctx.shadowBlur = 0;
  }

  const startY = -totalHeight / 2 + lineH / 2;
  let textX = 0;
  if (ts.align === 'left') textX = -maxLineWidth / 2;
  if (ts.align === 'right') textX = maxLineWidth / 2;

  for (let i = 0; i < lines.length; i++) {
    const ly = startY + i * lineH;
    if (ts.strokeWidth > 0) {
      ctx.strokeStyle = ts.strokeColor;
      ctx.lineWidth = ts.strokeWidth * scaleFactor * 2;
      ctx.lineJoin = 'round';
      ctx.strokeText(lines[i], textX, ly);
    }
    ctx.fillStyle = ts.color;
    ctx.fillText(lines[i], textX, ly);
  }

  if (selected) {
    ctx.shadowColor = 'transparent';
    ctx.strokeStyle = '#00D4C8';
    ctx.lineWidth = Math.max(2, 2.5 * scaleFactor);
    ctx.setLineDash([8 * scaleFactor, 6 * scaleFactor]);
    ctx.strokeRect(-boxW / 2 - 8 * scaleFactor, -boxH / 2 - 8 * scaleFactor, boxW + 16 * scaleFactor, boxH + 16 * scaleFactor);
    ctx.setLineDash([]);
  }

  ctx.restore();
}

function drawVisualMedia(
  ctx: CanvasRenderingContext2D,
  source: CanvasImageSource,
  srcW: number,
  srcH: number,
  clip: TimelineClip,
  localTime: number,
  w: number,
  h: number,
  selected: boolean
) {
  if (srcW <= 0 || srcH <= 0) return;

  const canvasAspect = w / h;
  const mediaAspect = srcW / srcH;
  let drawW = w;
  let drawH = h;

  if (clip.props.fit === 'cover') {
    if (mediaAspect > canvasAspect) {
      drawH = h;
      drawW = h * mediaAspect;
    } else {
      drawW = w;
      drawH = w / mediaAspect;
    }
  } else {
    if (mediaAspect > canvasAspect) {
      drawW = w;
      drawH = w / mediaAspect;
    } else {
      drawH = h;
      drawW = h * mediaAspect;
    }
  }

  ctx.save();
  const cx = w / 2 + (clip.props.x / 100) * w;
  const cy = h / 2 + (clip.props.y / 100) * h;
  ctx.translate(cx, cy);
  ctx.rotate((clip.props.rotation * Math.PI) / 180);
  const fx = clip.props.flipH ? -1 : 1;
  const fy = clip.props.flipV ? -1 : 1;
  ctx.scale(clip.props.scale * fx, clip.props.scale * fy);

  ctx.globalAlpha = Math.max(0, Math.min(1, clip.props.opacity * getClipFadeMultiplier(clip, localTime)));
  ctx.filter = buildFilterString(clip.props.adjust);
  ctx.drawImage(source, -drawW / 2, -drawH / 2, drawW, drawH);
  ctx.filter = 'none';

  if (selected) {
    const scaleFactor = Math.min(w, h) / 1080;
    ctx.strokeStyle = '#00D4C8';
    ctx.lineWidth = Math.max(2, 3 * scaleFactor);
    ctx.strokeRect(-drawW / 2, -drawH / 2, drawW, drawH);
  }
  ctx.restore();
}

/**
 * Synchronous real-time frame renderer for the preview <canvas>.
 */
export function renderProjectFrame(
  ctx: CanvasRenderingContext2D,
  project: EditorProject,
  time: number,
  cache: MediaResourceCache,
  options: RenderOptions = {}
): void {
  const w = options.targetWidth || ctx.canvas.width;
  const h = options.targetHeight || ctx.canvas.height;
  const activeVideoKeys = new Set<string>();

  ctx.save();
  ctx.fillStyle = project.canvas.backgroundColor || '#000000';
  ctx.fillRect(0, 0, w, h);

  // Iterate bottom-up so top timeline tracks draw over lower tracks
  for (let t = project.tracks.length - 1; t >= 0; t--) {
    const track = project.tracks[t];
    if (track.hidden || track.type === 'audio') continue;

    for (const clip of track.clips) {
      if (time < clip.start || time >= clip.start + clip.duration) continue;
      const localTime = time - clip.start;
      const isSelected = Boolean(options.showSelectionOutline && options.selectedClipId === clip.id);

      if (clip.kind === 'text') {
        drawTextClip(ctx, clip, localTime, w, h, isSelected);
      } else if (clip.kind === 'image') {
        const img = cache.getImage(clip.src);
        if (img && img.naturalWidth > 0) {
          drawVisualMedia(ctx, img, img.naturalWidth, img.naturalHeight, clip, localTime, w, h, isSelected);
        }
      } else if (clip.kind === 'video') {
        activeVideoKeys.add(clip.id);
        const video = cache.getVideo(clip.id, clip.src);
        if (!video) continue;

        const sourceTime = clip.in + localTime * clip.props.speed;
        const clampedTime = Math.max(0, Math.min(Math.max(0, (video.duration || clip.sourceDuration) - 0.02), sourceTime));

        if (options.isPlaying) {
          if (video.playbackRate !== clip.props.speed) {
            video.playbackRate = Math.max(0.25, Math.min(4, clip.props.speed));
          }
          if (video.paused && video.readyState >= 2) {
            video.currentTime = clampedTime;
            video.play().catch(() => {});
          } else if (Math.abs(video.currentTime - clampedTime) > 0.28 && !video.seeking) {
            video.currentTime = clampedTime;
          }
        } else {
          if (!video.paused) video.pause();
          if (Math.abs(video.currentTime - clampedTime) > 0.04 && !video.seeking) {
            video.currentTime = clampedTime;
          }
        }

        if (video.readyState >= 2 && video.videoWidth > 0) {
          drawVisualMedia(ctx, video, video.videoWidth, video.videoHeight, clip, localTime, w, h, isSelected);
        }
      }
    }
  }

  // Pause videos that are no longer under the playhead
  if (options.isPlaying) {
    // Kept lightweight: handled when play stops or clip switches
    void activeVideoKeys;
  }

  ctx.restore();
}

/**
 * Deterministic async frame renderer used during MP4 export.
 * Guarantees every active image/video is loaded and sought to the exact timestamp before drawing.
 */
export async function renderProjectFrameDeterministic(
  ctx: CanvasRenderingContext2D,
  project: EditorProject,
  time: number,
  cache: MediaResourceCache,
  targetWidth: number,
  targetHeight: number
): Promise<void> {
  ctx.save();
  ctx.fillStyle = project.canvas.backgroundColor || '#000000';
  ctx.fillRect(0, 0, targetWidth, targetHeight);

  for (let t = project.tracks.length - 1; t >= 0; t--) {
    const track = project.tracks[t];
    if (track.hidden || track.type === 'audio') continue;

    for (const clip of track.clips) {
      if (time < clip.start || time >= clip.start + clip.duration) continue;
      const localTime = time - clip.start;

      if (clip.kind === 'text') {
        drawTextClip(ctx, clip, localTime, targetWidth, targetHeight, false);
      } else if (clip.kind === 'image') {
        const img = await cache.ensureImageLoaded(clip.src);
        if (img && img.naturalWidth > 0) {
          drawVisualMedia(ctx, img, img.naturalWidth, img.naturalHeight, clip, localTime, targetWidth, targetHeight, false);
        }
      } else if (clip.kind === 'video') {
        const video = await cache.ensureVideoReady(clip.id, clip.src);
        if (!video) continue;
        video.pause();
        const sourceTime = clip.in + localTime * clip.props.speed;
        await cache.seekVideoExact(video, sourceTime);
        if (video.videoWidth > 0) {
          drawVisualMedia(ctx, video, video.videoWidth, video.videoHeight, clip, localTime, targetWidth, targetHeight, false);
        }
      }
    }
  }

  ctx.restore();
}
