import { ArrayBufferTarget, Muxer } from 'mp4-muxer';
import type { EditorProject, ExportProgress, ExportSettings } from '../types/editor';
import { renderOfflineAudioMix } from './audioEngine';
import { getProjectDuration, MediaResourceCache, renderProjectFrameDeterministic } from './compositor';

function computeExportDimensions(
  project: EditorProject,
  settings: ExportSettings
): { width: number; height: number } {
  if (settings.forceWidth && settings.forceHeight) {
    return {
      width: Math.max(2, Math.round(settings.forceWidth / 2) * 2),
      height: Math.max(2, Math.round(settings.forceHeight / 2) * 2),
    };
  }
  const shortSide = settings.resolution === '480p' ? 480 : settings.resolution === '720p' ? 720 : 1080;
  const aspect = project.canvas.w / project.canvas.h;
  let w: number;
  let h: number;

  if (aspect >= 1) {
    h = shortSide;
    w = Math.round(shortSide * aspect);
  } else {
    w = shortSide;
    h = Math.round(shortSide / aspect);
  }

  // H.264 requires even dimensions
  w = Math.max(2, Math.round(w / 2) * 2);
  h = Math.max(2, Math.round(h / 2) * 2);
  return { width: w, height: h };
}

export function isWebCodecsSupported(): boolean {
  return typeof VideoEncoder !== 'undefined' && typeof VideoFrame !== 'undefined';
}

async function pickVideoCodec(width: number, height: number, bitrate: number, fps: number): Promise<string | null> {
  const candidates = [
    'avc1.640028', // H.264 High Level 4.0
    'avc1.4d0028', // H.264 Main Level 4.0
    'avc1.42001f', // H.264 Baseline Level 3.1
    'avc1.42E01E', // H.264 Baseline
  ];
  for (const codec of candidates) {
    try {
      const res = await VideoEncoder.isConfigSupported({
        codec,
        width,
        height,
        bitrate,
        framerate: fps,
      });
      if (res.supported) return codec;
    } catch {
      // try next
    }
  }
  return null;
}

async function encodeAudioBufferToMuxer(
  audioBuffer: AudioBuffer,
  muxer: Muxer<ArrayBufferTarget>,
  signal: AbortSignal,
  audioBitrateKbps = 128
): Promise<boolean> {
  if (typeof AudioEncoder === 'undefined' || typeof AudioData === 'undefined') return false;
  const audioBitrate = Math.max(64, Math.min(256, audioBitrateKbps)) * 1000;

  try {
    const support = await AudioEncoder.isConfigSupported({
      codec: 'mp4a.40.2',
      numberOfChannels: 2,
      sampleRate: audioBuffer.sampleRate,
      bitrate: audioBitrate,
    });
    if (!support.supported) return false;
  } catch {
    return false;
  }

  return new Promise<boolean>((resolve) => {
    let encoderError = false;
    const encoder = new AudioEncoder({
      output: (chunk, meta) => {
        try {
          muxer.addAudioChunk(chunk, meta);
        } catch {
          encoderError = true;
        }
      },
      error: () => {
        encoderError = true;
      },
    });

    encoder.configure({
      codec: 'mp4a.40.2',
      numberOfChannels: 2,
      sampleRate: audioBuffer.sampleRate,
      bitrate: audioBitrate,
    });

    const chunkFrames = 1024;
    const totalFrames = audioBuffer.length;
    const ch0 = audioBuffer.getChannelData(0);
    const ch1 = audioBuffer.numberOfChannels > 1 ? audioBuffer.getChannelData(1) : ch0;

    (async () => {
      try {
        for (let offset = 0; offset < totalFrames; offset += chunkFrames) {
          if (signal.aborted || encoderError) break;
          const frames = Math.min(chunkFrames, totalFrames - offset);
          // f32-planar layout: channel 0 followed by channel 1
          const data = new Float32Array(frames * 2);
          data.set(ch0.subarray(offset, offset + frames), 0);
          data.set(ch1.subarray(offset, offset + frames), frames);

          const audioData = new AudioData({
            format: 'f32-planar',
            sampleRate: audioBuffer.sampleRate,
            numberOfFrames: frames,
            numberOfChannels: 2,
            timestamp: Math.round((offset / audioBuffer.sampleRate) * 1_000_000),
            data,
          });
          encoder.encode(audioData);
          audioData.close();

          if (encoder.encodeQueueSize > 16) {
            await new Promise((r) => setTimeout(r, 4));
          }
        }
        if (!signal.aborted && !encoderError) {
          await encoder.flush();
        }
        encoder.close();
        resolve(!encoderError && !signal.aborted);
      } catch {
        try {
          encoder.close();
        } catch {
          // ignore
        }
        resolve(false);
      }
    })();
  });
}

