import type { EditorProject, TimelineClip } from '../types/editor';

interface ActiveSourceNode {
  source: AudioBufferSourceNode;
  gain: GainNode;
}

/**
 * WebAudio real-time audio mixer synchronized with the editor playhead.
 * Supports per-clip volume, speed (playbackRate), fades, and track/clip mute.
 */
export class AudioMixerEngine {
  private ctx: AudioContext | null = null;
  private bufferCache = new Map<string, AudioBuffer>();
  private loadingPromises = new Map<string, Promise<AudioBuffer | null>>();
  private activeNodes: ActiveSourceNode[] = [];
  private masterGain: GainNode | null = null;
  private isMasterMuted = false;

  private ensureContext(): AudioContext {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.isMasterMuted ? 0 : 1;
      this.masterGain.connect(this.ctx.destination);
    }
    return this.ctx;
  }

  setMasterMuted(muted: boolean): void {
    this.isMasterMuted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setValueAtTime(muted ? 0 : 1, this.ctx.currentTime);
    }
  }

  async loadBuffer(src: string): Promise<AudioBuffer | null> {
    if (!src) return null;
    const cached = this.bufferCache.get(src);
    if (cached) return cached;
    const existing = this.loadingPromises.get(src);
    if (existing) return existing;

    const p = (async () => {
      try {
        const res = await fetch(src);
        const arr = await res.arrayBuffer();
        const ctx = this.ensureContext();
        const decoded = await ctx.decodeAudioData(arr);
        this.bufferCache.set(src, decoded);
        return decoded;
      } catch {
        return null;
      }
    })();

    this.loadingPromises.set(src, p);
    return p;
  }

  stopAll(): void {
    for (const node of this.activeNodes) {
      try {
        node.source.stop();
        node.source.disconnect();
        node.gain.disconnect();
      } catch {
        // already stopped
      }
    }
    this.activeNodes = [];
  }

  private getAudibleClips(project: EditorProject): TimelineClip[] {
    const list: TimelineClip[] = [];
    for (const track of project.tracks) {
      if (track.muted) continue;
      for (const clip of track.clips) {
        if (clip.props.muted || clip.props.volume <= 0.001) continue;
        if (clip.kind === 'audio' && clip.src) {
          list.push(clip);
        } else if (clip.kind === 'video' && clip.src) {
          const media = clip.mediaId ? project.media.find((m) => m.id === clip.mediaId) : undefined;
          if (!media || media.hasAudio !== false) {
            list.push(clip);
          }
        }
      }
    }
    return list;
  }

  async startPlayback(project: EditorProject, fromTime: number): Promise<void> {
    this.stopAll();
    const ctx = this.ensureContext();
    if (ctx.state === 'suspended') {
      await ctx.resume().catch(() => {});
    }

    const clips = this.getAudibleClips(project).filter((c) => c.start + c.duration > fromTime);
    if (clips.length === 0 || !this.masterGain) return;

    const loaded = await Promise.all(
      clips.map(async (clip) => ({
        clip,
        buffer: await this.loadBuffer(clip.src),
      }))
    );

    // Bail out if stop was called while decoding
    if (ctx.state !== 'running') return;
    const now = ctx.currentTime + 0.02;

    for (const { clip, buffer } of loaded) {
      if (!buffer) continue;
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      const speed = Math.max(0.25, Math.min(4, clip.props.speed));
      source.playbackRate.value = speed;

      const gain = ctx.createGain();
      const targetVol = Math.max(0, Math.min(2, clip.props.volume));

      const relStart = clip.start - fromTime;
      let startAt = now;
      let offsetInBuffer = clip.in;
      let playDuration = clip.duration;

      if (relStart >= 0) {
        startAt = now + relStart;
      } else {
        const elapsedOnTimeline = -relStart;
        offsetInBuffer = clip.in + elapsedOnTimeline * speed;
        playDuration = clip.duration - elapsedOnTimeline;
      }

      if (playDuration <= 0.02 || offsetInBuffer >= buffer.duration - 0.02) continue;

      const bufferDurationToPlay = Math.min(buffer.duration - offsetInBuffer, playDuration * speed);
      const timelinePlayDur = bufferDurationToPlay / speed;

      // Envelope with fade in / fade out
      const clipEndOnCtx = startAt + timelinePlayDur;
      const fadeIn = Math.min(clip.props.fadeIn, timelinePlayDur * 0.5);
      const fadeOut = Math.min(clip.props.fadeOut, timelinePlayDur * 0.5);

      gain.gain.setValueAtTime(targetVol, startAt);
      if (relStart >= 0 && fadeIn > 0.02) {
        gain.gain.setValueAtTime(0.0001, startAt);
        gain.gain.linearRampToValueAtTime(targetVol, startAt + fadeIn);
      }
      if (fadeOut > 0.02) {
        gain.gain.setValueAtTime(targetVol, Math.max(startAt, clipEndOnCtx - fadeOut));
        gain.gain.linearRampToValueAtTime(0.0001, clipEndOnCtx);
      }

      source.connect(gain);
      gain.connect(this.masterGain);
      source.start(startAt, Math.max(0, offsetInBuffer), Math.max(0.01, bufferDurationToPlay));
      this.activeNodes.push({ source, gain });
    }
  }

  dispose(): void {
    this.stopAll();
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
    this.bufferCache.clear();
  }
}

