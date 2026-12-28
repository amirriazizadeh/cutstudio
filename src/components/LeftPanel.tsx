import React, { useRef, useState } from 'react';
import {
  ArrowLeftRight,
  Captions,
  Film,
  Image as ImageIcon,
  Mic,
  Music,
  Palette,
  Play,
  Plus,
  Sparkles,
  Square,
  Sticker,
  Trash2,
  Type,
  Upload,
} from 'lucide-react';
import { saveMediaBlob } from '../lib/idb';
import {
  BUILT_IN_AUDIO_PRESETS,
  createMediaAssetFromFile,
  formatBytes,
  formatDurationShort,
  getOrCreateBuiltInAudio,
  probeAudioFile,
  uid,
  type BuiltInAudioPreset,
} from '../lib/mediaUtils';
import { TEXT_PRESETS } from '../lib/textPresets';
import { useEditorStore } from '../store/useEditorStore';
import type { ClipAdjustments, EditorTab, MediaAsset } from '../types/editor';

const RAIL_ITEMS: { id: EditorTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'media', label: 'Media', icon: Film },
  { id: 'audio', label: 'Audio', icon: Music },
  { id: 'text', label: 'Text', icon: Type },
  { id: 'stickers', label: 'Stickers', icon: Sticker },
  { id: 'effects', label: 'Effects', icon: Sparkles },
  { id: 'transitions', label: 'Transitions', icon: ArrowLeftRight },
  { id: 'filters', label: 'Filters', icon: Palette },
  { id: 'captions', label: 'Captions', icon: Captions },
];

const QUICK_FILTERS: { id: string; label: string; adjust: ClipAdjustments; swatch: string }[] = [
  { id: 'reset', label: 'Original', adjust: { brightness: 100, contrast: 100, saturation: 100, blur: 0, sepia: 0, grayscale: 0 }, swatch: 'from-[#2A303C] to-[#1A1D24]' },
  { id: 'vivid', label: 'Vivid', adjust: { brightness: 106, contrast: 118, saturation: 138, blur: 0, sepia: 0, grayscale: 0 }, swatch: 'from-[#0E7490] to-[#F59E0B]' },
  { id: 'warm', label: 'Warm Film', adjust: { brightness: 103, contrast: 108, saturation: 112, blur: 0, sepia: 28, grayscale: 0 }, swatch: 'from-[#B45309] to-[#451A03]' },
  { id: 'cool', label: 'Cool Slate', adjust: { brightness: 98, contrast: 116, saturation: 82, blur: 0, sepia: 0, grayscale: 18 }, swatch: 'from-[#334155] to-[#0F172A]' },
  { id: 'mono', label: 'Noir B&W', adjust: { brightness: 102, contrast: 132, saturation: 0, blur: 0, sepia: 0, grayscale: 100 }, swatch: 'from-[#E5E7EB] to-[#111827]' },
  { id: 'soft', label: 'Soft Fade', adjust: { brightness: 108, contrast: 90, saturation: 88, blur: 0, sepia: 12, grayscale: 0 }, swatch: 'from-[#6B7280] to-[#374151]' },
];

