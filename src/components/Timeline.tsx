import React, { useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Copy,
  Eye,
  EyeOff,
  Film,
  FlipHorizontal2,
  Layers,
  Lock,
  Magnet,
  Maximize,
  Music,
  Plus,
  Scissors,
  Snowflake,
  Trash2,
  Type,
  Unlock,
  Volume2,
  VolumeX,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { getProjectDuration } from '../lib/compositor';
import { saveMediaBlob } from '../lib/idb';
import { BUILT_IN_AUDIO_PRESETS, getOrCreateBuiltInAudio, uid } from '../lib/mediaUtils';
import { TEXT_PRESETS } from '../lib/textPresets';
import { useEditorStore } from '../store/useEditorStore';
import type { MediaAsset, TimelineClip, TimelineTrack, TrackType } from '../types/editor';

const HEADER_WIDTH = 172;
const RULER_HEIGHT = 28;
const TRACK_HEIGHT = 50;

function formatRulerTime(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function getTrackIcon(type: TrackType) {
  switch (type) {
    case 'text':
      return Type;
    case 'overlay':
      return Layers;
    case 'audio':
      return Music;
    default:
      return Film;
  }
}

function getClipColors(clip: TimelineClip, selected: boolean): string {
  if (clip.kind === 'audio') {
    return selected
      ? 'bg-[#1D6A56] border-[#00D4C8] ring-1 ring-[#00D4C8]'
      : 'bg-[#154B3E] border-[#24735E]';
  }
  if (clip.kind === 'text') {
    return selected
      ? 'bg-[#6D4168] border-[#00D4C8] ring-1 ring-[#00D4C8]'
      : 'bg-[#52304E] border-[#764870]';
  }
  return selected
    ? 'bg-[#215975] border-[#00D4C8] ring-1 ring-[#00D4C8]'
    : 'bg-[#193F54] border-[#2B6482]';
}

interface WaveformBarsProps {
  waveform?: number[];
  widthPx: number;
}

function WaveformBars({ waveform, widthPx }: WaveformBarsProps) {
  const bars = useMemo(() => {
    const src = waveform && waveform.length > 0 ? waveform : Array.from({ length: 40 }, (_, i) => 0.35 + Math.abs(Math.sin(i * 0.6)) * 0.45);
    const targetCount = Math.max(8, Math.min(180, Math.floor(widthPx / 4)));
    const result: number[] = [];
    for (let i = 0; i < targetCount; i++) {
      const idx = Math.floor((i / targetCount) * src.length);
      result.push(src[idx] || 0.2);
    }
    return result;
  }, [waveform, widthPx]);

  return (
    <div className="absolute inset-x-0 bottom-0 h-[62%] flex items-end gap-[2px] px-1 pb-1 pointer-events-none opacity-80">
      {bars.map((amp, i) => (
        <div
          key={i}
          className="flex-1 bg-[#4EEAD2] rounded-t-[1px]"
          style={{ height: `${Math.max(10, Math.round(amp * 100))}%` }}
        />
      ))}
    </div>
  );
}

export function Timeline() {
  const project = useEditorStore((s) => s.project);
  const currentTime = useEditorStore((s) => s.currentTime);
  const selectedClipId = useEditorStore((s) => s.selectedClipId);
  const zoom = useEditorStore((s) => s.zoom);
  const snapEnabled = useEditorStore((s) => s.snapEnabled);

  const selectClip = useEditorStore((s) => s.selectClip);
  const setCurrentTime = useEditorStore((s) => s.setCurrentTime);
  const setIsPlaying = useEditorStore((s) => s.setIsPlaying);
  const setZoom = useEditorStore((s) => s.setZoom);
  const toggleSnap = useEditorStore((s) => s.toggleSnap);

  const splitClipAtPlayhead = useEditorStore((s) => s.splitClipAtPlayhead);
  const deleteClip = useEditorStore((s) => s.deleteClip);
  const duplicateClip = useEditorStore((s) => s.duplicateClip);
  const mirrorClip = useEditorStore((s) => s.mirrorClip);
  const setClipSpeed = useEditorStore((s) => s.setClipSpeed);
  const updateClipProps = useEditorStore((s) => s.updateClipProps);
  const moveClip = useEditorStore((s) => s.moveClip);
  const trimClip = useEditorStore((s) => s.trimClip);
  const pushHistorySnapshot = useEditorStore((s) => s.pushHistorySnapshot);

  const addTrack = useEditorStore((s) => s.addTrack);
  const deleteTrack = useEditorStore((s) => s.deleteTrack);
  const toggleTrackMute = useEditorStore((s) => s.toggleTrackMute);
  const toggleTrackHidden = useEditorStore((s) => s.toggleTrackHidden);
  const toggleTrackLocked = useEditorStore((s) => s.toggleTrackLocked);
  const reorderTrack = useEditorStore((s) => s.reorderTrack);
  const addMediaAsset = useEditorStore((s) => s.addMediaAsset);
  const addMediaToTimeline = useEditorStore((s) => s.addMediaToTimeline);
  const addTextPresetToTimeline = useEditorStore((s) => s.addTextPresetToTimeline);
  const showToast = useEditorStore((s) => s.showToast);

  const scrollRef = useRef<HTMLDivElement>(null);
  const [addTrackOpen, setAddTrackOpen] = useState(false);
  const [speedMenuOpen, setSpeedMenuOpen] = useState(false);
  const [dragHoverTrackId, setDragHoverTrackId] = useState<string | null>(null);

  const dragOpRef = useRef<{
    type: 'move' | 'trim-in' | 'trim-out' | 'scrub';
    clipId?: string;
    trackId?: string;
    startX: number;
    origStart?: number;
    origEnd?: number;
  } | null>(null);

  const totalDuration = Math.max(getProjectDuration(project) + 12, 24);
  const timelineWidth = Math.max(960, Math.round(totalDuration * zoom));

  const selectedClip = (() => {
    if (!selectedClipId) return null;
    for (const t of project.tracks) {
      const c = t.clips.find((cl) => cl.id === selectedClipId);
      if (c) return c;
    }
    return null;
  })();

  const getMediaForClip = (clip: TimelineClip): MediaAsset | undefined => {
    if (!clip.mediaId) return undefined;
    return project.media.find((m) => m.id === clip.mediaId);
  };

  // Adaptive ruler tick interval based on zoom
  const majorTickSec = zoom >= 120 ? 1 : zoom >= 60 ? 2 : zoom >= 34 ? 5 : 10;
  const ticks: number[] = [];
  for (let t = 0; t <= totalDuration; t += majorTickSec) {
    ticks.push(t);
  }

  const getSnapPoints = (excludeClipId?: string): number[] => {
    const pts = [0, currentTime];
    for (const tr of project.tracks) {
      for (const c of tr.clips) {
        if (c.id === excludeClipId) continue;
        pts.push(c.start, c.start + c.duration);
      }
    }
    return pts;
  };

  const applySnap = (time: number, excludeClipId?: string): number => {
    if (!snapEnabled) return Math.max(0, time);
    const thresholdSec = 8 / zoom;
    const pts = getSnapPoints(excludeClipId);
    let best = time;
    let bestDist = thresholdSec;
    for (const p of pts) {
      const d = Math.abs(time - p);
      if (d < bestDist) {
        bestDist = d;
        best = p;
      }
    }
    return Math.max(0, best);
  };

  const clientXToTimelineTime = (clientX: number): number => {
    const scroller = scrollRef.current;
    if (!scroller) return 0;
    const rect = scroller.getBoundingClientRect();
    const xInside = clientX - rect.left + scroller.scrollLeft;
    return Math.max(0, xInside / zoom);
  };

  const handleRulerPointerDown = (e: React.PointerEvent) => {
    setIsPlaying(false);
    setCurrentTime(clientXToTimelineTime(e.clientX));
    dragOpRef.current = { type: 'scrub', startX: e.clientX };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMoveGlobal = (e: React.PointerEvent) => {
    const op = dragOpRef.current;
    if (!op) return;

    if (op.type === 'scrub') {
      setCurrentTime(clientXToTimelineTime(e.clientX));
      return;
    }

    const dxSec = (e.clientX - op.startX) / zoom;

    if (op.type === 'move' && op.clipId && op.origStart !== undefined) {
      const rawStart = Math.max(0, op.origStart + dxSec);
      const snapped = applySnap(rawStart, op.clipId);
      // Detect hovered track by pointer Y
      const els = document.elementsFromPoint(e.clientX, e.clientY);
      const trackEl = els.find((el) => el instanceof HTMLElement && el.dataset.trackId) as HTMLElement | undefined;
      const targetTrackId = trackEl?.dataset.trackId || op.trackId;
      moveClip(op.clipId, snapped, targetTrackId, false);
    } else if (op.type === 'trim-in' && op.clipId && op.origStart !== undefined) {
      const rawStart = Math.max(0, op.origStart + dxSec);
      const snapped = applySnap(rawStart, op.clipId);
      trimClip(op.clipId, 'in', snapped, false);
    } else if (op.type === 'trim-out' && op.clipId && op.origEnd !== undefined) {
      const rawEnd = Math.max(0.2, op.origEnd + dxSec);
      const snapped = applySnap(rawEnd, op.clipId);
      trimClip(op.clipId, 'out', snapped, false);
    }
  };

  const handlePointerUpGlobal = (e: React.PointerEvent) => {
    if (dragOpRef.current) {
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      dragOpRef.current = null;
    }
  };

  const handleClipPointerDown = (
    e: React.PointerEvent,
    clip: TimelineClip,
    track: TimelineTrack,
    type: 'move' | 'trim-in' | 'trim-out'
  ) => {
    e.stopPropagation();
    selectClip(clip.id, track.id);
    if (track.locked) return;
    pushHistorySnapshot();
    dragOpRef.current = {
      type,
      clipId: clip.id,
      trackId: track.id,
      startX: e.clientX,
      origStart: clip.start,
      origEnd: clip.start + clip.duration,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleTrackDrop = (e: React.DragEvent, track: TimelineTrack) => {
    e.preventDefault();
    setDragHoverTrackId(null);
    if (track.locked) {
      showToast('Track is locked');
      return;
    }
    const dropTime = applySnap(clientXToTimelineTime(e.clientX));

    const mediaId = e.dataTransfer.getData('application/x-cutstudio-media');
    if (mediaId) {
      const asset = project.media.find((m) => m.id === mediaId);
      if (asset) addMediaToTimeline(asset, track.id, dropTime);
      return;
    }

    const textPresetId = e.dataTransfer.getData('application/x-cutstudio-text');
    if (textPresetId) {
      const preset = TEXT_PRESETS.find((p) => p.id === textPresetId);
      if (preset) addTextPresetToTimeline(preset, dropTime);
      return;
    }

    const audioPresetId = e.dataTransfer.getData('application/x-cutstudio-audio-preset');
    if (audioPresetId) {
      const preset = BUILT_IN_AUDIO_PRESETS.find((p) => p.id === audioPresetId);
      if (preset) {
        const built = getOrCreateBuiltInAudio(preset);
        const asset: MediaAsset = {
          id: preset.id,
          name: preset.name,
          kind: 'audio',
          mimeType: 'audio/wav',
          src: built.url,
          isBuiltIn: true,
          duration: preset.duration,
          waveform: built.waveform,
          hasAudio: true,
        };
        addMediaToTimeline(asset, track.id, dropTime);
      }
    }
  };

  // Capture freeze frame directly from the selected video/image clip at current playhead
  const handleFreezeFrame = async () => {
    let target = selectedClip;
    if (!target || (target.kind !== 'video' && target.kind !== 'image')) {
      for (const t of project.tracks) {
        const hit = t.clips.find(
          (c) => (c.kind === 'video' || c.kind === 'image') && currentTime >= c.start && currentTime < c.start + c.duration
        );
        if (hit) {
          target = hit;
          break;
        }
      }
    }
    if (!target) {
      showToast('Place playhead over a video or image clip');
      return;
    }

    try {
      const canvas = document.createElement('canvas');
      if (target.kind === 'image') {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        await new Promise<void>((resolve, reject) => {
          img.onload = () => resolve();
          img.onerror = () => reject(new Error('Image load failed'));
          img.src = target!.src;
        });
        canvas.width = img.naturalWidth;
        canvas.height = img.naturalHeight;
        canvas.getContext('2d')!.drawImage(img, 0, 0);
      } else {
        const video = document.createElement('video');
        video.crossOrigin = 'anonymous';
        video.muted = true;
        video.src = target.src;
        const localT = Math.max(0, Math.min(target.duration, currentTime - target.start));
        const seekT = target.in + localT * target.props.speed;
        await new Promise<void>((resolve, reject) => {
          video.onloadedmetadata = () => {
            video.currentTime = Math.min(Math.max(0, video.duration - 0.02), seekT);
          };
          video.onseeked = () => resolve();
          video.onerror = () => reject(new Error('Video frame capture failed'));
        });
        canvas.width = video.videoWidth || 1280;
        canvas.height = video.videoHeight || 720;
        canvas.getContext('2d')!.drawImage(video, 0, 0);
      }

      const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/jpeg', 0.92));
      if (!blob) throw new Error('Could not encode frame');
      const id = uid('frz');
      const key = `${id}_freeze.jpg`;
      saveMediaBlob(key, blob).catch(() => {});
      const url = URL.createObjectURL(blob);
      const asset: MediaAsset = {
        id,
        name: `Freeze — ${target.name}`,
        kind: 'image',
        mimeType: 'image/jpeg',
        src: url,
        storageKey: key,
        duration: 2.5,
        width: canvas.width,
        height: canvas.height,
        thumbnail: url,
        filmstrip: [url],
        hasAudio: false,
      };
      addMediaAsset(asset);
      addMediaToTimeline(asset, undefined, currentTime);
      showToast('Inserted 2.5s freeze frame');
    } catch {
      showToast('Could not capture freeze frame');
    }
  };

  const handleFitTimeline = () => {
    const scroller = scrollRef.current;
    if (!scroller) return;
    const dur = Math.max(getProjectDuration(project) + 2, 10);
    const fitZoom = Math.floor((scroller.clientWidth - 40) / dur);
    setZoom(Math.max(20, Math.min(200, fitZoom)));
  };

  return (
    <section className="h-[268px] sm:h-[282px] shrink-0 flex flex-col bg-[#0F1115] border-t border-[#22262F] select-none z-10">
      {/* Timeline Toolbar */}
      <div className="h-10 shrink-0 flex items-center justify-between gap-2 px-3 bg-[#13161C] border-b border-[#20242D]">
        {/* Left Editing Tools */}
        <div className="flex items-center gap-0.5 overflow-x-auto no-scrollbar">
          <button
            onClick={() => splitClipAtPlayhead()}
            title="Split clip at playhead (S)"
            className="flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium text-[#C5CBD6] hover:text-white hover:bg-[#1E232D] transition-colors whitespace-nowrap cursor-pointer"
          >
            <Scissors className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Split</span>
          </button>

          <button
            onClick={() => deleteClip()}
            disabled={!selectedClip}
            title="Delete selected clip (Delete)"
            className="p-1.5 rounded text-[#C5CBD6] hover:text-red-400 hover:bg-[#1E232D] disabled:opacity-30 transition-colors cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>

          <button
            onClick={() => duplicateClip()}
            disabled={!selectedClip}
            title="Duplicate clip"
            className="p-1.5 rounded text-[#C5CBD6] hover:text-white hover:bg-[#1E232D] disabled:opacity-30 transition-colors cursor-pointer"
          >
            <Copy className="w-3.5 h-3.5" />
          </button>

          <div className="h-4 w-px bg-[#252A35] mx-1" />

          <button
            onClick={handleFreezeFrame}
            title="Freeze frame at playhead"
            className="p-1.5 rounded text-[#C5CBD6] hover:text-white hover:bg-[#1E232D] transition-colors cursor-pointer"
          >
            <Snowflake className="w-3.5 h-3.5" />
          </button>

          <button
            onClick={() => mirrorClip()}
            disabled={!selectedClip || selectedClip.kind === 'audio'}
            title="Mirror clip horizontally"
            className="p-1.5 rounded text-[#C5CBD6] hover:text-white hover:bg-[#1E232D] disabled:opacity-30 transition-colors cursor-pointer"
          >
            <FlipHorizontal2 className="w-3.5 h-3.5" />
          </button>

          {/* Speed dropdown */}
          <div className="relative">
            <button
              onClick={() => setSpeedMenuOpen((v) => !v)}
              disabled={!selectedClip || selectedClip.kind === 'text'}
              title="Playback speed"
              className="px-2 py-1 rounded text-[11px] font-mono text-[#C5CBD6] hover:text-white hover:bg-[#1E232D] disabled:opacity-30 transition-colors tabular-nums cursor-pointer"
            >
              {selectedClip ? `${selectedClip.props.speed.toFixed(1)}×` : '1.0×'}
            </button>
            {speedMenuOpen && selectedClip && (
              <div
                onMouseLeave={() => setSpeedMenuOpen(false)}
                className="absolute left-0 top-full mt-1 bg-[#1A1D24] border border-[#2C3240] rounded-md shadow-xl py-1 z-40 min-w-[76px]"
              >
                {[0.25, 0.5, 1, 1.5, 2, 4].map((sp) => (
                  <button
                    key={sp}
                    onClick={() => {
                      setClipSpeed(selectedClip.id, sp);
                      setSpeedMenuOpen(false);
                    }}
                    className="w-full text-left px-3 py-1 text-[11px] font-mono text-[#E5E9F0] hover:bg-[#272D3A] hover:text-[#00D4C8] cursor-pointer tabular-nums"
                  >
                    {sp}×
                  </button>
                ))}
              </div>
            )}
          </div>

          <button
            onClick={() => selectedClip && updateClipProps(selectedClip.id, { muted: !selectedClip.props.muted })}
            disabled={!selectedClip || selectedClip.kind === 'text'}
            title="Mute selected clip"
            className={`p-1.5 rounded hover:bg-[#1E232D] disabled:opacity-30 transition-colors cursor-pointer ${
              selectedClip?.props.muted ? 'text-red-400' : 'text-[#C5CBD6] hover:text-white'
            }`}
          >
            {selectedClip?.props.muted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
          </button>

          <div className="h-4 w-px bg-[#252A35] mx-1" />

          {/* Add Track dropdown */}
          <div className="relative">
            <button
              onClick={() => setAddTrackOpen((v) => !v)}
              className="flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium text-[#C5CBD6] hover:text-white hover:bg-[#1E232D] transition-colors whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Add Track</span>
            </button>
            {addTrackOpen && (
              <div
                onMouseLeave={() => setAddTrackOpen(false)}
                className="absolute left-0 top-full mt-1 bg-[#1A1D24] border border-[#2C3240] rounded-md shadow-xl py-1 z-40 min-w-[136px]"
              >
                {([
                  { type: 'overlay', label: 'Video Overlay' },
                  { type: 'text', label: 'Text Track' },
                  { type: 'audio', label: 'Audio Track' },
                ] as { type: TrackType; label: string }[]).map((item) => (
                  <button
                    key={item.type}
                    onClick={() => {
                      addTrack(item.type);
                      setAddTrackOpen(false);
                    }}
                    className="w-full text-left px-3 py-1.5 text-[11px] text-[#E5E9F0] hover:bg-[#272D3A] hover:text-[#00D4C8] cursor-pointer"
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Right: Snap & Zoom */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            onClick={toggleSnap}
            title="Toggle magnetic snap"
            className={`flex items-center gap-1 px-2 py-1 rounded text-[11px] transition-colors cursor-pointer ${
              snapEnabled ? 'bg-[#00D4C8]/15 text-[#00D4C8]' : 'text-[#8C95A6] hover:text-white'
            }`}
          >
            <Magnet className="w-3.5 h-3.5" />
            <span className="hidden md:inline">Snap</span>
          </button>

          <div className="flex items-center gap-1.5">
            <button
              onClick={() => setZoom(zoom - 16)}
              title="Zoom out"
              className="p-1 text-[#8C95A6] hover:text-white cursor-pointer"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <input
              type="range"
              min={20}
              max={200}
              value={zoom}
              onChange={(e) => setZoom(parseInt(e.target.value, 10))}
              className="w-20 sm:w-24 studio-slider"
              aria-label="Timeline zoom"
            />
            <button
              onClick={() => setZoom(zoom + 16)}
              title="Zoom in"
              className="p-1 text-[#8C95A6] hover:text-white cursor-pointer"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={handleFitTimeline}
              title="Fit timeline to view"
              className="p-1 text-[#8C95A6] hover:text-white cursor-pointer hidden sm:block"
            >
              <Maximize className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Main Timeline Grid (Headers + Scrollable Lanes) */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        {/* Track Headers Column */}
        <div
          className="shrink-0 bg-[#121419] border-r border-[#20242D] flex flex-col overflow-hidden"
          style={{ width: HEADER_WIDTH }}
        >
          <div
            className="shrink-0 border-b border-[#20242D] px-3 flex items-center text-[10px] font-mono text-[#757E8F]"
            style={{ height: RULER_HEIGHT }}
          >
            TRACKS
          </div>
          <div className="flex-1 overflow-y-auto overflow-x-hidden divide-y divide-[#1A1E26]">
            {project.tracks.map((track, idx) => {
              const Icon = getTrackIcon(track.type);
              return (
                <div
                  key={track.id}
                  style={{ height: TRACK_HEIGHT }}
                  className="group px-2.5 flex items-center justify-between gap-1 hover:bg-[#171A21] transition-colors"
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    <Icon className="w-3.5 h-3.5 text-[#7D8696] shrink-0" />
                    <span className="text-[11px] font-medium text-[#D2D7E0] truncate">{track.name}</span>
                  </div>

                  <div className="flex items-center gap-0.5 shrink-0">
                    {track.type !== 'text' && (
                      <button
                        onClick={() => toggleTrackMute(track.id)}
                        title={track.muted ? 'Unmute track' : 'Mute track'}
                        className={`p-1 rounded hover:bg-[#252A36] cursor-pointer ${
                          track.muted ? 'text-red-400' : 'text-[#6D7686] hover:text-[#E5E9F0]'
                        }`}
                      >
                        {track.muted ? <VolumeX className="w-3 h-3" /> : <Volume2 className="w-3 h-3" />}
                      </button>
                    )}
                    {track.type !== 'audio' && (
                      <button
                        onClick={() => toggleTrackHidden(track.id)}
                        title={track.hidden ? 'Show track' : 'Hide track'}
                        className={`p-1 rounded hover:bg-[#252A36] cursor-pointer ${
                          track.hidden ? 'text-amber-400' : 'text-[#6D7686] hover:text-[#E5E9F0]'
                        }`}
                      >
                        {track.hidden ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                      </button>
                    )}
                    <button
                      onClick={() => toggleTrackLocked(track.id)}
                      title={track.locked ? 'Unlock track' : 'Lock track'}
                      className={`p-1 rounded hover:bg-[#252A36] cursor-pointer ${
                        track.locked ? 'text-[#00D4C8]' : 'text-[#6D7686] hover:text-[#E5E9F0]'
                      }`}
                    >
                      {track.locked ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
                    </button>

                    {/* Tiny reorder controls shown on hover */}
                    <div className="hidden group-hover:flex flex-col">
                      <button
                        onClick={() => reorderTrack(track.id, 'up')}
                        disabled={idx === 0}
                        title="Move track up"
                        className="text-[#6D7686] hover:text-white disabled:opacity-20 cursor-pointer leading-none"
                      >
                        <ChevronUp className="w-2.5 h-2.5" />
                      </button>
                      <button
                        onClick={() => reorderTrack(track.id, 'down')}
                        disabled={idx === project.tracks.length - 1}
                        title="Move track down"
                        className="text-[#6D7686] hover:text-white disabled:opacity-20 cursor-pointer leading-none"
                      >
                        <ChevronDown className="w-2.5 h-2.5" />
                      </button>
                    </div>
                    {project.tracks.length > 1 && (
                      <button
                        onClick={() => deleteTrack(track.id)}
                        title="Remove empty track"
                        className="hidden group-hover:flex p-0.5 text-[#6D7686] hover:text-red-400 cursor-pointer"
                      >
                        <Trash2 className="w-2.5 h-2.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Scrollable Ruler + Tracks Canvas */}
        <div
          ref={scrollRef}
          onPointerMove={handlePointerMoveGlobal}
          onPointerUp={handlePointerUpGlobal}
          onPointerCancel={handlePointerUpGlobal}
          onClick={(e) => {
            if (e.target === e.currentTarget) selectClip(null);
          }}
          className="flex-1 overflow-auto relative bg-[#0C0E12]"
        >
          <div style={{ width: timelineWidth }} className="relative min-h-full">
            {/* Time Ruler */}
            <div
              onPointerDown={handleRulerPointerDown}
              style={{ height: RULER_HEIGHT }}
              className="sticky top-0 z-20 bg-[#121419] border-b border-[#22262F] cursor-ew-resize"
            >
              {ticks.map((sec) => (
                <div
                  key={sec}
                  style={{ left: sec * zoom }}
                  className="absolute top-0 bottom-0 flex flex-col justify-end pointer-events-none"
                >
                  <span className="text-[10px] font-mono text-[#7D8696] pl-1 leading-none mb-1 tabular-nums">
                    {formatRulerTime(sec)}
                  </span>
                  <div className="w-px h-2 bg-[#363C4B]" />
                </div>
              ))}
            </div>

            {/* Track Lanes */}
            <div className="divide-y divide-[#171A22] relative">
              {project.tracks.map((track) => {
                const isDropOver = dragHoverTrackId === track.id;
                return (
                  <div
                    key={track.id}
                    data-track-id={track.id}
                    style={{ height: TRACK_HEIGHT }}
                    onClick={() => selectClip(null, track.id)}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDragHoverTrackId(track.id);
                    }}
                    onDragLeave={() => setDragHoverTrackId(null)}
                    onDrop={(e) => handleTrackDrop(e, track)}
                    className={`relative transition-colors ${
                      isDropOver ? 'bg-[#00D4C8]/10' : track.hidden ? 'opacity-45' : ''
                    }`}
                  >
                    {track.clips.map((clip) => {
                      const selected = selectedClipId === clip.id;
                      const left = clip.start * zoom;
                      const width = Math.max(18, clip.duration * zoom);
                      const media = getMediaForClip(clip);
                      const filmstrip = media?.filmstrip || (media?.thumbnail ? [media.thumbnail] : []);

                      return (
                        <div
                          key={clip.id}
                          style={{ left, width, top: 4, bottom: 4 }}
                          onPointerDown={(e) => handleClipPointerDown(e, clip, track, 'move')}
                          onClick={(e) => e.stopPropagation()}
                          className={`absolute rounded-[5px] border overflow-hidden cursor-grab active:cursor-grabbing transition-shadow ${getClipColors(clip, selected)} ${
                            track.locked ? 'opacity-60 cursor-not-allowed' : ''
                          }`}
                        >
                          {/* Video/Image filmstrip background */}
                          {(clip.kind === 'video' || clip.kind === 'image') && filmstrip.length > 0 && (
                            <div className="absolute inset-0 flex overflow-hidden pointer-events-none opacity-80">
                              {Array.from({ length: Math.max(1, Math.ceil(width / 64)) }).map((_, i) => (
                                <img
                                  key={i}
                                  src={filmstrip[i % filmstrip.length]}
                                  alt=""
                                  referrerPolicy="no-referrer"
                                  className="h-full w-16 shrink-0 object-cover"
                                  draggable={false}
                                />
                              ))}
                            </div>
                          )}

                          {/* Audio waveform bars */}
                          {clip.kind === 'audio' && (
                            <WaveformBars waveform={media?.waveform} widthPx={width} />
                          )}

                          {/* Top scrim + Clip label */}
                          <div className="relative z-10 px-2 pt-0.5 flex items-center justify-between gap-1 pointer-events-none">
                            <span className="text-[10px] font-medium text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)] truncate">
                              {clip.name}
                            </span>
                            {clip.props.speed !== 1 && (
                              <span className="text-[9px] font-mono text-[#00F0E0] bg-black/50 px-1 rounded tabular-nums shrink-0">
                                {clip.props.speed.toFixed(1)}×
                              </span>
                            )}
                          </div>

                          {/* Left Trim Handle */}
                          <div
                            onPointerDown={(e) => handleClipPointerDown(e, clip, track, 'trim-in')}
                            className={`absolute left-0 top-0 bottom-0 w-2 cursor-ew-resize z-20 flex items-center justify-center transition-opacity ${
                              selected ? 'bg-[#00D4C8]/90 opacity-100' : 'hover:bg-white/40 opacity-0 hover:opacity-100'
                            }`}
                          >
                            <div className="w-[2px] h-3.5 rounded-full bg-[#061413]" />
                          </div>

                          {/* Right Trim Handle */}
                          <div
                            onPointerDown={(e) => handleClipPointerDown(e, clip, track, 'trim-out')}
                            className={`absolute right-0 top-0 bottom-0 w-2 cursor-ew-resize z-20 flex items-center justify-center transition-opacity ${
                              selected ? 'bg-[#00D4C8]/90 opacity-100' : 'hover:bg-white/40 opacity-0 hover:opacity-100'
                            }`}
                          >
                            <div className="w-[2px] h-3.5 rounded-full bg-[#061413]" />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                );
              })}
            </div>

            {/* Vertical Playhead */}
            <div
              style={{ left: currentTime * zoom }}
              className="absolute top-0 bottom-0 w-[1.5px] bg-[#00D4C8] pointer-events-none z-30 shadow-[0_0_8px_rgba(0,212,200,0.5)]"
            >
              <div
                onPointerDown={handleRulerPointerDown}
                className="w-3 h-3 -ml-[5.25px] bg-[#00D4C8] rounded-b-[4px] rounded-t-[2px] pointer-events-auto cursor-ew-resize shadow"
              />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