/**
 * Renders the complete project audio mix offline into a stereo AudioBuffer
 * for deterministic muxing into the exported MP4 file.
 */
export async function renderOfflineAudioMix(
  project: EditorProject,
  totalDuration: number,
  sampleRate = 48000
): Promise<AudioBuffer | null> {
  const audibleClips: TimelineClip[] = [];
  for (const track of project.tracks) {
    if (track.muted) continue;
    for (const clip of track.clips) {
      if (clip.props.muted || clip.props.volume <= 0.001) continue;
      if (clip.kind === 'audio' && clip.src) {
        audibleClips.push(clip);
      } else if (clip.kind === 'video' && clip.src) {
        const media = clip.mediaId ? project.media.find((m) => m.id === clip.mediaId) : undefined;
        if (!media || media.hasAudio !== false) {
          audibleClips.push(clip);
        }
      }
    }
  }

  if (audibleClips.length === 0) return null;

  const length = Math.max(1, Math.ceil(totalDuration * sampleRate));
  const offline = new OfflineAudioContext(2, length, sampleRate);
  let scheduledCount = 0;

  for (const clip of audibleClips) {
    try {
      const res = await fetch(clip.src);
      const arr = await res.arrayBuffer();
      const decoded = await offline.decodeAudioData(arr);

      const source = offline.createBufferSource();
      source.buffer = decoded;
      const speed = Math.max(0.25, Math.min(4, clip.props.speed));
      source.playbackRate.value = speed;

      const gain = offline.createGain();
      const targetVol = Math.max(0, Math.min(2, clip.props.volume));
      const startAt = Math.max(0, clip.start);
      const offset = Math.max(0, clip.in);
      if (offset >= decoded.duration - 0.01) continue;

      const maxSrcDur = Math.min(decoded.duration - offset, clip.duration * speed);
      const timelineDur = maxSrcDur / speed;
      if (timelineDur <= 0.01) continue;

      const endAt = startAt + timelineDur;
      const fadeIn = Math.min(clip.props.fadeIn, timelineDur * 0.5);
      const fadeOut = Math.min(clip.props.fadeOut, timelineDur * 0.5);

      gain.gain.setValueAtTime(targetVol, startAt);
      if (fadeIn > 0.02) {
        gain.gain.setValueAtTime(0.0001, startAt);
        gain.gain.linearRampToValueAtTime(targetVol, startAt + fadeIn);
      }
      if (fadeOut > 0.02) {
        gain.gain.setValueAtTime(targetVol, Math.max(startAt, endAt - fadeOut));
        gain.gain.linearRampToValueAtTime(0.0001, endAt);
      }

      source.connect(gain);
      gain.connect(offline.destination);
      source.start(startAt, offset, maxSrcDur);
      scheduledCount++;
    } catch {
      // Skip clips without decodable audio tracks (e.g. silent video)
    }
  }

  if (scheduledCount === 0) return null;
  return await offline.startRendering();
}
