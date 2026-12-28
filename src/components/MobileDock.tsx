import React, { useRef, useState } from 'react';
import {
  Copy,
  Film,
  FlipHorizontal2,
  Image as ImageIcon,
  Mic,
  Music,
  Palette,
  Play,
  Plus,
  Ratio,
  Scissors,
  SlidersHorizontal,
  Square,
  Trash2,
  Type,
  Upload,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { saveMediaBlob } from '../lib/idb';
import {
  BUILT_IN_AUDIO_PRESETS,
  createMediaAssetFromFile,
  formatDurationShort,
  getOrCreateBuiltInAudio,
  probeAudioFile,
  uid,
  type BuiltInAudioPreset,
} from '../lib/mediaUtils';
import { TEXT_PRESETS } from '../lib/textPresets';
import { useEditorStore } from '../store/useEditorStore';
import {
  ASPECT_RATIO_PRESETS,
  DEFAULT_ADJUSTMENTS,
  type AspectRatioKey,
  type ClipAdjustments,
  type MediaAsset,
  type TimelineClip,
} from '../types/editor';

type MobileSheet = 'none' | 'media' | 'audio' | 'text' | 'edit' | 'adjust' | 'ratio';

const QUICK_FILTERS: { id: string; label: string; adjust: ClipAdjustments; swatch: string }[] = [
  { id: 'reset', label: 'Original', adjust: DEFAULT_ADJUSTMENTS, swatch: 'from-[#2A303C] to-[#1A1D24]' },
  { id: 'vivid', label: 'Vivid', adjust: { brightness: 106, contrast: 118, saturation: 138, blur: 0, sepia: 0, grayscale: 0 }, swatch: 'from-[#0E7490] to-[#F59E0B]' },
  { id: 'warm', label: 'Warm', adjust: { brightness: 103, contrast: 108, saturation: 112, blur: 0, sepia: 28, grayscale: 0 }, swatch: 'from-[#B45309] to-[#451A03]' },
  { id: 'cool', label: 'Cool', adjust: { brightness: 98, contrast: 116, saturation: 82, blur: 0, sepia: 0, grayscale: 18 }, swatch: 'from-[#334155] to-[#0F172A]' },
  { id: 'mono', label: 'B&W', adjust: { brightness: 102, contrast: 132, saturation: 0, blur: 0, sepia: 0, grayscale: 100 }, swatch: 'from-[#E5E7EB] to-[#111827]' },
  { id: 'soft', label: 'Fade', adjust: { brightness: 108, contrast: 90, saturation: 88, blur: 0, sepia: 12, grayscale: 0 }, swatch: 'from-[#6B7280] to-[#374151]' },
];

const RATIOS: AspectRatioKey[] = ['9:16', '16:9', '1:1', '4:5'];
const SPEED_OPTIONS = [0.5, 1, 1.5, 2, 3];

export function MobileDock() {
  const project = useEditorStore((s) => s.project);
  const selectedClipId = useEditorStore((s) => s.selectedClipId);
  const addMediaAsset = useEditorStore((s) => s.addMediaAsset);
  const addMediaToTimeline = useEditorStore((s) => s.addMediaToTimeline);
  const addTextPresetToTimeline = useEditorStore((s) => s.addTextPresetToTimeline);
  const splitClipAtPlayhead = useEditorStore((s) => s.splitClipAtPlayhead);
  const deleteClip = useEditorStore((s) => s.deleteClip);
  const duplicateClip = useEditorStore((s) => s.duplicateClip);
  const mirrorClip = useEditorStore((s) => s.mirrorClip);
  const setClipSpeed = useEditorStore((s) => s.setClipSpeed);
  const updateClipProps = useEditorStore((s) => s.updateClipProps);
  const updateClipAdjust = useEditorStore((s) => s.updateClipAdjust);
  const updateClipText = useEditorStore((s) => s.updateClipText);
  const setAspectRatio = useEditorStore((s) => s.setAspectRatio);
  const showToast = useEditorStore((s) => s.showToast);

  const [sheet, setSheet] = useState<MobileSheet>('none');
  const [importing, setImporting] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [recSeconds, setRecSeconds] = useState(0);
  const [previewingId, setPreviewingId] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recTimerRef = useRef<number | null>(null);
  const recChunksRef = useRef<BlobPart[]>([]);

  let selectedClip: TimelineClip | null = null;
  if (selectedClipId) {
    for (const track of project.tracks) {
      const hit = track.clips.find((c) => c.id === selectedClipId);
      if (hit) {
        selectedClip = hit;
        break;
      }
    }
  }

  const handleFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setImporting(true);
    let added = 0;
    for (const file of Array.from(files)) {
      try {
        const asset = await createMediaAssetFromFile(file, saveMediaBlob);
        addMediaAsset(asset);
        addMediaToTimeline(asset);
        added++;
      } catch (err) {
        showToast(err instanceof Error ? err.message : `Failed to import ${file.name}`);
      }
    }
    setImporting(false);
    if (added > 0) {
      showToast(`Added ${added} clip${added > 1 ? 's' : ''}`);
      setSheet('none');
    }
  };

  const handleTogglePreview = (preset: BuiltInAudioPreset) => {
    if (previewingId === preset.id) {
      previewAudioRef.current?.pause();
      setPreviewingId(null);
      return;
    }
    const built = getOrCreateBuiltInAudio(preset);
    if (!previewAudioRef.current) previewAudioRef.current = new Audio();
    previewAudioRef.current.src = built.url;
    previewAudioRef.current.onended = () => setPreviewingId(null);
    previewAudioRef.current.play().catch(() => {});
    setPreviewingId(preset.id);
  };

  const handleAddBuiltInAudio = (preset: BuiltInAudioPreset) => {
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
    addMediaToTimeline(asset);
    setSheet('none');
  };

  const handleVoiceoverToggle = async () => {
    if (isRecording) {
      mediaRecorderRef.current?.stop();
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      recChunksRef.current = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) recChunksRef.current.push(e.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        if (recTimerRef.current) {
          window.clearInterval(recTimerRef.current);
          recTimerRef.current = null;
        }
        setIsRecording(false);
        setRecSeconds(0);
        const blob = new Blob(recChunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        if (blob.size < 100) return;
        const id = uid('vo');
        const key = `${id}_voiceover.webm`;
        saveMediaBlob(key, blob).catch(() => {});
        const url = URL.createObjectURL(blob);
        try {
          const meta = await probeAudioFile(url);
          const asset: MediaAsset = {
            id,
            name: `Voiceover ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`,
            kind: 'audio',
            mimeType: blob.type,
            src: url,
            storageKey: key,
            duration: meta.duration,
            sizeBytes: blob.size,
            waveform: meta.waveform,
            hasAudio: true,
          };
          addMediaAsset(asset);
          addMediaToTimeline(asset);
          setSheet('none');
        } catch {
          showToast('Recorded audio could not be decoded');
        }
      };
      mediaRecorderRef.current = recorder;
      recorder.start();
      setIsRecording(true);
      setRecSeconds(0);
      recTimerRef.current = window.setInterval(() => setRecSeconds((s) => s + 1), 1000);
    } catch {
      showToast('Microphone permission denied');
    }
  };

  const toggleSheet = (target: MobileSheet) => {
    setSheet((cur) => (cur === target ? 'none' : target));
  };

  const dockItems: { id: MobileSheet; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
    { id: 'edit', label: 'Edit', icon: SlidersHorizontal },
    { id: 'media', label: 'Media', icon: Film },
    { id: 'audio', label: 'Audio', icon: Music },
    { id: 'text', label: 'Text', icon: Type },
    { id: 'adjust', label: 'Filters', icon: Palette },
    { id: 'ratio', label: 'Ratio', icon: Ratio },
  ];

  return (
    <div className="md:hidden shrink-0 relative z-30">
      {/* Slide-up Bottom Sheet Drawer */}
      {sheet !== 'none' && (
        <div className="fixed inset-x-0 bottom-[60px] z-40 max-h-[54vh] flex flex-col rounded-t-2xl bg-[#14171D] border-t border-x border-[#282E3A] shadow-[0_-18px_40px_rgba(0,0,0,0.65)]">
          {/* Grabber & Sheet Header */}
          <div className="shrink-0 px-4 pt-2 pb-2.5 border-b border-[#222731]">
            <div className="w-9 h-1 rounded-full bg-[#363D4B] mx-auto mb-2" />
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold text-[#F1F3F6] capitalize">
                {sheet === 'edit' ? (selectedClip ? `Edit · ${selectedClip.name}` : 'Edit Clip') : sheet === 'ratio' ? 'Canvas Ratio' : sheet}
              </h3>
              <button
                onClick={() => setSheet('none')}
                className="p-1.5 rounded-full text-[#8C95A6] hover:text-white hover:bg-[#222731]"
                aria-label="Close panel"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-3">
            {/* MEDIA SHEET */}
            {sheet === 'media' && (
              <>
                <button
                  onClick={() => fileInputRef.current?.click()}
                  className="w-full py-3 rounded-xl bg-[#00D4C8] text-[#061413] text-xs font-semibold flex items-center justify-center gap-2 active:scale-[0.99]"
                >
                  <Upload className="w-4 h-4" />
                  <span>{importing ? 'Importing…' : 'Add Video / Photo / Audio'}</span>
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  accept="video/*,audio/*,image/*"
                  onChange={(e) => {
                    handleFiles(e.target.files);
                    e.target.value = '';
                  }}
                  className="hidden"
                />
                <div className="grid grid-cols-3 gap-2">
                  {project.media.map((asset) => (
                    <button
                      key={asset.id}
                      onClick={() => {
                        addMediaToTimeline(asset);
                        setSheet('none');
                      }}
                      className="rounded-lg overflow-hidden bg-[#1A1E26] border border-[#282E3A] text-left active:scale-[0.98]"
                    >
                      <div className="aspect-video bg-[#0E1014] relative flex items-center justify-center">
                        {asset.kind === 'audio' ? (
                          <Music className="w-4 h-4 text-[#2ED3B7]" />
                        ) : asset.thumbnail ? (
                          <img src={asset.thumbnail} alt={asset.name} referrerPolicy="no-referrer" className="w-full h-full object-cover" />
                        ) : (
                          <ImageIcon className="w-4 h-4 text-[#586070]" />
                        )}
                      </div>
                      <div className="px-1.5 py-1">
                        <p className="text-[10px] text-[#E5E9F0] truncate">{asset.name}</p>
                        <p className="text-[9px] font-mono text-[#7D8696] tabular-nums">{formatDurationShort(asset.duration)}</p>
                      </div>
                    </button>
                  ))}
                </div>
              </>
            )}

            {/* AUDIO SHEET */}
            {sheet === 'audio' && (
              <>
                <button
                  onClick={handleVoiceoverToggle}
                  className={`w-full py-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-2 ${
                    isRecording
                      ? 'bg-red-500/20 text-red-300 border border-red-500/50'
                      : 'bg-[#1E232D] text-[#F1F3F6] border border-[#2E3545]'
                  }`}
                >
                  {isRecording ? <Square className="w-3.5 h-3.5 fill-current" /> : <Mic className="w-4 h-4 text-[#00D4C8]" />}
                  <span className="tabular-nums">{isRecording ? `Stop Recording (${recSeconds}s)` : 'Record Voiceover'}</span>
                </button>
                <div className="space-y-2">
                  {BUILT_IN_AUDIO_PRESETS.map((preset) => {
                    const playing = previewingId === preset.id;
                    return (
                      <div key={preset.id} className="flex items-center gap-2.5 p-2.5 rounded-xl bg-[#1A1E26] border border-[#282E3A]">
                        <button
                          onClick={() => handleTogglePreview(preset)}
                          className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 ${
                            playing ? 'bg-[#00D4C8] text-[#061413]' : 'bg-[#262C38] text-[#E5E9F0]'
                          }`}
                        >
                          {playing ? <Square className="w-3 h-3 fill-current" /> : <Play className="w-3.5 h-3.5 fill-current ml-0.5" />}
                        </button>
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-medium text-[#E5E9F0] truncate">{preset.name}</p>
                          <p className="text-[10px] font-mono text-[#7D8696] tabular-nums">
                            {preset.category} · {preset.duration.toFixed(1)}s
                          </p>
                        </div>
                        <button
                          onClick={() => handleAddBuiltInAudio(preset)}
                          className="w-9 h-9 rounded-lg bg-[#00D4C8] text-[#061413] flex items-center justify-center shrink-0"
                        >
                          <Plus className="w-4 h-4 stroke-[2.5]" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              </>
            )}

            {/* TEXT SHEET */}
            {sheet === 'text' && (
              <div className="space-y-2">
                {TEXT_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    onClick={() => {
                      addTextPresetToTimeline(preset);
                      setSheet('none');
                    }}
                    className="w-full p-3 rounded-xl bg-[#1A1E26] border border-[#282E3A] flex items-center justify-between text-left active:scale-[0.99]"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-bold truncate" style={{ color: preset.style.color, fontFamily: preset.style.fontFamily }}>
                        {preset.previewText}
                      </p>
                      <p className="text-[11px] text-[#8C95A6] mt-0.5">{preset.label} · {preset.duration}s</p>
                    </div>
                    <Plus className="w-4 h-4 text-[#00D4C8] shrink-0" />
                  </button>
                ))}
              </div>
            )}

            {/* EDIT SHEET */}
            {sheet === 'edit' && (
              selectedClip ? (
                <div className="space-y-4">
                  {/* Quick Action Row */}
                  <div className="grid grid-cols-4 gap-2">
                    <button
                      onClick={() => splitClipAtPlayhead()}
                      className="flex flex-col items-center gap-1 py-2.5 rounded-xl bg-[#1A1E26] border border-[#282E3A] text-[10px] text-[#E5E9F0]"
                    >
                      <Scissors className="w-4 h-4 text-[#00D4C8]" />
                      <span>Split</span>
                    </button>
                    <button
                      onClick={() => duplicateClip()}
                      className="flex flex-col items-center gap-1 py-2.5 rounded-xl bg-[#1A1E26] border border-[#282E3A] text-[10px] text-[#E5E9F0]"
                    >
                      <Copy className="w-4 h-4" />
                      <span>Copy</span>
                    </button>
                    <button
                      onClick={() => mirrorClip()}
                      disabled={selectedClip.kind === 'audio'}
                      className="flex flex-col items-center gap-1 py-2.5 rounded-xl bg-[#1A1E26] border border-[#282E3A] text-[10px] text-[#E5E9F0] disabled:opacity-35"
                    >
                      <FlipHorizontal2 className="w-4 h-4" />
                      <span>Flip</span>
                    </button>
                    <button
                      onClick={() => {
                        deleteClip();
                        setSheet('none');
                      }}
                      className="flex flex-col items-center gap-1 py-2.5 rounded-xl bg-[#1A1E26] border border-[#282E3A] text-[10px] text-red-400"
                    >
                      <Trash2 className="w-4 h-4" />
                      <span>Delete</span>
                    </button>
                  </div>

                  {/* Text content edit when text clip selected */}
                  {selectedClip.kind === 'text' && selectedClip.props.text && (
                    <div className="space-y-2">
                      <label className="text-[11px] text-[#9BA3B0]">Text Content</label>
                      <textarea
                        rows={2}
                        value={selectedClip.props.text.text}
                        onChange={(e) => updateClipText(selectedClip!.id, { text: e.target.value })}
                        className="w-full rounded-lg bg-[#1A1E26] border border-[#2E3545] px-3 py-2 text-xs text-white outline-none focus:border-[#00D4C8]"
                      />
                      <div className="flex items-center justify-between pt-1">
                        <span className="text-[11px] text-[#9BA3B0]">Color</span>
                        <input
                          type="color"
                          value={selectedClip.props.text.color}
                          onChange={(e) => updateClipText(selectedClip!.id, { color: e.target.value })}
                          className="w-9 h-7 rounded bg-transparent border border-[#2E3545]"
                        />
                      </div>
                    </div>
                  )}

                  {/* Speed chips */}
                  {selectedClip.kind !== 'text' && (
                    <div className="space-y-1.5">
                      <div className="flex justify-between text-[11px]">
                        <span className="text-[#9BA3B0]">Speed</span>
                        <span className="font-mono text-[#00D4C8] tabular-nums">{selectedClip.props.speed.toFixed(1)}×</span>
                      </div>
                      <div className="grid grid-cols-5 gap-1.5">
                        {SPEED_OPTIONS.map((sp) => (
                          <button
                            key={sp}
                            onClick={() => setClipSpeed(selectedClip!.id, sp)}
                            className={`py-2 rounded-lg text-[11px] font-mono border tabular-nums ${
                              Math.abs(selectedClip!.props.speed - sp) < 0.05
                                ? 'bg-[#00D4C8]/15 border-[#00D4C8] text-[#00D4C8]'
                                : 'bg-[#1A1E26] border-[#282E3A] text-[#C5CBD6]'
                            }`}
                          >
                            {sp}×
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Volume & Mute */}
                  {selectedClip.kind !== 'text' && (
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="text-[#9BA3B0]">Volume</span>
                        <button
                          onClick={() => updateClipProps(selectedClip!.id, { muted: !selectedClip!.props.muted })}
                          className="flex items-center gap-1 text-[#C5CBD6]"
                        >
                          {selectedClip.props.muted ? <VolumeX className="w-3.5 h-3.5 text-red-400" /> : <Volume2 className="w-3.5 h-3.5" />}
                          <span className="font-mono tabular-nums">
                            {selectedClip.props.muted ? 'Muted' : `${Math.round(selectedClip.props.volume * 100)}%`}
                          </span>
                        </button>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={200}
                        value={Math.round(selectedClip.props.volume * 100)}
                        onChange={(e) => updateClipProps(selectedClip!.id, { volume: parseInt(e.target.value, 10) / 100 }, false)}
                        className="w-full studio-slider"
                      />
                    </div>
                  )}

                  {/* Scale & Opacity */}
                  {selectedClip.kind !== 'audio' && (
                    <div className="grid grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <div className="flex justify-between text-[11px]">
                          <span className="text-[#9BA3B0]">Scale</span>
                          <span className="font-mono text-[#E5E9F0] tabular-nums">{Math.round(selectedClip.props.scale * 100)}%</span>
                        </div>
                        <input
                          type="range"
                          min={20}
                          max={250}
                          value={Math.round(selectedClip.props.scale * 100)}
                          onChange={(e) => updateClipProps(selectedClip!.id, { scale: parseInt(e.target.value, 10) / 100 }, false)}
                          className="w-full studio-slider"
                        />
                      </div>
                      <div className="space-y-1">
                        <div className="flex justify-between text-[11px]">
                          <span className="text-[#9BA3B0]">Opacity</span>
                          <span className="font-mono text-[#E5E9F0] tabular-nums">{Math.round(selectedClip.props.opacity * 100)}%</span>
                        </div>
                        <input
                          type="range"
                          min={0}
                          max={100}
                          value={Math.round(selectedClip.props.opacity * 100)}
                          onChange={(e) => updateClipProps(selectedClip!.id, { opacity: parseInt(e.target.value, 10) / 100 }, false)}
                          className="w-full studio-slider"
                        />
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <p className="text-xs text-[#8C95A6] text-center py-4">
                  Tap any clip on the timeline to edit, split, speed up, or style it.
                </p>
              )
            )}

            {/* FILTERS SHEET */}
            {sheet === 'adjust' && (
              <div className="grid grid-cols-3 gap-2">
                {QUICK_FILTERS.map((f) => (
                  <button
                    key={f.id}
                    onClick={() => {
                      if (!selectedClip || (selectedClip.kind !== 'video' && selectedClip.kind !== 'image')) {
                        showToast('Select a video or image clip first');
                        return;
                      }
                      updateClipAdjust(selectedClip.id, f.adjust);
                      showToast(`Applied ${f.label}`);
                    }}
                    className="rounded-xl overflow-hidden bg-[#1A1E26] border border-[#282E3A] text-center active:scale-[0.98]"
                  >
                    <div className={`h-11 w-full bg-gradient-to-br ${f.swatch}`} />
                    <div className="py-1.5 text-[11px] font-medium text-[#E5E9F0]">{f.label}</div>
                  </button>
                ))}
              </div>
            )}

            {/* RATIO SHEET */}
            {sheet === 'ratio' && (
              <div className="grid grid-cols-2 gap-2">
                {RATIOS.map((r) => {
                  const active = project.canvas.aspectRatio === r;
                  const meta = ASPECT_RATIO_PRESETS[r];
                  return (
                    <button
                      key={r}
                      onClick={() => {
                        setAspectRatio(r);
                        setSheet('none');
                      }}
                      className={`p-3 rounded-xl border text-left transition-colors ${
                        active
                          ? 'bg-[#00D4C8]/15 border-[#00D4C8] text-[#00D4C8]'
                          : 'bg-[#1A1E26] border-[#282E3A] text-[#E5E9F0]'
                      }`}
                    >
                      <div className="text-sm font-mono font-semibold tabular-nums">{r}</div>
                      <div className="text-[10px] text-[#8C95A6] mt-0.5 tabular-nums">
                        {meta.w}×{meta.h} {r === '9:16' ? '· Story / Reels' : r === '16:9' ? '· YouTube' : r === '4:5' ? '· Feed' : '· Square'}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Fixed Bottom Touch Bar */}
      <nav
        className="h-[60px] grid grid-cols-6 items-center bg-[#0E1014] border-t border-[#22262F]"
        style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
      >
        {dockItems.map(({ id, label, icon: Icon }) => {
          const active = sheet === id;
          return (
            <button
              key={id}
              onClick={() => toggleSheet(id)}
              className={`h-full flex flex-col items-center justify-center gap-1 transition-colors min-w-[44px] ${
                active ? 'text-[#00D4C8]' : 'text-[#8C95A6] active:text-white'
              }`}
            >
              <Icon className="w-[18px] h-[18px]" />
              <span className="text-[10px] font-medium leading-none">{label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
