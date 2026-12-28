import type { MediaAsset } from '../types/editor';

export function uid(prefix = 'id'): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 9)}${Date.now().toString(36).slice(-4)}`;
}

export function formatTimecode(seconds: number, includeFrames = false, fps = 30): string {
  const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const mins = Math.floor(safe / 60);
  const secs = Math.floor(safe % 60);
  if (includeFrames) {
    const frames = Math.floor((safe - Math.floor(safe)) * fps);
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}:${String(frames).padStart(2, '0')}`;
  }
  const hundredths = Math.floor((safe - Math.floor(safe)) * 100);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(hundredths).padStart(2, '0')}`;
}

export function formatDurationShort(seconds: number): string {
  const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const mins = Math.floor(safe / 60);
  const secs = Math.floor(safe % 60);
  if (mins > 0) return `${mins}:${String(secs).padStart(2, '0')}`;
  return `0:${String(secs).padStart(2, '0')}`;
}

export function formatBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

/**
 * Generates normalized waveform peak samples (0..1) from an AudioBuffer or URL.
 */
export function extractWaveformFromBuffer(buffer: AudioBuffer, bars = 120): number[] {
  const ch0 = buffer.getChannelData(0);
  const ch1 = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : null;
  const blockSize = Math.max(1, Math.floor(ch0.length / bars));
  const peaks: number[] = [];
  let maxPeak = 0.001;

  for (let i = 0; i < bars; i++) {
    const start = i * blockSize;
    const end = Math.min(ch0.length, start + blockSize);
    let peak = 0;
    const step = Math.max(1, Math.floor((end - start) / 64));
    for (let j = start; j < end; j += step) {
      const sample = ch1 ? (Math.abs(ch0[j]) + Math.abs(ch1[j])) * 0.5 : Math.abs(ch0[j]);
      if (sample > peak) peak = sample;
    }
    peaks.push(peak);
    if (peak > maxPeak) maxPeak = peak;
  }

  return peaks.map((p) => Math.max(0.06, Math.min(1, p / maxPeak)));
}

export async function decodeAudioWaveform(url: string, bars = 120): Promise<{ waveform: number[]; duration: number }> {
  const res = await fetch(url);
  const arr = await res.arrayBuffer();
  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new AudioCtx();
  try {
    const audioBuffer = await ctx.decodeAudioData(arr);
    const waveform = extractWaveformFromBuffer(audioBuffer, bars);
    return { waveform, duration: audioBuffer.duration };
  } finally {
    await ctx.close().catch(() => {});
  }
}

/**
 * Captures a filmstrip of JPEG thumbnails from a video element URL.
 */
export async function probeVideoFile(url: string): Promise<{
  duration: number;
  width: number;
  height: number;
  thumbnail: string;
  filmstrip: string[];
  hasAudio: boolean;
}> {
  return new Promise((resolve, reject) => {
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';
    video.crossOrigin = 'anonymous';
    video.src = url;

    const cleanup = () => {
      video.removeAttribute('src');
      video.load();
    };

    const timer = window.setTimeout(() => {
      cleanup();
      reject(new Error('Timed out while reading video metadata.'));
    }, 15000);

    video.onerror = () => {
      window.clearTimeout(timer);
      cleanup();
      reject(new Error('Unsupported or unreadable video format.'));
    };

    video.onloadedmetadata = async () => {
      try {
        const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 5;
        const width = video.videoWidth || 1280;
        const height = video.videoHeight || 720;

        // Detect audio track best-effort
        const anyVideo = video as HTMLVideoElement & {
          mozHasAudio?: boolean;
          webkitAudioDecodedByteCount?: number;
          audioTracks?: { length: number };
        };
        const hasAudio =
          anyVideo.mozHasAudio !== false &&
          (anyVideo.audioTracks ? anyVideo.audioTracks.length > 0 : true);

        const thumbCanvas = document.createElement('canvas');
        const tw = 160;
        const th = Math.max(90, Math.round((tw * height) / width));
        thumbCanvas.width = tw;
        thumbCanvas.height = th;
        const ctx = thumbCanvas.getContext('2d')!;

        const count = Math.min(8, Math.max(3, Math.ceil(duration / 2)));
        const filmstrip: string[] = [];

        for (let i = 0; i < count; i++) {
          const targetTime = Math.min(Math.max(0, duration - 0.05), (duration / count) * i + 0.05);
          await new Promise<void>((res) => {
            const onSeeked = () => {
              video.removeEventListener('seeked', onSeeked);
              res();
            };
            video.addEventListener('seeked', onSeeked);
            video.currentTime = targetTime;
          });
          ctx.drawImage(video, 0, 0, tw, th);
          filmstrip.push(thumbCanvas.toDataURL('image/jpeg', 0.65));
        }

        window.clearTimeout(timer);
        cleanup();
        resolve({
          duration,
          width,
          height,
          thumbnail: filmstrip[0] || '',
          filmstrip,
          hasAudio,
        });
      } catch (err) {
        window.clearTimeout(timer);
        cleanup();
        reject(err);
      }
    };
  });
}

export async function probeImageFile(url: string): Promise<{ width: number; height: number; thumbnail: string }> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const width = img.naturalWidth || 1280;
      const height = img.naturalHeight || 720;
      const c = document.createElement('canvas');
      const tw = 240;
      const th = Math.max(90, Math.round((tw * height) / width));
      c.width = tw;
      c.height = th;
      const ctx = c.getContext('2d');
      if (ctx) {
        ctx.drawImage(img, 0, 0, tw, th);
      }
      resolve({
        width,
        height,
        thumbnail: c.toDataURL('image/jpeg', 0.72),
      });
    };
    img.onerror = () => reject(new Error('Could not load image file.'));
    img.src = url;
  });
}

export async function probeAudioFile(url: string): Promise<{ duration: number; waveform: number[] }> {
  try {
    const res = await decodeAudioWaveform(url, 120);
    return res;
  } catch {
    return new Promise((resolve, reject) => {
      const audio = document.createElement('audio');
      audio.preload = 'metadata';
      audio.src = url;
      audio.onloadedmetadata = () => {
        const duration = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : 10;
        // Fallback flat waveform if browser cannot decode into AudioBuffer
        const waveform = Array.from({ length: 80 }, (_, i) => 0.3 + Math.abs(Math.sin(i * 0.45)) * 0.45);
        resolve({ duration, waveform });
      };
      audio.onerror = () => reject(new Error('Unsupported audio format.'));
    });
  }
}

export async function createMediaAssetFromFile(file: File, persistFn?: (key: string, blob: Blob) => Promise<void>): Promise<MediaAsset> {
  const id = uid('med');
  const storageKey = `${id}_${file.name.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
  const url = URL.createObjectURL(file);

  // Persist file to OPFS/IDB asynchronously without blocking UI too long
  if (persistFn) {
    persistFn(storageKey, file).catch(() => {});
  }

  const isVideo = file.type.startsWith('video/') || /\.(mp4|mov|webm|mkv|m4v)$/i.test(file.name);
  const isAudio = file.type.startsWith('audio/') || /\.(mp3|wav|ogg|m4a|aac|flac)$/i.test(file.name);

  if (isVideo) {
    const meta = await probeVideoFile(url);
    let waveform: number[] | undefined;
    if (meta.hasAudio && file.size < 180 * 1024 * 1024) {
      // Only decode full waveform eagerly for files < 180MB to stay snappy on huge files
      try {
        const decoded = await decodeAudioWaveform(url, 100);
        waveform = decoded.waveform;
      } catch {
        waveform = undefined;
      }
    }
    return {
      id,
      name: file.name,
      kind: 'video',
      mimeType: file.type || 'video/mp4',
      src: url,
      storageKey,
      duration: meta.duration,
      width: meta.width,
      height: meta.height,
      sizeBytes: file.size,
      thumbnail: meta.thumbnail,
      filmstrip: meta.filmstrip,
      waveform,
      hasAudio: meta.hasAudio,
    };
  }

  if (isAudio) {
    const meta = await probeAudioFile(url);
    return {
      id,
      name: file.name,
      kind: 'audio',
      mimeType: file.type || 'audio/mpeg',
      src: url,
      storageKey,
      duration: meta.duration,
      sizeBytes: file.size,
      waveform: meta.waveform,
      hasAudio: true,
    };
  }

  const meta = await probeImageFile(url);
  return {
    id,
    name: file.name,
    kind: 'image',
    mimeType: file.type || 'image/jpeg',
    src: url,
    storageKey,
    duration: 5,
    width: meta.width,
    height: meta.height,
    sizeBytes: file.size,
    thumbnail: meta.thumbnail,
    filmstrip: [meta.thumbnail],
    hasAudio: false,
  };
}

