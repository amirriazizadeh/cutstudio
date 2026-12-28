import React, { useRef, useState } from 'react';
import { CheckCircle2, Download, Film, X } from 'lucide-react';
import { getProjectDuration } from '../lib/compositor';
import { exportProjectToVideo, isWebCodecsSupported } from '../lib/exporter';
import { formatBytes, formatDurationShort } from '../lib/mediaUtils';
import { useEditorStore } from '../store/useEditorStore';
import type { ExportProgress, ExportSettings } from '../types/editor';

export function ExportModal() {
  const open = useEditorStore((s) => s.exportOpen);
  const setExportOpen = useEditorStore((s) => s.setExportOpen);
  const project = useEditorStore((s) => s.project);

  const [resolution, setResolution] = useState<ExportSettings['resolution']>('720p');
  const [fps, setFps] = useState<ExportSettings['fps']>(30);
  const [exporting, setExporting] = useState(false);
  const [progress, setProgress] = useState<ExportProgress | null>(null);
  const [downloadUrl, setDownloadUrl] = useState<string | null>(null);
  const [downloadName, setDownloadName] = useState('cutstudio_export.mp4');
  const [resultSize, setResultSize] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);

  if (!open) return null;

  const totalDuration = getProjectDuration(project);
  const bitrateMbps = resolution === '1080p' ? 8 : resolution === '720p' ? 5 : 2.5;
  const estimatedBytes = Math.round(((bitrateMbps * 1_000_000) / 8) * totalDuration);
  const webCodecsReady = isWebCodecsSupported();

  const shortSide = resolution === '480p' ? 480 : resolution === '720p' ? 720 : 1080;
  const aspect = project.canvas.w / project.canvas.h;
  const outW = Math.round((aspect >= 1 ? shortSide * aspect : shortSide) / 2) * 2;
  const outH = Math.round((aspect >= 1 ? shortSide : shortSide / aspect) / 2) * 2;

  const handleClose = () => {
    if (exporting) {
      abortRef.current?.abort();
    }
    if (downloadUrl) {
      URL.revokeObjectURL(downloadUrl);
      setDownloadUrl(null);
    }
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
    setErrorMsg(null);
    setExporting(true);
    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const result = await exportProjectToVideo(
        project,
        { resolution, fps, bitrateMbps },
        (p) => setProgress(p),
        controller.signal
      );
      const url = URL.createObjectURL(result.blob);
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

  const handleCancel = () => {
    abortRef.current?.abort();
  };

  return (
    <div
      data-exporting={exporting ? 'true' : undefined}
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-[2px] flex items-center justify-center p-4"
    >
      <div className="w-full max-w-[440px] rounded-xl bg-[#14171D] border border-[#282E3A] shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#222731]">
          <div className="flex items-center gap-2">
            <Film className="w-4 h-4 text-[#00D4C8]" />
            <h2 className="text-sm font-semibold text-[#F1F3F6]">Export Video</h2>
          </div>
          <button
            onClick={handleClose}
            className="p-1 rounded text-[#8C95A6] hover:text-white hover:bg-[#222731] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-5">
          {!exporting && !downloadUrl && (
            <>
              <div className="space-y-2">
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

              <div className="space-y-2">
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

              <div className="space-y-1.5 text-xs pt-2 border-t border-[#222731]">
                <div className="flex justify-between">
                  <span className="text-[#8C95A6]">Output</span>
                  <span className="font-mono text-[#E8ECF2] tabular-nums">
                    {outW} × {outH} · {webCodecsReady ? 'MP4 (H.264)' : 'WebM (fallback)'}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#8C95A6]">Duration</span>
                  <span className="font-mono text-[#E8ECF2] tabular-nums">{formatDurationShort(totalDuration)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#8C95A6]">Est. Size</span>
                  <span className="font-mono text-[#E8ECF2] tabular-nums">~{formatBytes(estimatedBytes)}</span>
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
            <div className="space-y-3 py-2 text-center">
              <CheckCircle2 className="w-10 h-10 text-[#00D4C8] mx-auto" />
              <div>
                <p className="text-sm font-semibold text-[#F1F3F6]">Your video is ready</p>
                <p className="text-xs font-mono text-[#8C95A6] mt-1 tabular-nums">
                  {downloadName} · {formatBytes(resultSize)}
                </p>
              </div>
              <a
                href={downloadUrl}
                download={downloadName}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-md bg-[#00D4C8] hover:bg-[#1AE4D8] text-[#061413] text-xs font-semibold transition-colors"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download Again</span>
              </a>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 bg-[#101216] border-t border-[#222731] flex items-center justify-end gap-2">
          {exporting ? (
            <button
              onClick={handleCancel}
              className="px-4 py-1.5 rounded-md bg-[#222731] hover:bg-[#2C3340] text-xs font-medium text-[#E8ECF2] cursor-pointer"
            >
              Cancel
            </button>
          ) : downloadUrl ? (
            <button
              onClick={handleClose}
              className="px-4 py-1.5 rounded-md bg-[#222731] hover:bg-[#2C3340] text-xs font-medium text-[#E8ECF2] cursor-pointer"
            >
              Done
            </button>
          ) : (
            <>
              <button
                onClick={handleClose}
                className="px-3.5 py-1.5 rounded-md text-xs font-medium text-[#9BA3B0] hover:text-white cursor-pointer"
              >
                Cancel
              </button>
              <button
                onClick={handleStartExport}
                className="px-4 py-1.5 rounded-md bg-[#00D4C8] hover:bg-[#1AE4D8] text-[#061413] text-xs font-semibold cursor-pointer"
              >
                Export {webCodecsReady ? 'MP4' : 'WebM'}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