async function exportWithWebM(
  project: EditorProject,
  settings: ExportSettings,
  onProgress: (p: ExportProgress) => void,
  signal: AbortSignal
): Promise<{ blob: Blob; format: 'webm'; fileName: string }> {
  const { width, height } = computeExportDimensions(project, settings);
  const fps = settings.fps;
  const totalDuration = getProjectDuration(project);
  const totalFrames = Math.max(1, Math.ceil(totalDuration * fps));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  const cache = new MediaResourceCache();

  const stream = canvas.captureStream(fps);
  const audioBuffer = await renderOfflineAudioMix(project, totalDuration, 48000);
  if (audioBuffer) {
    try {
      const audioCtx = new AudioContext();
      const dest = audioCtx.createMediaStreamDestination();
      const src = audioCtx.createBufferSource();
      src.buffer = audioBuffer;
      src.connect(dest);
      dest.stream.getAudioTracks().forEach((t) => stream.addTrack(t));
      src.start();
    } catch {
      // Video-only WebM if live audio routing fails
    }
  }

  const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp9,opus')
    ? 'video/webm;codecs=vp9,opus'
    : 'video/webm';

  const recorder = new MediaRecorder(stream, {
    mimeType,
    videoBitsPerSecond: settings.bitrateMbps * 1_000_000,
  });
  const chunks: BlobPart[] = [];
  recorder.ondataavailable = (e) => {
    if (e.data.size > 0) chunks.push(e.data);
  };

  const startedAt = performance.now();
  recorder.start();

  try {
    for (let f = 0; f < totalFrames; f++) {
      if (signal.aborted) {
        recorder.stop();
        throw new Error('EXPORT_CANCELLED');
      }
      const time = f / fps;
      await renderProjectFrameDeterministic(ctx, project, time, cache, width, height);
      const elapsed = (performance.now() - startedAt) / 1000;
      const avgPerFrame = elapsed / (f + 1);
      const eta = Math.max(0, Math.round(avgPerFrame * (totalFrames - f - 1)));
      onProgress({
        phase: 'rendering',
        percent: Math.round(((f + 1) / totalFrames) * 95),
        currentFrame: f + 1,
        totalFrames,
        etaSeconds: eta,
        message: `Encoding frame ${f + 1} of ${totalFrames} (WebM fallback)`,
        format: 'webm',
      });
      await new Promise((r) => setTimeout(r, Math.max(4, Math.floor(1000 / fps))));
    }
  } finally {
    cache.dispose();
  }

  const blob = await new Promise<Blob>((resolve) => {
    recorder.onstop = () => resolve(new Blob(chunks, { type: 'video/webm' }));
    recorder.stop();
  });

  const safeName = project.name.trim().replace(/[^a-zA-Z0-9_-]/g, '_') || 'cutstudio_export';
  const suffix = settings.fileSuffix || '';
  return { blob, format: 'webm', fileName: `${safeName}${suffix}.webm` };
}

/**
 * Deterministic frame-by-frame export producing a real playable MP4 file via
 * WebCodecs VideoEncoder + AudioEncoder muxed with mp4-muxer.
 * Automatically falls back to WebM (MediaRecorder) if WebCodecs H.264 is unsupported.
 */
