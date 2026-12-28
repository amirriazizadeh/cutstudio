import React, { useEffect, useRef, useState } from 'react';
import {
  Maximize2,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { AudioMixerEngine } from '../lib/audioEngine';
import { getProjectDuration, MediaResourceCache, renderProjectFrame } from '../lib/compositor';
import { formatTimecode } from '../lib/mediaUtils';
import { useEditorStore } from '../store/useEditorStore';
import type { FitMode } from '../types/editor';

export function PlayerStage() {
  const project = useEditorStore((s) => s.project);
  const currentTime = useEditorStore((s) => s.currentTime);
  const isPlaying = useEditorStore((s) => s.isPlaying);
  const selectedClipId = useEditorStore((s) => s.selectedClipId);
  const fitMode = useEditorStore((s) => s.fitMode);
  const masterMuted = useEditorStore((s) => s.masterMuted);
  const togglePlay = useEditorStore((s) => s.togglePlay);
  const setIsPlaying = useEditorStore((s) => s.setIsPlaying);
  const setCurrentTime = useEditorStore((s) => s.setCurrentTime);
  const stepFrame = useEditorStore((s) => s.stepFrame);
  const setFitMode = useEditorStore((s) => s.setFitMode);
  const toggleMasterMute = useEditorStore((s) => s.toggleMasterMute);
  const updateClipProps = useEditorStore((s) => s.updateClipProps);
  const pushHistorySnapshot = useEditorStore((s) => s.pushHistorySnapshot);

  const stageRef = useRef<HTMLDivElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const cacheRef = useRef<MediaResourceCache | null>(null);
  const audioRef = useRef<AudioMixerEngine | null>(null);
  const rafRef = useRef<number | null>(null);
  const playOriginRef = useRef<{ wallMs: number; time: number }>({ wallMs: 0, time: 0 });
  const [canvasCssSize, setCanvasCssSize] = useState<{ w: number; h: number }>({ w: 640, h: 360 });
  const dragStateRef = useRef<{
    clipId: string;
    startClientX: number;
    startClientY: number;
    origX: number;
    origY: number;
  } | null>(null);

  const totalDuration = getProjectDuration(project);

  // Lazy-init compositor resource cache and audio engine
  useEffect(() => {
    cacheRef.current = new MediaResourceCache();
    audioRef.current = new AudioMixerEngine();
    return () => {
      cacheRef.current?.dispose();
      audioRef.current?.dispose();
    };
  }, []);

  useEffect(() => {
    audioRef.current?.setMasterMuted(masterMuted);
  }, [masterMuted]);

  // Measure viewport to maintain crisp aspect-ratio container fit
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;

    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      const pad = 28;
      const availW = Math.max(120, rect.width - pad * 2);
      const availH = Math.max(100, rect.height - pad * 2);
      const aspect = project.canvas.w / project.canvas.h;

      if (fitMode === 'actual') {
        const scale = Math.min(1, availW / project.canvas.w, availH / project.canvas.h);
        setCanvasCssSize({
          w: Math.round(project.canvas.w * Math.max(scale, 0.2)),
          h: Math.round(project.canvas.h * Math.max(scale, 0.2)),
        });
        return;
      }

      if (fitMode === 'fill') {
        setCanvasCssSize({ w: Math.round(availW), h: Math.round(availH) });
        return;
      }

      let w = availW;
      let h = w / aspect;
      if (h > availH) {
        h = availH;
        w = h * aspect;
      }
      setCanvasCssSize({ w: Math.round(w), h: Math.round(h) });
    };

    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(el);
    return () => ro.disconnect();
  }, [project.canvas.w, project.canvas.h, fitMode]);

  // Render single frame whenever paused state, time, or project updates
  useEffect(() => {
    const canvas = canvasRef.current;
    const cache = cacheRef.current;
    if (!canvas || !cache) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Preview canvas uses crisp capped resolution (max 1280px) for fast 60fps interaction
    const maxDim = 1280;
    const scale = Math.min(1, maxDim / Math.max(project.canvas.w, project.canvas.h));
    const renderW = Math.max(2, Math.round(project.canvas.w * scale));
    const renderH = Math.max(2, Math.round(project.canvas.h * scale));
    if (canvas.width !== renderW || canvas.height !== renderH) {
      canvas.width = renderW;
      canvas.height = renderH;
    }

    renderProjectFrame(ctx, project, currentTime, cache, {
      isPlaying,
      selectedClipId,
      showSelectionOutline: !isPlaying,
      targetWidth: renderW,
      targetHeight: renderH,
    });

    // If scrubbing an image that wasn't decoded yet, redraw once it loads
    const activeImages = project.tracks.flatMap((t) =>
      t.hidden ? [] : t.clips.filter((c) => c.kind === 'image' && currentTime >= c.start && currentTime < c.start + c.duration)
    );
    activeImages.forEach((c) => {
      if (!cache.getImage(c.src)) {
        cache.ensureImageLoaded(c.src).then(() => {
          const fresh = useEditorStore.getState();
          const c2 = canvasRef.current;
          const ctx2 = c2?.getContext('2d');
          if (c2 && ctx2 && cacheRef.current) {
            renderProjectFrame(ctx2, fresh.project, fresh.currentTime, cacheRef.current, {
              isPlaying: fresh.isPlaying,
              selectedClipId: fresh.selectedClipId,
              showSelectionOutline: !fresh.isPlaying,
              targetWidth: c2.width,
              targetHeight: c2.height,
            });
          }
        });
      }
    });
  }, [project, currentTime, isPlaying, selectedClipId]);

  // Playback loop synchronized with wall/audio clock
  useEffect(() => {
    const audio = audioRef.current;
    const cache = cacheRef.current;

    if (!isPlaying) {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      audio?.stopAll();
      cache?.pauseAllVideos();
      return;
    }

    const startTime = useEditorStore.getState().currentTime;
    playOriginRef.current = { wallMs: performance.now(), time: startTime };
    audio?.startPlayback(useEditorStore.getState().project, startTime);

    const tick = () => {
      const state = useEditorStore.getState();
      if (!state.isPlaying) return;

      const elapsed = (performance.now() - playOriginRef.current.wallMs) / 1000;
      const nextTime = playOriginRef.current.time + elapsed;
      const dur = getProjectDuration(state.project);

      if (nextTime >= dur) {
        setCurrentTime(dur);
        setIsPlaying(false);
        return;
      }

      setCurrentTime(nextTime);
      rafRef.current = requestAnimationFrame(tick);
    };

    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      audio?.stopAll();
      cache?.pauseAllVideos();
    };
  }, [isPlaying, setCurrentTime, setIsPlaying]);

  // Allow dragging the selected visual/text clip directly on the canvas stage
  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!selectedClipId || isPlaying) return;
    let selectedClip = null;
    for (const track of project.tracks) {
      const c = track.clips.find((cl) => cl.id === selectedClipId);
      if (c && c.kind !== 'audio' && currentTime >= c.start && currentTime < c.start + c.duration) {
        selectedClip = c;
        break;
      }
    }
    if (!selectedClip) return;

    pushHistorySnapshot();
    dragStateRef.current = {
      clipId: selectedClip.id,
      startClientX: e.clientX,
      startClientY: e.clientY,
      origX: selectedClip.props.x,
      origY: selectedClip.props.y,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const drag = dragStateRef.current;
    if (!drag || !canvasRef.current) return;
    const rect = canvasRef.current.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const dxPct = ((e.clientX - drag.startClientX) / rect.width) * 100;
    const dyPct = ((e.clientY - drag.startClientY) / rect.height) * 100;
    updateClipProps(
      drag.clipId,
      {
        x: Math.round((drag.origX + dxPct) * 10) / 10,
        y: Math.round((drag.origY + dyPct) * 10) / 10,
      },
      false
    );
  };

  const handleCanvasPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (dragStateRef.current) {
      e.currentTarget.releasePointerCapture(e.pointerId);
      dragStateRef.current = null;
    }
  };

  const handleFullscreen = () => {
    const el = stageRef.current;
    if (!el) return;
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    } else {
      el.requestFullscreen?.().catch(() => {});
    }
  };

  return (
    <section
      ref={stageRef}
      className="flex-1 min-w-0 flex flex-col bg-[#090A0D] h-full min-h-0 overflow-hidden"
    >
      {/* Canvas Stage */}
      <div
        ref={viewportRef}
        className="flex-1 min-h-0 flex items-center justify-center relative overflow-hidden"
      >
        <div
          className="relative shadow-[0_24px_60px_rgba(0,0,0,0.65)] ring-1 ring-white/8 bg-black overflow-hidden"
          style={{ width: canvasCssSize.w, height: canvasCssSize.h }}
        >
          <canvas
            ref={canvasRef}
            onPointerDown={handleCanvasPointerDown}
            onPointerMove={handleCanvasPointerMove}
            onPointerUp={handleCanvasPointerUp}
            className="w-full h-full block cursor-move"
          />
        </div>
      </div>

      {/* Transport Bar */}
      <div className="h-11 shrink-0 flex items-center justify-between px-4 bg-[#101216] border-t border-[#1F232C] select-none">
        {/* Timecode */}
        <div className="flex items-center gap-1.5 font-mono text-xs tabular-nums min-w-[138px]">
          <span className="text-[#00D4C8] font-medium">{formatTimecode(currentTime, true, project.canvas.fps)}</span>
          <span className="text-[#4F5666]">/</span>
          <span className="text-[#8C95A6]">{formatTimecode(totalDuration, true, project.canvas.fps)}</span>
        </div>

        {/* Center Playback Controls */}
        <div className="flex items-center gap-1.5">
          <button
            onClick={() => stepFrame(-1)}
            title="Previous frame (←)"
            className="p-1.5 rounded text-[#9BA3B0] hover:text-white hover:bg-[#1C2029] transition-colors cursor-pointer"
          >
            <SkipBack className="w-4 h-4" />
          </button>

          <button
            onClick={togglePlay}
            title={isPlaying ? 'Pause (Space)' : 'Play (Space)'}
            className="w-8 h-8 rounded-full bg-[#F1F3F6] hover:bg-white text-[#0B0C0F] flex items-center justify-center transition-transform active:scale-95 cursor-pointer"
          >
            {isPlaying ? <Pause className="w-4 h-4 fill-current" /> : <Play className="w-4 h-4 fill-current ml-0.5" />}
          </button>

          <button
            onClick={() => stepFrame(1)}
            title="Next frame (→)"
            className="p-1.5 rounded text-[#9BA3B0] hover:text-white hover:bg-[#1C2029] transition-colors cursor-pointer"
          >
            <SkipForward className="w-4 h-4" />
          </button>
        </div>

        {/* Right Utilities */}
        <div className="flex items-center gap-1.5 justify-end min-w-[138px]">
          <button
            onClick={toggleMasterMute}
            title={masterMuted ? 'Unmute preview' : 'Mute preview'}
            className={`p-1.5 rounded transition-colors cursor-pointer ${
              masterMuted ? 'text-red-400 bg-red-500/10' : 'text-[#9BA3B0] hover:text-white hover:bg-[#1C2029]'
            }`}
          >
            {masterMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
          </button>

          <select
            value={fitMode}
            onChange={(e) => setFitMode(e.target.value as FitMode)}
            title="Preview scaling"
            className="bg-[#181B21] border border-[#252A34] rounded px-1.5 py-1 text-[11px] font-medium text-[#C5CBD6] outline-none cursor-pointer"
          >
            <option value="fit">Fit</option>
            <option value="fill">Fill</option>
            <option value="actual">100%</option>
          </select>

          <button
            onClick={handleFullscreen}
            title="Fullscreen player"
            className="p-1.5 rounded text-[#9BA3B0] hover:text-white hover:bg-[#1C2029] transition-colors cursor-pointer"
          >
            <Maximize2 className="w-4 h-4" />
          </button>
        </div>
      </div>
    </section>
  );
}