/**
 * Generates a real playable WAV Blob URL completely client-side (zero external URLs)
 * for instant offline music / ambience tracks in the editor and MP4 export.
 */
function encodeWav(samplesL: Float32Array, samplesR: Float32Array, sampleRate: number): Blob {
  const numFrames = samplesL.length;
  const numChannels = 2;
  const byteRate = sampleRate * numChannels * 2;
  const buffer = new ArrayBuffer(44 + numFrames * numChannels * 2);
  const view = new DataView(buffer);

  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i));
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + numFrames * numChannels * 2, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, numChannels * 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, numFrames * numChannels * 2, true);

  let offset = 44;
  for (let i = 0; i < numFrames; i++) {
    const l = Math.max(-1, Math.min(1, samplesL[i]));
    const r = Math.max(-1, Math.min(1, samplesR[i]));
    view.setInt16(offset, l * 0x7fff, true);
    view.setInt16(offset + 2, r * 0x7fff, true);
    offset += 4;
  }

  return new Blob([buffer], { type: 'audio/wav' });
}

export interface BuiltInAudioPreset {
  id: string;
  name: string;
  category: 'Music' | 'SFX';
  duration: number;
  bpm?: number;
  style: 'ambient' | 'pulse' | 'whoosh' | 'click';
}