export async function exportProjectToVideo(
  project: EditorProject,
  settings: ExportSettings,
  onProgress: (p: ExportProgress) => void,
  signal: AbortSignal
): Promise<{ blob: Blob; format: 'mp4' | 'webm'; fileName: string }> {
  const { width, height } = computeExportDimensions(project, settings);
  const fps = settings.fps;
  const totalDuration = getProjectDuration(project);
  const totalFrames = Math.max(1, Math.ceil(totalDuration * fps));
  const bitrate = Math.round(settings.bitrateMbps * 1_000_000);
  const audioBitrateKbps = settings.audioBitrateKbps ?? 128;

  onProgress({
    phase: 'preparing',
    percent: 2,
    currentFrame: 0,
    totalFrames,
    etaSeconds: 0,
    message: 'Checking video encoder support…',
  });

  if (!isWebCodecsSupported()) {
    return exportWithWebM(project, settings, onProgress, signal);
  }

  const codec = await pickVideoCodec(width, height, bitrate, fps);
  if (!codec) {
    return exportWithWebM(project, settings, onProgress, signal);
  }

  // Mix project audio offline first so we know whether to declare an audio track in the MP4 container
  onProgress({
    phase: 'audio',
    percent: 5,
    currentFrame: 0,
    totalFrames,
    etaSeconds: 0,
    message: 'Mixing timeline audio…',
    format: 'mp4',
  });

  const audioBuffer = await renderOfflineAudioMix(project, totalDuration, 48000);
  const supportsAac =
    audioBuffer !== null &&
    typeof AudioEncoder !== 'undefined' &&
    (await AudioEncoder.isConfigSupported({
      codec: 'mp4a.40.2',
      numberOfChannels: 2,
      sampleRate: 48000,
      bitrate: audioBitrateKbps * 1000,
    })
      .then((r) => r.supported)
      .catch(() => false));

  const target = new ArrayBufferTarget();
  const muxer = new Muxer({
    target,
    video: {
      codec: 'avc',
      width,
      height,
    },
    ...(supportsAac
      ? {
          audio: {
            codec: 'aac',
            numberOfChannels: 2,
            sampleRate: 48000,
          },
        }
      : {}),
    fastStart: 'in-memory',
  });

  let encodeError: Error | null = null;
  const videoEncoder = new VideoEncoder({
    output: (chunk, meta) => {
      try {
        muxer.addVideoChunk(chunk, meta);
      } catch (err) {
        encodeError = err instanceof Error ? err : new Error(String(err));
      }
    },
    error: (err) => {
      encodeError = err;
    },
  });

  videoEncoder.configure({
    codec,
    width,
    height,
    bitrate,
    bitrateMode: 'variable',
    framerate: fps,
  });

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  const cache = new MediaResourceCache();
  const startedAt = performance.now();

  try {
    for (let f = 0; f < totalFrames; f++) {
      if (signal.aborted) {
        throw new Error('EXPORT_CANCELLED');
      }
      if (encodeError) {
        throw encodeError;
      }

      const time = f / fps;
      await renderProjectFrameDeterministic(ctx, project, time, cache, width, height);

      const timestampUs = Math.round((f / fps) * 1_000_000);
      const durationUs = Math.round((1 / fps) * 1_000_000);
      const frame = new VideoFrame(canvas, { timestamp: timestampUs, duration: durationUs });
      videoEncoder.encode(frame, { keyFrame: f % (fps * 2) === 0 });
      frame.close();

      // Throttle backpressure so GPU/encoder queue never overflows
      while (videoEncoder.encodeQueueSize > 8 && !signal.aborted) {
        await new Promise((r) => setTimeout(r, 8));
      }

      const elapsedSec = (performance.now() - startedAt) / 1000;
      const avgPerFrame = elapsedSec / (f + 1);
      const eta = Math.max(0, Math.round(avgPerFrame * (totalFrames - f - 1)));
      const percent = Math.round(8 + ((f + 1) / totalFrames) * (supportsAac ? 78 : 88));

      onProgress({
        phase: 'rendering',
        percent,
        currentFrame: f + 1,
        totalFrames,
        etaSeconds: eta,
        message: `Rendering frame ${f + 1} / ${totalFrames}`,
        format: 'mp4',
      });
    }

    await videoEncoder.flush();
    videoEncoder.close();
  } catch (err) {
    cache.dispose();
    try {
      videoEncoder.close();
    } catch {
      // ignore
    }
    throw err;
  }

  cache.dispose();

  if (supportsAac && audioBuffer) {
    onProgress({
      phase: 'audio',
      percent: 90,
      currentFrame: totalFrames,
      totalFrames,
      etaSeconds: 1,
      message: 'Encoding audio track…',
      format: 'mp4',
    });
    await encodeAudioBufferToMuxer(audioBuffer, muxer, signal, audioBitrateKbps);
  }

  if (signal.aborted) {
    throw new Error('EXPORT_CANCELLED');
  }

  onProgress({
    phase: 'finalizing',
    percent: 97,
    currentFrame: totalFrames,
    totalFrames,
    etaSeconds: 0,
    message: 'Finalizing MP4 container…',
    format: 'mp4',
  });

  muxer.finalize();
  const blob = new Blob([target.buffer], { type: 'video/mp4' });
  const safeName = project.name.trim().replace(/[^a-zA-Z0-9_-]/g, '_') || 'cutstudio_export';
  const suffix = settings.fileSuffix || '';

  onProgress({
    phase: 'done',
    percent: 100,
    currentFrame: totalFrames,
    totalFrames,
    etaSeconds: 0,
    message: 'Export complete',
    format: 'mp4',
  });

  return { blob, format: 'mp4', fileName: `${safeName}${suffix}.mp4` };
}