export function LeftPanel() {
  const activeTab = useEditorStore((s) => s.activeTab);
  const setActiveTab = useEditorStore((s) => s.setActiveTab);
  const project = useEditorStore((s) => s.project);
  const selectedClipId = useEditorStore((s) => s.selectedClipId);
  const addMediaAsset = useEditorStore((s) => s.addMediaAsset);
  const removeMediaAsset = useEditorStore((s) => s.removeMediaAsset);
  const addMediaToTimeline = useEditorStore((s) => s.addMediaToTimeline);
  const addTextPresetToTimeline = useEditorStore((s) => s.addTextPresetToTimeline);
  const updateClipAdjust = useEditorStore((s) => s.updateClipAdjust);
  const showToast = useEditorStore((s) => s.showToast);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const audioInputRef = useRef<HTMLInputElement>(null);
  const [importing, setImporting] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [previewingId, setPreviewingId] = useState<string | null>(null);
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);

  // Voiceover recorder state
  const [isRecording, setIsRecording] = useState(false);
  const [recSeconds, setRecSeconds] = useState(0);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recTimerRef = useRef<number | null>(null);
  const recChunksRef = useRef<BlobPart[]>([]);

  const handleFiles = async (files: FileList | File[]) => {
    const arr = Array.from(files);
    if (arr.length === 0) return;
    setImporting(true);
    let added = 0;
    for (const file of arr) {
      try {
        const asset = await createMediaAssetFromFile(file, saveMediaBlob);
        addMediaAsset(asset);
        added++;
      } catch (err) {
        showToast(err instanceof Error ? err.message : `Failed to import ${file.name}`);
      }
    }
    setImporting(false);
    if (added > 0) {
      showToast(`Imported ${added} media file${added > 1 ? 's' : ''}`);
    }
  };

  const handleToggleAudioPreview = (preset: BuiltInAudioPreset) => {
    if (previewingId === preset.id) {
      previewAudioRef.current?.pause();
      setPreviewingId(null);
      return;
    }
    const built = getOrCreateBuiltInAudio(preset);
    if (!previewAudioRef.current) {
      previewAudioRef.current = new Audio();
    }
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
  };

  const handleStartVoiceover = async () => {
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
        const storageKey = `${id}_voiceover.webm`;
        saveMediaBlob(storageKey, blob).catch(() => {});
        const url = URL.createObjectURL(blob);
        try {
          const meta = await probeAudioFile(url);
          const asset: MediaAsset = {
            id,
            name: `Voiceover ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`,
            kind: 'audio',
            mimeType: blob.type,
            src: url,
            storageKey,
            duration: meta.duration,
            sizeBytes: blob.size,
            waveform: meta.waveform,
            hasAudio: true,
          };
          addMediaAsset(asset);
          addMediaToTimeline(asset);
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
      showToast('Microphone access denied or unavailable');
    }
  };

  const handleStopVoiceover = () => {
    mediaRecorderRef.current?.stop();
  };

  const selectedVisualClip = (() => {
    if (!selectedClipId) return null;
    for (const track of project.tracks) {
      const c = track.clips.find((cl) => cl.id === selectedClipId);
      if (c && (c.kind === 'video' || c.kind === 'image')) return c;
    }
    return null;
  })();

  const handleApplyFilterPreset = (adjust: ClipAdjustments, label: string) => {
    if (!selectedVisualClip) {
      showToast('Select a video or image clip first');
      return;
    }
    updateClipAdjust(selectedVisualClip.id, adjust);
    showToast(`Applied ${label} look`);
  };

  const onDragStartMedia = (e: React.DragEvent, asset: MediaAsset) => {
    e.dataTransfer.setData('application/x-cutstudio-media', asset.id);
    e.dataTransfer.effectAllowed = 'copy';
  };

  const onDragStartPreset = (e: React.DragEvent, presetId: string) => {
    e.dataTransfer.setData('application/x-cutstudio-text', presetId);
    e.dataTransfer.effectAllowed = 'copy';
  };

  const onDragStartBuiltInAudio = (e: React.DragEvent, presetId: string) => {
    e.dataTransfer.setData('application/x-cutstudio-audio-preset', presetId);
    e.dataTransfer.effectAllowed = 'copy';
  };

  return (
    <aside className="hidden md:flex shrink-0 bg-[#121419] border-r border-[#22262F] h-full min-h-0">
      {/* Vertical Icon Rail */}
      <nav className="w-[62px] shrink-0 flex flex-col items-center py-2 gap-0.5 bg-[#0E1014] border-r border-[#1F232C] overflow-y-auto">
        {RAIL_ITEMS.map(({ id, label, icon: Icon }) => {
          const active = activeTab === id;
          return (
            <button
              key={id}
              onClick={() => setActiveTab(id)}
              className={`w-[54px] py-2 rounded-md flex flex-col items-center justify-center gap-1 transition-colors cursor-pointer ${
                active
                  ? 'bg-[#1B2029] text-[#00D4C8]'
                  : 'text-[#848E9F] hover:text-[#E5E9F0] hover:bg-[#161920]'
              }`}
            >
              <Icon className="w-[17px] h-[17px]" />
              <span className="text-[10px] font-medium leading-none tracking-tight">{label}</span>
            </button>
          );
        })}
      </nav>

      {/* Tab Content Drawer */}
      <div className="hidden md:flex w-[240px] lg:w-[252px] xl:w-[272px] shrink-0 flex-col h-full min-h-0 overflow-hidden">
        <div className="h-10 shrink-0 flex items-center justify-between px-3.5 border-b border-[#1F232C]">
          <h2 className="text-xs font-semibold text-[#E8ECF2] capitalize">{activeTab}</h2>
          {activeTab === 'media' && (
            <button
              onClick={() => fileInputRef.current?.click()}
              className="flex items-center gap-1 px-2 py-1 rounded bg-[#1E222B] hover:bg-[#272C38] text-[11px] font-medium text-[#E5E9F0] transition-colors cursor-pointer"
            >
              <Upload className="w-3 h-3" />
              <span>Import</span>
            </button>
          )}
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-3">
          {/* MEDIA TAB */}
          {activeTab === 'media' && (
            <>
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragActive(true);
                }}
                onDragLeave={() => setDragActive(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragActive(false);
                  if (e.dataTransfer.files?.length) handleFiles(e.dataTransfer.files);
                }}
                onClick={() => fileInputRef.current?.click()}
                className={`border border-dashed rounded-lg px-3 py-4 text-center cursor-pointer transition-colors ${
                  dragActive
                    ? 'border-[#00D4C8] bg-[#00D4C8]/10'
                    : 'border-[#2D3340] bg-[#161920] hover:border-[#41495A]'
                }`}
              >
                <Upload className="w-4 h-4 mx-auto mb-1.5 text-[#00D4C8]" />
                <p className="text-xs font-medium text-[#E2E6ED]">
                  {importing ? 'Processing media…' : 'Drop video, audio, or image'}
                </p>
                <p className="text-[11px] text-[#7D8696] mt-0.5">MP4 · MOV · WebM · MP3 · WAV · PNG</p>
              </div>
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept="video/*,audio/*,image/*"
                onChange={(e) => {
                  if (e.target.files) handleFiles(e.target.files);
                  e.target.value = '';
                }}
                className="hidden"
              />

              <div className="grid grid-cols-2 gap-2">
                {project.media.map((asset) => (
                  <div
                    key={asset.id}
                    draggable
                    onDragStart={(e) => onDragStartMedia(e, asset)}
                    className="group relative rounded-md overflow-hidden bg-[#181B21] border border-[#242934] hover:border-[#00D4C8]/70 transition-colors cursor-grab active:cursor-grabbing"
                  >
                    <div className="aspect-video w-full bg-[#0E1014] relative overflow-hidden">
                      {asset.kind === 'audio' ? (
                        <div className="w-full h-full flex items-center justify-center bg-[#122624]">
                          <Music className="w-5 h-5 text-[#2ED3B7]" />
                        </div>
                      ) : asset.thumbnail ? (
                        <img
                          src={asset.thumbnail}
                          alt={asset.name}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center">
                          <ImageIcon className="w-5 h-5 text-[#586070]" />
                        </div>
                      )}

                      {/* Quick hover add button */}
                      <button
                        onClick={() => addMediaToTimeline(asset)}
                        title="Add to timeline"
                        className="absolute right-1.5 bottom-1.5 w-6 h-6 rounded-full bg-[#00D4C8] text-[#061413] flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity shadow-sm cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5 stroke-[2.6]" />
                      </button>

                      {!asset.isBuiltIn && (
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            removeMediaAsset(asset.id);
                          }}
                          title="Remove from library"
                          className="absolute left-1 top-1 w-5 h-5 rounded bg-black/70 text-[#C5CBD6] hover:text-red-400 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      )}
                    </div>

                    <div className="px-2 py-1.5">
                      <p className="text-[11px] font-medium text-[#E4E8EF] truncate">{asset.name}</p>
                      <p className="text-[10px] font-mono text-[#7D8696] tabular-nums mt-0.5">
                        {formatDurationShort(asset.duration)}
                        {asset.sizeBytes ? ` · ${formatBytes(asset.sizeBytes)}` : ''}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}

          {/* AUDIO TAB */}
          {activeTab === 'audio' && (
            <>
              <div className="flex gap-2">
                <button
                  onClick={() => audioInputRef.current?.click()}
                  className="flex-1 flex items-center justify-center gap-1.5 py-2 rounded-md bg-[#1A1E26] hover:bg-[#232833] text-xs font-medium text-[#E8ECF2] transition-colors cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>Upload</span>
                </button>
                <button
                  onClick={isRecording ? handleStopVoiceover : handleStartVoiceover}
                  className={`flex-1 flex items-center justify-center gap-1.5 py-2 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                    isRecording
                      ? 'bg-red-500/20 text-red-300 border border-red-500/50'
                      : 'bg-[#1A1E26] hover:bg-[#232833] text-[#E8ECF2]'
                  }`}
                >
                  {isRecording ? <Square className="w-3 h-3 fill-current" /> : <Mic className="w-3.5 h-3.5" />}
                  <span className="tabular-nums">{isRecording ? `Stop ${recSeconds}s` : 'Voiceover'}</span>
                </button>
                <input
                  ref={audioInputRef}
                  type="file"
                  multiple
                  accept="audio/*"
                  onChange={(e) => {
                    if (e.target.files) handleFiles(e.target.files);
                    e.target.value = '';
                  }}
                  className="hidden"
                />
              </div>

              <div className="space-y-1.5 pt-1">
                <p className="text-[11px] font-medium text-[#8C95A6]">Built-in Soundtracks</p>
                {BUILT_IN_AUDIO_PRESETS.map((preset) => {
                  const playing = previewingId === preset.id;
                  return (
                    <div
                      key={preset.id}
                      draggable
                      onDragStart={(e) => onDragStartBuiltInAudio(e, preset.id)}
                      className="flex items-center gap-2.5 p-2 rounded-md bg-[#181B21] hover:bg-[#1E222B] border border-[#242934] transition-colors cursor-grab"
                    >
                      <button
                        onClick={() => handleToggleAudioPreview(preset)}
                        className={`w-7 h-7 shrink-0 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                          playing ? 'bg-[#00D4C8] text-[#061413]' : 'bg-[#252A36] text-[#E5E9F0] hover:bg-[#313847]'
                        }`}
                        title={playing ? 'Stop preview' : 'Preview audio'}
                      >
                        {playing ? <Square className="w-2.5 h-2.5 fill-current" /> : <Play className="w-3 h-3 fill-current ml-0.5" />}
                      </button>
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-medium text-[#E5E9F0] truncate">{preset.name}</p>
                        <p className="text-[10px] font-mono text-[#7D8696] tabular-nums">
                          {preset.category} · {preset.duration.toFixed(1)}s
                        </p>
                      </div>
                      <button
                        onClick={() => handleAddBuiltInAudio(preset)}
                        title="Add to audio track"
                        className="w-6 h-6 rounded hover:bg-[#2E3442] text-[#9BA3B0] hover:text-[#00D4C8] flex items-center justify-center cursor-pointer"
                      >
                        <Plus className="w-4 h-4" />
                      </button>
                    </div>
                  );
                })}
              </div>
            </>
          )}

          {/* TEXT TAB */}
          {activeTab === 'text' && (
            <div className="space-y-2">
              <p className="text-[11px] text-[#8C95A6]">Click or drag a style onto the timeline.</p>
              {TEXT_PRESETS.map((preset) => (
                <div
                  key={preset.id}
                  draggable
                  onDragStart={(e) => onDragStartPreset(e, preset.id)}
                  onClick={() => addTextPresetToTimeline(preset)}
                  className="group p-3 rounded-md bg-[#181B21] hover:bg-[#1E232C] border border-[#242934] hover:border-[#00D4C8]/60 transition-colors cursor-pointer flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <p
                      className="text-sm font-bold truncate"
                      style={{
                        color: preset.style.color,
                        fontFamily: preset.style.fontFamily,
                        letterSpacing: preset.style.preset === 'title' ? '0.06em' : undefined,
                      }}
                    >
                      {preset.previewText}
                    </p>
                    <p className="text-[11px] text-[#7D8696] mt-0.5">{preset.label} · {preset.duration}s</p>
                  </div>
                  <Plus className="w-4 h-4 text-[#7D8696] group-hover:text-[#00D4C8] shrink-0" />
                </div>
              ))}
            </div>
          )}

          {/* FILTERS TAB (wired to real canvas CSS filters) */}
          {activeTab === 'filters' && (
            <div className="space-y-2.5">
              <p className="text-[11px] text-[#8C95A6]">
                {selectedVisualClip
                  ? `Apply look to "${selectedVisualClip.name}"`
                  : 'Select a video or image clip to apply a look.'}
              </p>
              <div className="grid grid-cols-2 gap-2">
                {QUICK_FILTERS.map((f) => (
                  <button
                    key={f.id}
                    onClick={() => handleApplyFilterPreset(f.adjust, f.label)}
                    className="text-left rounded-md overflow-hidden bg-[#181B21] border border-[#242934] hover:border-[#00D4C8]/70 transition-colors cursor-pointer"
                  >
                    <div className={`h-12 w-full bg-gradient-to-br ${f.swatch}`} />
                    <div className="px-2 py-1.5 text-[11px] font-medium text-[#E5E9F0]">{f.label}</div>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Phase 2 honest info views */}
          {(activeTab === 'stickers' ||
            activeTab === 'effects' ||
            activeTab === 'transitions' ||
            activeTab === 'captions') && (
            <div className="p-3.5 rounded-lg bg-[#161920] border border-[#242934] space-y-2.5">
              <p className="text-xs font-semibold text-[#E8ECF2] capitalize">{activeTab} — Phase 2</p>
              <p className="text-[11px] leading-relaxed text-[#8C95A6]">
                {activeTab === 'stickers' && 'Animated sticker packs, GIF overlays, and picture-in-picture crop controls will unlock in Phase 2.'}
                {activeTab === 'effects' && 'Shader-style motion presets, vignette, and chroma key green screen tools are scheduled for Phase 2–3.'}
                {activeTab === 'transitions' && 'Dissolve, wipe, slide, and zoom transitions between adjacent clips are scheduled for Phase 2. Use clip Fade In/Out in the Inspector today.'}
                {activeTab === 'captions' && 'SRT subtitle import and automatic speech recognition captions are scheduled for Phase 2. Use the Text tab for styled subtitles now.'}
              </p>
              <button
                onClick={() => setActiveTab(activeTab === 'captions' ? 'text' : 'media')}
                className="px-3 py-1.5 rounded bg-[#222732] hover:bg-[#2B3140] text-[11px] font-medium text-[#00D4C8] transition-colors cursor-pointer"
              >
                {activeTab === 'captions' ? 'Open Text presets' : 'Back to Media library'}
              </button>
            </div>
          )}
        </div>
      </div>
    </aside>
  );
}
