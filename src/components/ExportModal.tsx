import React, { useRef, useState } from 'react';
import { CheckCircle2, Download, Film, Share2, Smartphone, X } from 'lucide-react';
import { getProjectDuration } from '../lib/compositor';
import { exportProjectToVideo, isWebCodecsSupported } from '../lib/exporter';
import { formatBytes, formatDurationShort } from '../lib/mediaUtils';
import { useEditorStore } from '../store/useEditorStore';
import type { ExportProgress, ExportSettings } from '../types/editor';

type ExportMode = 'story' | 'custom';
type QualityTier = 'compact' | 'balanced' | 'high';
type StoryTier = 'compact' | 'hd';

function computeCustomBitrateMbps(res: ExportSettings['resolution'], fps: number, tier: QualityTier): number {
  const base = res === '1080p' ? 6.5 : res === '720p' ? 4.0 : 2.0;
  const fpsMult = fps === 60 ? 1.35 : fps === 24 ? 0.9 : 1;
  const tierMult = tier === 'compact' ? 0.55 : tier === 'high' ? 1.28 : 1;
  return Math.max(0.8, Math.round(base * fpsMult * tierMult * 10) / 10);
}

export function ExportModal() {
  const open = useEditorStore((s) => s.exportOpen);
  const setExportOpen = useEditorStore((s) => s.setExportOpen);
  const project = useEditorStore((s) => s.project);
  const setAspectRatio = useEditorStore((s) => s.setAspectRatio);
  const showToast = useEditorStore((s) => s.showToast);

  const [mode, setMode] = useState<ExportMode>('story');
  const [storyTier, setStoryTier] = useState<StoryTier>('compact');
  const [resolution, setResolution] = useState<ExportSettings['resolution']>('720p');
  const [fps, setFps] = useState<ExportSettings['fps']>(30);
  const [quality, setQuality] = useState<QualityTier>('compact');

  const [exporting, setExporting] = useState(false);
  const [progress, setProgress] = useState<ExportProgress | null>(null);
  const [resultBlob, setResultBlob] = useState<Blob | null>(null);
  const [downloadUrl, setDownloadUrl] = useState<string | null>(null);
  const [downloadName, setDownloadName] = useState('cutstudio_export.mp4');
  const [resultSize, setResultSize] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);

  if (!open) return null;

  const totalDuration = getProjectDuration(project);
  const webCodecsReady = isWebCodecsSupported();

  // Compute exact output settings for current selection
  let outW: number;
  let outH: number;
  let outFps: ExportSettings['fps'];
  let bitrateMbps: number;
  let audioBitrateKbps: number;
  let fileSuffix = '';

  if (mode === 'story') {
    if (storyTier === 'compact') {
      outW = 720;
      outH = 1280;
      outFps = 30;
      bitrateMbps = 2.0; // Crisp on phone screens, ~3.8 MB per 15s Story
      audioBitrateKbps = 96;
    } else {
      outW = 1080;
      outH = 1920;
      outFps = 30;
      bitrateMbps = 3.2; // Full 1080p vertical Story, ~6 MB per 15s
      audioBitrateKbps = 96;
    }
    fileSuffix = '_ig_story';
  } else {
    const shortSide = resolution === '480p' ? 480 : resolution === '720p' ? 720 : 1080;
    const aspect = project.canvas.w / project.canvas.h;
    outW = Math.round((aspect >= 1 ? shortSide * aspect : shortSide) / 2) * 2;
    outH = Math.round((aspect >= 1 ? shortSide : shortSide / aspect) / 2) * 2;
    outFps = fps;
    bitrateMbps = computeCustomBitrateMbps(resolution, fps, quality);
    audioBitrateKbps = quality === 'compact' ? 96 : 128;
  }

  // Variable bitrate averages ~80-90% of target ceiling plus audio track
  const estimatedBytes = Math.round(
    (((bitrateMbps * 0.85 * 1_000_000) + audioBitrateKbps * 1000) / 8) * totalDuration
  );

  const canNativeShare =
    typeof navigator !== 'undefined' &&
    typeof navigator.share === 'function' &&
    typeof File !== 'undefined' &&
    !!resultBlob &&
    (() => {
      try {
        const f = new File([resultBlob], downloadName, { type: resultBlob.type || 'video/mp4' });
        return navigator.canShare ? navigator.canShare({ files: [f] }) : false;
      } catch {
        return false;
      }
    })();

  const handleClose = () => {
    if (exporting) {
      abortRef.current?.abort();
    }
    if (downloadUrl) {
      URL.revokeObjectURL(downloadUrl);
      setDownloadUrl(null);
    }
    setResultBlob(null);
    setExporting(false);
    setProgress(null);
    setErrorMsg(null);
    setExportOpen(false);
  };

  const handleStartExport = async () => {
    if (downloadUrl) {
      URL.revokeObjectURL(downloadUrl);
      setDownloadUrl(null);
    }
    setResultBlob(null);
    setErrorMsg(null);
    setExporting(true);
    const controller = new AbortController();
    abortRef.current = controller;

    const settings: ExportSettings = {
      preset: mode,
      resolution: mode === 'story' ? (storyTier === 'hd' ? '1080p' : '720p') : resolution,
      fps: outFps,
      bitrateMbps,
      quality: mode === 'story' ? 'compact' : quality,
      forceWidth: mode === 'story' ? outW : undefined,
      forceHeight: mode === 'story' ? outH : undefined,
      audioBitrateKbps,
      fileSuffix,
    };

    try {
      const result = await exportProjectToVideo(
        project,
        settings,
        (p) => setProgress(p),
        controller.signal
      );
      const url = URL.createObjectURL(result.blob);
      setResultBlob(result.blob);
      setDownloadUrl(url);
      setDownloadName(result.fileName);
      setResultSize(result.blob.size);
      setExporting(false);

      // Automatically trigger download
      const a = document.createElement('a');
      a.href = url;
      a.download = result.fileName;
      a.click();
    } catch (err) {
      setExporting(false);
      if (err instanceof Error && err.message === 'EXPORT_CANCELLED') {
        setProgress(null);
        setErrorMsg('Export cancelled.');
      } else {
        setErrorMsg(err instanceof Error ? err.message : 'Export failed.');
      }
    }
  };

  const handleShare = async () => {
    if (!resultBlob) return;
    try {
      const file = new File([resultBlob], downloadName, { type: resultBlob.type || 'video/mp4' });
      await navigator.share({
        title: project.name,
        files: [file],
      });
    } catch (err) {
      if ((err as Error)?.name !== 'AbortError') {
        showToast('Could not open share sheet');
      }
    }
  };

  const handleCancel = () => {
    abortRef.current?.abort();
  };

  return (
    <div
      data-exporting={exporting ? 'true' : undefined}
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-[2px] flex items-center justify-center p-4"
    >
      <div className="w-full max-w-[460px] rounded-xl bg-[#14171D] border border-[#282E3A] shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-[#222731]">
          <div className="flex items-center gap-2">
            <Film className="w-4 h-4 text-[#00D4C8]" />
            <h2 className="text-sm font-semibold text-[#F1F3F6]">Export Video</h2>
          </div>
          <button
            onClick={handleClose}
            className="p-1.5 rounded text-[#8C95A6] hover:text-white hover:bg-[#222731] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4">
          {!exporting && !downloadUrl && (
            <>
              {/* Mode Switcher */}
              <div className="grid grid-cols-2 gap-1.5 p-1 bg-[#0C0E12] rounded-lg border border-[#222731]">
                <button
                  onClick={() => setMode('story')}
                  className={`flex items-center justify-center gap-1.5 py-2 rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    mode === 'story'
                      ? 'bg-[#222833] text-[#00D4C8]'
                      : 'text-[#8C95A6] hover:text-[#E5E9F0]'
                  }`}
                >
                  <Smartphone className="w-3.5 h-3.5" />
                  <span>Instagram Story</span>
                </button>
                <button
                  onClick={() => setMode('custom')}
                  className={`flex items-center justify-center gap-1.5 py-2 rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    mode === 'custom'
                      ? 'bg-[#222833] text-[#00D4C8]'
                      : 'text-[#8C95A6] hover:text-[#E5E9F0]'
                  }`}
                >
                  <Film className="w-3.5 h-3.5" />
                  <span>Custom MP4</span>
                </button>
              </div>

              {mode === 'story' ? (
                <div className="space-y-3">
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      onClick={() => setStoryTier('compact')}
                      className={`p-3 rounded-lg border text-left transition-colors cursor-pointer ${
                        storyTier === 'compact'
                          ? 'bg-[#00D4C8]/12 border-[#00D4C8] text-[#F1F3F6]'
                          : 'bg-[#1B1F27] border-[#282E3A] text-[#C5CBD6] hover:border-[#3A4252]'
                      }`}
                    >
                      <div className="text-xs font-semibold">Compact (Small Size)</div>
                      <div className="text-[11px] font-mono text-[#8C95A6] mt-0.5 tabular-nums">
                        720×1280 · 2.0 Mbps
                      </div>
                    </button>

                    <button
                      onClick={() => setStoryTier('hd')}
                      className={`p-3 rounded-lg border text-left transition-colors cursor-pointer ${
                        storyTier === 'hd'
                          ? 'bg-[#00D4C8]/12 border-[#00D4C8] text-[#F1F3F6]'
                          : 'bg-[#1B1F27] border-[#282E3A] text-[#C5CBD6] hover:border-[#3A4252]'
                      }`}
                    >
                      <div className="text-xs font-semibold">Story HD</div>
                      <div className="text-[11px] font-mono text-[#8C95A6] mt-0.5 tabular-nums">
                        1080×1920 · 3.2 Mbps
                      </div>
                    </button>
                  </div>

                  <p className="text-[11px] leading-relaxed text-[#8C95A6]">
                    Vertical 9:16 H.264 variable bitrate with 96 kbps AAC audio — tuned for sharp playback and small file size so Instagram uploads fast with minimal re-compression.
                  </p>

                  {project.canvas.aspectRatio !== '9:16' && (
                    <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-md bg-[#1A1E26] border border-[#2A313E]">
                      <span className="text-[11px] text-[#B8C0CE]">
                        Timeline is {project.canvas.aspectRatio} (exports centered 9:16)
                      </span>
                      <button
                        onClick={() => {
                          setAspectRatio('9:16');
                          setExportOpen(false);
                        }}
                        className="text-[11px] font-medium text-[#00D4C8] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        Reframe 9:16
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <div className="space-y-3.5">
                  <div className="space-y-1.5">
                    <label className="text-[11px] font-medium text-[#9BA3B0]">Resolution</label>
                    <div className="grid grid-cols-3 gap-2">
                      {(['480p', '720p', '1080p'] as const).map((res) => (
                        <button
                          key={res}
                          onClick={() => setResolution(res)}
                          className={`py-2 rounded-md text-xs font-mono font-medium border transition-colors cursor-pointer ${
                            resolution === res
                              ? 'bg-[#00D4C8]/15 border-[#00D4C8] text-[#00D4C8]'
                              : 'bg-[#1B1F27] border-[#282E3A] text-[#C5CBD6] hover:border-[#3A4252]'
                          }`}
                        >
                          {res}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-[11px] font-medium text-[#9BA3B0]">Frame Rate</label>
                    <div className="grid grid-cols-3 gap-2">
                      {([24, 30, 60] as const).map((rate) => (
                        <button
                          key={rate}
                          onClick={() => setFps(rate)}
                          className={`py-2 rounded-md text-xs font-mono font-medium border transition-colors cursor-pointer tabular-nums ${
                            fps === rate
                              ? 'bg-[#00D4C8]/15 border-[#00D4C8] text-[#00D4C8]'
                              : 'bg-[#1B1F27] border-[#282E3A] text-[#C5CBD6] hover:border-[#3A4252]'
                          }`}
                        >
                          {rate} fps
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-[11px] font-medium text-[#9BA3B0]">Size & Quality</label>
                    <div className="grid grid-cols-3 gap-2">
                      {([
                        { id: 'compact', label: 'Compact' },
                        { id: 'balanced', label: 'Balanced' },
                        { id: 'high', label: 'High' },
                      ] as { id: QualityTier; label: string }[]).map((t) => (
                        <button
                          key={t.id}
                          onClick={() => setQuality(t.id)}
                          className={`py-2 rounded-md text-xs font-medium border transition-colors cursor-pointer ${
                            quality === t.id
                              ? 'bg-[#00D4C8]/15 border-[#00D4C8] text-[#00D4C8]'
                              : 'bg-[#1B1F27] border-[#282E3A] text-[#C5CBD6] hover:border-[#3A4252]'
                          }`}
                        >
                          {t.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {/* Summary Metrics */}
              <div className="space-y-1.5 text-xs pt-3 border-t border-[#222731]">
                <div className="flex justify-between">
                  <span className="text-[#8C95A6]">Output</span>
                  <span className="font-mono text-[#E8ECF2] tabular-nums">
                    {outW} × {outH} · {outFps} fps · {webCodecsReady ? 'MP4' : 'WebM'}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#8C95A6]">Bitrate</span>
                  <span className="font-mono text-[#E8ECF2] tabular-nums">
                    {bitrateMbps.toFixed(1)} Mbps video · {audioBitrateKbps} kbps audio
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#8C95A6]">Duration · Est. Size</span>
                  <span className="font-mono text-[#00D4C8] font-medium tabular-nums">
                    {formatDurationShort(totalDuration)} · ~{formatBytes(estimatedBytes)}
                  </span>
                </div>
              </div>

              {errorMsg && (
                <p className="text-xs text-red-400 bg-red-500/10 border border-red-500/25 rounded px-3 py-2">
                  {errorMsg}
                </p>
              )}
            </>
          )}

          {exporting && progress && (
            <div className="space-y-3 py-2">
              <div className="flex items-center justify-between text-xs">
                <span className="text-[#E8ECF2] font-medium">{progress.message}</span>
                <span className="font-mono text-[#00D4C8] tabular-nums">{progress.percent}%</span>
              </div>
              <div className="h-2 w-full rounded-full bg-[#222731] overflow-hidden">
                <div
                  className="h-full bg-[#00D4C8] transition-all duration-150"
                  style={{ width: `${Math.max(2, progress.percent)}%` }}
                />
              </div>
              <div className="flex items-center justify-between text-[11px] font-mono text-[#8C95A6] tabular-nums">
                <span>
                  Frame {progress.currentFrame} / {progress.totalFrames}
                </span>
                <span>
                  {progress.etaSeconds > 0 ? `ETA ${progress.etaSeconds}s` : 'Wrapping up…'}
                </span>
              </div>
            </div>
          )}

          {!exporting && downloadUrl && (
            <div className="space-y-3.5 py-2 text-center">
              <CheckCircle2 className="w-10 h-10 text-[#00D4C8] mx-auto" />
              <div>
                <p className="text-sm font-semibold text-[#F1F3F6]">Your video is ready</p>
                <p className="text-xs font-mono text-[#8C95A6] mt-1 tabular-nums">
                  {downloadName} · {formatBytes(resultSize)}
                </p>
              </div>
              <div className="flex items-center justify-center gap-2 flex-wrap">
                {canNativeShare && (
                  <button
                    onClick={handleShare}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md bg-[#00D4C8] hover:bg-[#1AE4D8] text-[#061413] text-xs font-semibold transition-colors cursor-pointer"
                  >
                    <Share2 className="w-3.5 h-3.5" />
                    <span>Share to Instagram</span>
                  </button>
                )}
                <a
                  href={downloadUrl}
                  download={downloadName}
                  className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-md text-xs font-semibold transition-colors ${
                    canNativeShare
                      ? 'bg-[#222731] hover:bg-[#2C3340] text-[#E8ECF2]'
                      : 'bg-[#00D4C8] hover:bg-[#1AE4D8] text-[#061413]'
                  }`}
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download</span>
                </a>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 bg-[#101216] border-t border-[#222731] flex items-center justify-end gap-2">
          {exporting ? (
            <button
              onClick={handleCancel}
              className="px-4 py-2 rounded-md bg-[#222731] hover:bg-[#2C3340] text-xs font-medium text-[#E8ECF2] cursor-pointer"
            >
              Cancel
            </button>
          ) : downloadUrl ? (
            <button
              onClick={handleClose}
              className="px-4 py-2 rounded-md bg-[#222731] hover:bg-[#2C3340] text-xs font-medium text-[#E8ECF2] cursor-pointer"
            >
              Done
            </button>
          ) : (
            <>
              <button
                onClick={handleClose}
                className="px-3.5 py-2 rounded-md text-xs font-medium text-[#9BA3B0] hover:text-white cursor-pointer"
              >
                Cancel
              </button>
              <button
                onClick={handleStartExport}
                className="px-4 py-2 rounded-md bg-[#00D4C8] hover:bg-[#1AE4D8] text-[#061413] text-xs font-semibold cursor-pointer whitespace-nowrap"
              >
                {mode === 'story' ? 'Export Story MP4' : `Export ${webCodecsReady ? 'MP4' : 'WebM'}`}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