export const BUILT_IN_AUDIO_PRESETS: BuiltInAudioPreset[] = [
  { id: 'synth_midnight_pad', name: 'Midnight Horizon (Ambient)', category: 'Music', duration: 16, bpm: 84, style: 'ambient' },
  { id: 'synth_pulse_drive', name: 'Studio Pulse (Lo-Fi Beat)', category: 'Music', duration: 16, bpm: 108, style: 'pulse' },
  { id: 'synth_whoosh_cut', name: 'Soft Air Whoosh', category: 'SFX', duration: 1.4, style: 'whoosh' },
  { id: 'synth_shutter_click', name: 'Cinema Slate Click', category: 'SFX', duration: 0.45, style: 'click' },
];

const builtInAudioCache = new Map<string, { url: string; waveform: number[] }>();

export function getOrCreateBuiltInAudio(preset: BuiltInAudioPreset): { url: string; waveform: number[] } {
  const existing = builtInAudioCache.get(preset.id);
  if (existing) return existing;

  const sampleRate = 22050;
  const totalSamples = Math.floor(preset.duration * sampleRate);
  const left = new Float32Array(totalSamples);
  const right = new Float32Array(totalSamples);

  if (preset.style === 'ambient') {
    const chords = [
      [130.81, 164.81, 196.0, 246.94], // Cmaj7
      [110.0, 130.81, 164.81, 196.0],  // Am7
      [146.83, 174.61, 220.0, 261.63], // Dm7
      [98.0, 123.47, 146.83, 196.0],   // G6
    ];
    for (let i = 0; i < totalSamples; i++) {
      const t = i / sampleRate;
      const chordIdx = Math.floor(t / 4) % chords.length;
      const localT = t % 4;
      const env = Math.sin(Math.min(1, localT / 0.8) * Math.PI * 0.5) * Math.exp(-Math.max(0, localT - 2.2) * 0.9);
      const masterEnv = Math.min(1, t / 0.8) * Math.min(1, (preset.duration - t) / 1.5);
      let sL = 0;
      let sR = 0;
      const freqs = chords[chordIdx];
      for (let c = 0; c < freqs.length; c++) {
        const f = freqs[c];
        const lfo = 1 + Math.sin(t * 0.6 + c) * 0.004;
        const val = Math.sin(2 * Math.PI * f * lfo * t) * 0.14;
        const pan = (c / (freqs.length - 1)) * 0.6 + 0.2;
        sL += val * (1 - pan * 0.4);
        sR += val * (0.6 + pan * 0.4);
      }
      // Subtle soft pulse shimmer
      const shimmer = Math.sin(2 * Math.PI * freqs[3] * 2 * t) * Math.pow(0.5 + 0.5 * Math.sin(2 * Math.PI * 1.5 * t), 2) * 0.03;
      left[i] = (sL + shimmer) * env * masterEnv;
      right[i] = (sR + shimmer) * env * masterEnv;
    }
  } else if (preset.style === 'pulse') {
    const beatDur = 60 / (preset.bpm || 108);
    const bassNotes = [65.41, 65.41, 55.0, 73.42];
    for (let i = 0; i < totalSamples; i++) {
      const t = i / sampleRate;
      const beatIdx = Math.floor(t / beatDur);
      const bt = t % beatDur;
      const barIdx = Math.floor(beatIdx / 4) % bassNotes.length;
      const masterEnv = Math.min(1, t / 0.25) * Math.min(1, (preset.duration - t) / 1.2);

      // Soft kick on 0 and 2
      const isKick = beatIdx % 2 === 0;
      const kickEnv = isKick ? Math.exp(-bt * 16) : 0;
      const kick = Math.sin(2 * Math.PI * (48 + 70 * Math.exp(-bt * 24)) * bt) * kickEnv * 0.42;

      // Crisp soft hat on off-beats
      const hatPhase = (t + beatDur / 2) % beatDur;
      const hatNoise = (Math.sin(i * 12.9898) * 43758.5453) % 1;
      const hat = hatNoise * Math.exp(-hatPhase * 42) * 0.08;

      // Warm bass note
      const bf = bassNotes[barIdx];
      const bass = Math.sin(2 * Math.PI * bf * t) * (0.18 + 0.05 * Math.sin(2 * Math.PI * 2 * bf * t));
      const sidechain = isKick ? 1 - 0.55 * Math.exp(-bt * 10) : 1;

      // Electric piano stab on beat 1
      const chordBeat = (beatIdx % 4 === 0 || beatIdx % 4 === 2);
      const cEnv = chordBeat ? Math.exp(-bt * 3.8) : 0;
      const chord = (
        Math.sin(2 * Math.PI * bf * 4 * t) +
        Math.sin(2 * Math.PI * bf * 5 * t) +
        Math.sin(2 * Math.PI * bf * 6 * t)
      ) * 0.045 * cEnv;

      left[i] = (kick + bass * sidechain + chord + hat * 0.9) * masterEnv;
      right[i] = (kick + bass * sidechain + chord * 0.92 + hat * 1.1) * masterEnv;
    }
  } else if (preset.style === 'whoosh') {
    let last = 0;
    for (let i = 0; i < totalSamples; i++) {
      const p = i / totalSamples;
      const env = Math.sin(Math.PI * p) ** 2;
      const noise = Math.random() * 2 - 1;
      const alpha = 0.02 + env * 0.35;
      last = last + alpha * (noise - last);
      left[i] = last * env * 0.65;
      right[i] = last * env * 0.6 * (0.7 + 0.3 * p);
    }
  } else {
    // Cinema slate click
    for (let i = 0; i < totalSamples; i++) {
      const t = i / sampleRate;
      const env = Math.exp(-t * 36);
      const tone = Math.sin(2 * Math.PI * 980 * t) * 0.5 + (Math.random() * 2 - 1) * 0.45 * Math.exp(-t * 80);
      left[i] = tone * env * 0.7;
      right[i] = tone * env * 0.7;
    }
  }

  const blob = encodeWav(left, right, sampleRate);
  const url = URL.createObjectURL(blob);

  // Build normalized waveform bars directly from synthesized samples
  const bars = 96;
  const blockSize = Math.max(1, Math.floor(totalSamples / bars));
  const waveform: number[] = [];
  let maxPeak = 0.001;
  for (let b = 0; b < bars; b++) {
    let peak = 0;
    const start = b * blockSize;
    const end = Math.min(totalSamples, start + blockSize);
    for (let j = start; j < end; j += Math.max(1, Math.floor(blockSize / 32))) {
      const v = Math.abs(left[j]);
      if (v > peak) peak = v;
    }
    waveform.push(peak);
    if (peak > maxPeak) maxPeak = peak;
  }
  const normalized = waveform.map((w) => Math.max(0.08, Math.min(1, w / maxPeak)));

  const result = { url, waveform: normalized };
  builtInAudioCache.set(preset.id, result);
  return result;
}
