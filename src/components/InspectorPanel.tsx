import React, { useEffect, useState } from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  FlipHorizontal2,
  FlipVertical2,
  Italic,
  RotateCcw,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { FONT_FAMILY_OPTIONS } from '../lib/textPresets';
import { useEditorStore } from '../store/useEditorStore';
import { DEFAULT_ADJUSTMENTS, type TextAnimation, type TimelineClip } from '../types/editor';

const SPEED_PRESETS = [0.25, 0.5, 1, 1.5, 2, 4];

const ANIM_OPTIONS: { value: TextAnimation; label: string }[] = [
  { value: 'none', label: 'None' },
  { value: 'fade', label: 'Fade' },
  { value: 'slide-up', label: 'Slide Up' },
  { value: 'slide-down', label: 'Slide Down' },
  { value: 'slide-left', label: 'Slide Left' },
  { value: 'slide-right', label: 'Slide Right' },
  { value: 'zoom', label: 'Zoom' },
];

interface SliderRowProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  displayValue: string;
  onChange: (val: number) => void;
  onStartDrag?: () => void;
}

function SliderRow({ label, value, min, max, step = 1, displayValue, onChange, onStartDrag }: SliderRowProps) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between text-[11px]">
        <span className="text-[#9BA3B0]">{label}</span>
        <span className="font-mono text-[#E4E8EF] tabular-nums">{displayValue}</span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onPointerDown={onStartDrag}
        onChange={(e) => onChange(parseFloat(e.target.value))}
        className="w-full studio-slider"
      />
    </div>
  );
}

export function InspectorPanel() {
  const project = useEditorStore((s) => s.project);
  const selectedClipId = useEditorStore((s) => s.selectedClipId);
  const updateClipProps = useEditorStore((s) => s.updateClipProps);
  const updateClipAdjust = useEditorStore((s) => s.updateClipAdjust);
  const updateClipText = useEditorStore((s) => s.updateClipText);
  const setClipSpeed = useEditorStore((s) => s.setClipSpeed);
  const setCanvasBackground = useEditorStore((s) => s.setCanvasBackground);
  const pushHistorySnapshot = useEditorStore((s) => s.pushHistorySnapshot);

  const [subTab, setSubTab] = useState<'primary' | 'secondary' | 'tertiary' | 'adjust'>('primary');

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

  useEffect(() => {
    setSubTab('primary');
  }, [selectedClipId]);

  if (!selectedClip) {
    return (
      <aside className="hidden lg:flex w-[276px] xl:w-[296px] shrink-0 flex-col bg-[#121419] border-l border-[#22262F] h-full min-h-0">
        <div className="h-10 shrink-0 flex items-center px-3.5 border-b border-[#1F232C]">
          <h2 className="text-xs font-semibold text-[#E8ECF2]">Project Details</h2>
        </div>
        <div className="p-4 space-y-4 text-xs">
          <div className="space-y-2">
            <div className="flex justify-between py-1.5 border-b border-[#1E222B]">
              <span className="text-[#8C95A6]">Canvas</span>
              <span className="font-mono text-[#E8ECF2] tabular-nums">
                {project.canvas.w} × {project.canvas.h}
              </span>
            </div>
            <div className="flex justify-between py-1.5 border-b border-[#1E222B]">
              <span className="text-[#8C95A6]">Aspect Ratio</span>
              <span className="font-mono text-[#E8ECF2]">{project.canvas.aspectRatio}</span>
            </div>
            <div className="flex justify-between py-1.5 border-b border-[#1E222B]">
              <span className="text-[#8C95A6]">Frame Rate</span>
              <span className="font-mono text-[#E8ECF2] tabular-nums">{project.canvas.fps} fps</span>
            </div>
            <div className="flex justify-between py-1.5 border-b border-[#1E222B]">
              <span className="text-[#8C95A6]">Tracks</span>
              <span className="font-mono text-[#E8ECF2] tabular-nums">{project.tracks.length}</span>
            </div>
          </div>

          <div className="space-y-2 pt-1">
            <label className="text-[11px] text-[#9BA3B0] block">Canvas Background</label>
            <div className="flex items-center gap-2">
              <input
                type="color"
                value={project.canvas.backgroundColor}
                onChange={(e) => setCanvasBackground(e.target.value)}
                className="w-8 h-7 rounded bg-transparent border border-[#2C323F] cursor-pointer"
              />
              <span className="font-mono text-[11px] text-[#C5CBD6] uppercase">
                {project.canvas.backgroundColor}
              </span>
            </div>
          </div>

          <p className="text-[11px] leading-relaxed text-[#757E8F] pt-2">
            Select any clip on the timeline to edit its transform, speed, audio fades, color adjustments, or text animation.
          </p>
        </div>
      </aside>
    );
  }

  const clip = selectedClip;
  const isText = clip.kind === 'text' && clip.props.text;
  const isAudio = clip.kind === 'audio';
  const isVisual = clip.kind === 'video' || clip.kind === 'image';

  const tabs = isText
    ? [
        { id: 'primary' as const, label: 'Text' },
        { id: 'secondary' as const, label: 'Transform' },
        { id: 'tertiary' as const, label: 'Animate' },
      ]
    : isAudio
      ? [{ id: 'primary' as const, label: 'Audio' }]
      : [
          { id: 'primary' as const, label: 'Basic' },
          { id: 'secondary' as const, label: 'Speed' },
          { id: 'tertiary' as const, label: 'Audio' },
          { id: 'adjust' as const, label: 'Adjust' },
        ];

  return (
    <aside className="hidden lg:flex w-[276px] xl:w-[296px] shrink-0 flex-col bg-[#121419] border-l border-[#22262F] h-full min-h-0">
      {/* Header */}
      <div className="h-10 shrink-0 flex items-center justify-between px-3.5 border-b border-[#1F232C]">
        <span className="text-xs font-semibold text-[#E8ECF2] truncate pr-2">{clip.name}</span>
        <span className="text-[10px] font-mono text-[#7D8696] uppercase shrink-0">{clip.kind}</span>
      </div>

      {/* Segmented Sub-tabs */}
      {tabs.length > 1 && (
        <div className="flex items-center border-b border-[#1F232C] px-2 pt-1 gap-1 shrink-0">
          {tabs.map((t) => {
            const active = subTab === t.id;
            return (
              <button
                key={t.id}
                onClick={() => setSubTab(t.id)}
                className={`px-2.5 py-2 text-[11px] font-medium border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'border-[#00D4C8] text-[#00D4C8]'
                    : 'border-transparent text-[#8C95A6] hover:text-[#E5E9F0]'
                }`}
              >
                {t.label}
              </button>
            );
          })}
        </div>
      )}

      {/* Body */}
      <div className="flex-1 min-h-0 overflow-y-auto p-3.5 space-y-4">
        {/* TEXT CLIP: Primary Text Tab */}
        {isText && subTab === 'primary' && clip.props.text && (
          <>
            <div className="space-y-1.5">
              <label className="text-[11px] text-[#9BA3B0]">Content</label>
              <textarea
                rows={3}
                value={clip.props.text.text}
                onChange={(e) => updateClipText(clip.id, { text: e.target.value })}
                className="w-full rounded-md bg-[#181B21] border border-[#282E3A] focus:border-[#00D4C8] px-2.5 py-2 text-xs text-[#F1F3F6] outline-none resize-none"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-[11px] text-[#9BA3B0]">Font</label>
              <select
                value={clip.props.text.fontFamily}
                onChange={(e) => updateClipText(clip.id, { fontFamily: e.target.value })}
                className="w-full rounded-md bg-[#181B21] border border-[#282E3A] px-2.5 py-1.5 text-xs text-[#F1F3F6] outline-none"
              >
                {FONT_FAMILY_OPTIONS.map((f) => (
                  <option key={f.value} value={f.value}>
                    {f.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <SliderRow
                label="Size"
                value={clip.props.text.fontSize}
                min={16}
                max={160}
                displayValue={`${clip.props.text.fontSize}px`}
                onStartDrag={pushHistorySnapshot}
                onChange={(val) => updateClipText(clip.id, { fontSize: val }, false)}
              />
              <SliderRow
                label="Tracking"
                value={clip.props.text.letterSpacing}
                min={-4}
                max={20}
                step={0.5}
                displayValue={`${clip.props.text.letterSpacing}`}
                onStartDrag={pushHistorySnapshot}
                onChange={(val) => updateClipText(clip.id, { letterSpacing: val }, false)}
              />
            </div>

            {/* Alignment + Weight + Italic */}
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-0.5 bg-[#181B21] p-0.5 rounded border border-[#262C37]">
                {(['left', 'center', 'right'] as const).map((al) => {
                  const Icon = al === 'left' ? AlignLeft : al === 'center' ? AlignCenter : AlignRight;
                  return (
                    <button
                      key={al}
                      onClick={() => updateClipText(clip.id, { align: al })}
                      className={`p-1.5 rounded transition-colors cursor-pointer ${
                        clip.props.text?.align === al ? 'bg-[#2B3240] text-[#00D4C8]' : 'text-[#8C95A6] hover:text-white'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center gap-1">
                <select
                  value={clip.props.text.fontWeight}
                  onChange={(e) =>
                    updateClipText(clip.id, {
                      fontWeight: e.target.value as '400' | '600' | '700' | '800',
                    })
                  }
                  className="bg-[#181B21] border border-[#262C37] rounded px-2 py-1 text-[11px] text-[#E5E9F0] outline-none"
                >
                  <option value="400">Regular</option>
                  <option value="600">Semibold</option>
                  <option value="700">Bold</option>
                  <option value="800">ExtraBold</option>
                </select>
                <button
                  onClick={() => updateClipText(clip.id, { italic: !clip.props.text?.italic })}
                  className={`p-1.5 rounded border cursor-pointer ${
                    clip.props.text.italic
                      ? 'bg-[#2B3240] border-[#00D4C8]/60 text-[#00D4C8]'
                      : 'bg-[#181B21] border-[#262C37] text-[#8C95A6]'
                  }`}
                >
                  <Italic className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* Color + Stroke */}
            <div className="pt-2 border-t border-[#1F232C] space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-[11px] text-[#9BA3B0]">Text Color</span>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={clip.props.text.color}
                    onChange={(e) => updateClipText(clip.id, { color: e.target.value })}
                    className="w-7 h-6 rounded border border-[#2E3442] bg-transparent cursor-pointer"
                  />
                  <span className="font-mono text-[10px] text-[#C5CBD6] uppercase">{clip.props.text.color}</span>
                </div>
              </div>

              <div className="flex items-center justify-between">
                <span className="text-[11px] text-[#9BA3B0]">Stroke Color</span>
                <input
                  type="color"
                  value={clip.props.text.strokeColor}
                  onChange={(e) => updateClipText(clip.id, { strokeColor: e.target.value })}
                  className="w-7 h-6 rounded border border-[#2E3442] bg-transparent cursor-pointer"
                />
              </div>

              <SliderRow
                label="Stroke Width"
                value={clip.props.text.strokeWidth}
                min={0}
                max={16}
                step={0.5}
                displayValue={`${clip.props.text.strokeWidth}px`}
                onStartDrag={pushHistorySnapshot}
                onChange={(val) => updateClipText(clip.id, { strokeWidth: val }, false)}
              />
            </div>

            {/* Shadow */}
            <div className="pt-2 border-t border-[#1F232C] space-y-2.5">
              <label className="flex items-center justify-between text-[11px] text-[#C5CBD6] cursor-pointer">
                <span>Drop Shadow</span>
                <input
                  type="checkbox"
                  checked={clip.props.text.shadowEnabled}
                  onChange={(e) => updateClipText(clip.id, { shadowEnabled: e.target.checked })}
                  className="accent-[#00D4C8]"
                />
              </label>
              {clip.props.text.shadowEnabled && (
                <SliderRow
                  label="Shadow Blur"
                  value={clip.props.text.shadowBlur}
                  min={0}
                  max={48}
                  displayValue={`${clip.props.text.shadowBlur}px`}
                  onStartDrag={pushHistorySnapshot}
                  onChange={(val) => updateClipText(clip.id, { shadowBlur: val }, false)}
                />
              )}
            </div>

            {/* Background box */}
            <div className="pt-2 border-t border-[#1F232C] space-y-2.5">
              <label className="flex items-center justify-between text-[11px] text-[#C5CBD6] cursor-pointer">
                <span>Background Box</span>
                <input
                  type="checkbox"
                  checked={clip.props.text.backgroundEnabled}
                  onChange={(e) => updateClipText(clip.id, { backgroundEnabled: e.target.checked })}
                  className="accent-[#00D4C8]"
                />
              </label>
              {clip.props.text.backgroundEnabled && (
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] text-[#9BA3B0]">Box Color</span>
                    <input
                      type="color"
                      value={clip.props.text.backgroundColor}
                      onChange={(e) => updateClipText(clip.id, { backgroundColor: e.target.value })}
                      className="w-7 h-6 rounded border border-[#2E3442] bg-transparent cursor-pointer"
                    />
                  </div>
                  <SliderRow
                    label="Box Opacity"
                    value={Math.round(clip.props.text.backgroundOpacity * 100)}
                    min={0}
                    max={100}
                    displayValue={`${Math.round(clip.props.text.backgroundOpacity * 100)}%`}
                    onStartDrag={pushHistorySnapshot}
                    onChange={(val) => updateClipText(clip.id, { backgroundOpacity: val / 100 }, false)}
                  />
                  <SliderRow
                    label="Padding"
                    value={clip.props.text.backgroundPadding}
                    min={4}
                    max={48}
                    displayValue={`${clip.props.text.backgroundPadding}px`}
                    onStartDrag={pushHistorySnapshot}
                    onChange={(val) => updateClipText(clip.id, { backgroundPadding: val }, false)}
                  />
                </div>
              )}
            </div>
          </>
        )}

        {/* TEXT CLIP: Animate Tab */}
        {isText && subTab === 'tertiary' && clip.props.text && (
          <div className="space-y-4">
            <div className="space-y-2">
              <label className="text-[11px] font-medium text-[#C5CBD6]">In Animation</label>
              <select
                value={clip.props.text.animIn}
                onChange={(e) => updateClipText(clip.id, { animIn: e.target.value as TextAnimation })}
                className="w-full rounded-md bg-[#181B21] border border-[#282E3A] px-2.5 py-1.5 text-xs text-[#F1F3F6] outline-none"
              >
                {ANIM_OPTIONS.map((a) => (
                  <option key={a.value} value={a.value}>
                    {a.label}
                  </option>
                ))}
              </select>
              <SliderRow
                label="In Duration"
                value={clip.props.text.animInDuration}
                min={0.1}
                max={2}
                step={0.05}
                displayValue={`${clip.props.text.animInDuration.toFixed(2)}s`}
                onStartDrag={pushHistorySnapshot}
                onChange={(val) => updateClipText(clip.id, { animInDuration: val }, false)}
              />
            </div>

            <div className="space-y-2 pt-3 border-t border-[#1F232C]">
              <label className="text-[11px] font-medium text-[#C5CBD6]">Out Animation</label>
              <select
                value={clip.props.text.animOut}
                onChange={(e) => updateClipText(clip.id, { animOut: e.target.value as TextAnimation })}
                className="w-full rounded-md bg-[#181B21] border border-[#282E3A] px-2.5 py-1.5 text-xs text-[#F1F3F6] outline-none"
              >
                {ANIM_OPTIONS.map((a) => (
                  <option key={a.value} value={a.value}>
                    {a.label}
                  </option>
                ))}
              </select>
              <SliderRow
                label="Out Duration"
                value={clip.props.text.animOutDuration}
                min={0.1}
                max={2}
                step={0.05}
                displayValue={`${clip.props.text.animOutDuration.toFixed(2)}s`}
                onStartDrag={pushHistorySnapshot}
                onChange={(val) => updateClipText(clip.id, { animOutDuration: val }, false)}
              />
            </div>
          </div>
        )}

        {/* TRANSFORM TAB (Video/Image primary, Text secondary) */}
        {((isVisual && subTab === 'primary') || (isText && subTab === 'secondary')) && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-medium text-[#C5CBD6]">Transform</span>
              <button
                onClick={() => updateClipProps(clip.id, { x: 0, y: 0, scale: 1, rotation: 0, flipH: false, flipV: false })}
                className="flex items-center gap-1 text-[10px] text-[#8C95A6] hover:text-[#00D4C8] cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Reset</span>
              </button>
            </div>

            <SliderRow
              label="Position X"
              value={clip.props.x}
              min={-100}
              max={100}
              step={0.5}
              displayValue={`${clip.props.x.toFixed(1)}%`}
              onStartDrag={pushHistorySnapshot}
              onChange={(val) => updateClipProps(clip.id, { x: val }, false)}
            />
            <SliderRow
              label="Position Y"
              value={clip.props.y}
              min={-100}
              max={100}
              step={0.5}
              displayValue={`${clip.props.y.toFixed(1)}%`}
              onStartDrag={pushHistorySnapshot}
              onChange={(val) => updateClipProps(clip.id, { y: val }, false)}
            />
            <SliderRow
              label="Scale"
              value={Math.round(clip.props.scale * 100)}
              min={10}
              max={300}
              displayValue={`${Math.round(clip.props.scale * 100)}%`}
              onStartDrag={pushHistorySnapshot}
              onChange={(val) => updateClipProps(clip.id, { scale: val / 100 }, false)}
            />
            <SliderRow
              label="Rotation"
              value={clip.props.rotation}
              min={-180}
              max={180}
              displayValue={`${clip.props.rotation}°`}
              onStartDrag={pushHistorySnapshot}
              onChange={(val) => updateClipProps(clip.id, { rotation: val }, false)}
            />

            <div className="flex items-center gap-2 pt-1">
              <button
                onClick={() => updateClipProps(clip.id, { flipH: !clip.props.flipH })}
                className={`flex-1 flex items-center justify-center gap-1.5 py-1.5 rounded text-[11px] border transition-colors cursor-pointer ${
                  clip.props.flipH
                    ? 'bg-[#00D4C8]/15 border-[#00D4C8]/60 text-[#00D4C8]'
                    : 'bg-[#181B21] border-[#262C37] text-[#C5CBD6] hover:bg-[#20242E]'
                }`}
              >
                <FlipHorizontal2 className="w-3.5 h-3.5" />
                <span>Flip H</span>
              </button>
              <button
                onClick={() => updateClipProps(clip.id, { flipV: !clip.props.flipV })}
                className={`flex-1 flex items-center justify-center gap-1.5 py-1.5 rounded text-[11px] border transition-colors cursor-pointer ${
                  clip.props.flipV
                    ? 'bg-[#00D4C8]/15 border-[#00D4C8]/60 text-[#00D4C8]'
                    : 'bg-[#181B21] border-[#262C37] text-[#C5CBD6] hover:bg-[#20242E]'
                }`}
              >
                <FlipVertical2 className="w-3.5 h-3.5" />
                <span>Flip V</span>
              </button>
            </div>

            {isVisual && (
              <div className="flex items-center justify-between pt-2 border-t border-[#1F232C]">
                <span className="text-[11px] text-[#9BA3B0]">Framing</span>
                <div className="flex gap-1 bg-[#181B21] p-0.5 rounded border border-[#262C37]">
                  {(['cover', 'contain'] as const).map((m) => (
                    <button
                      key={m}
                      onClick={() => updateClipProps(clip.id, { fit: m })}
                      className={`px-2 py-1 text-[10px] rounded capitalize cursor-pointer ${
                        clip.props.fit === m ? 'bg-[#2B3240] text-[#00D4C8]' : 'text-[#8C95A6]'
                      }`}
                    >
                      {m}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="pt-2 border-t border-[#1F232C] space-y-3">
              <SliderRow
                label="Opacity"
                value={Math.round(clip.props.opacity * 100)}
                min={0}
                max={100}
                displayValue={`${Math.round(clip.props.opacity * 100)}%`}
                onStartDrag={pushHistorySnapshot}
                onChange={(val) => updateClipProps(clip.id, { opacity: val / 100 }, false)}
              />
              {isVisual && (
                <>
                  <SliderRow
                    label="Fade In"
                    value={clip.props.fadeIn}
                    min={0}
                    max={3}
                    step={0.05}
                    displayValue={`${clip.props.fadeIn.toFixed(2)}s`}
                    onStartDrag={pushHistorySnapshot}
                    onChange={(val) => updateClipProps(clip.id, { fadeIn: val }, false)}
                  />
                  <SliderRow
                    label="Fade Out"
                    value={clip.props.fadeOut}
                    min={0}
                    max={3}
                    step={0.05}
                    displayValue={`${clip.props.fadeOut.toFixed(2)}s`}
                    onStartDrag={pushHistorySnapshot}
                    onChange={(val) => updateClipProps(clip.id, { fadeOut: val }, false)}
                  />
                </>
              )}
            </div>
          </div>
        )}

        {/* SPEED TAB (Video/Image secondary) */}
        {isVisual && subTab === 'secondary' && (
          <div className="space-y-4">
            <SliderRow
              label="Playback Speed"
              value={clip.props.speed}
              min={0.25}
              max={4}
              step={0.05}
              displayValue={`${clip.props.speed.toFixed(2)}×`}
              onStartDrag={pushHistorySnapshot}
              onChange={(val) => setClipSpeed(clip.id, val)}
            />
            <div className="grid grid-cols-3 gap-1.5">
              {SPEED_PRESETS.map((sp) => (
                <button
                  key={sp}
                  onClick={() => setClipSpeed(clip.id, sp)}
                  className={`py-1.5 rounded text-xs font-mono border transition-colors cursor-pointer tabular-nums ${
                    Math.abs(clip.props.speed - sp) < 0.02
                      ? 'bg-[#00D4C8]/15 border-[#00D4C8] text-[#00D4C8]'
                      : 'bg-[#181B21] border-[#262C37] text-[#C5CBD6] hover:bg-[#222732]'
                  }`}
                >
                  {sp}×
                </button>
              ))}
            </div>
            <p className="text-[11px] text-[#7D8696]">
              Clip duration on timeline: <span className="font-mono text-[#E5E9F0] tabular-nums">{clip.duration.toFixed(2)}s</span>
            </p>
          </div>
        )}

        {/* AUDIO TAB (Audio primary or Video tertiary) */}
        {(isAudio || (isVisual && subTab === 'tertiary')) && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-medium text-[#C5CBD6]">Clip Audio</span>
              <button
                onClick={() => updateClipProps(clip.id, { muted: !clip.props.muted })}
                className={`flex items-center gap-1 px-2 py-1 rounded text-[11px] border cursor-pointer ${
                  clip.props.muted
                    ? 'bg-red-500/15 border-red-500/40 text-red-300'
                    : 'bg-[#181B21] border-[#262C37] text-[#C5CBD6]'
                }`}
              >
                {clip.props.muted ? <VolumeX className="w-3 h-3" /> : <Volume2 className="w-3 h-3" />}
                <span>{clip.props.muted ? 'Muted' : 'Active'}</span>
              </button>
            </div>

            <SliderRow
              label="Volume"
              value={Math.round(clip.props.volume * 100)}
              min={0}
              max={200}
              displayValue={`${Math.round(clip.props.volume * 100)}%`}
              onStartDrag={pushHistorySnapshot}
              onChange={(val) => updateClipProps(clip.id, { volume: val / 100 }, false)}
            />
            <SliderRow
              label="Fade In"
              value={clip.props.fadeIn}
              min={0}
              max={4}
              step={0.05}
              displayValue={`${clip.props.fadeIn.toFixed(2)}s`}
              onStartDrag={pushHistorySnapshot}
              onChange={(val) => updateClipProps(clip.id, { fadeIn: val }, false)}
            />
            <SliderRow
              label="Fade Out"
              value={clip.props.fadeOut}
              min={0}
              max={4}
              step={0.05}
              displayValue={`${clip.props.fadeOut.toFixed(2)}s`}
              onStartDrag={pushHistorySnapshot}
              onChange={(val) => updateClipProps(clip.id, { fadeOut: val }, false)}
            />

            {isAudio && (
              <div className="pt-3 border-t border-[#1F232C] space-y-2.5">
                <SliderRow
                  label="Speed"
                  value={clip.props.speed}
                  min={0.25}
                  max={4}
                  step={0.05}
                  displayValue={`${clip.props.speed.toFixed(2)}×`}
                  onStartDrag={pushHistorySnapshot}
                  onChange={(val) => setClipSpeed(clip.id, val)}
                />
                <div className="grid grid-cols-3 gap-1.5">
                  {SPEED_PRESETS.map((sp) => (
                    <button
                      key={sp}
                      onClick={() => setClipSpeed(clip.id, sp)}
                      className={`py-1 rounded text-[11px] font-mono border cursor-pointer tabular-nums ${
                        Math.abs(clip.props.speed - sp) < 0.02
                          ? 'bg-[#00D4C8]/15 border-[#00D4C8] text-[#00D4C8]'
                          : 'bg-[#181B21] border-[#262C37] text-[#C5CBD6]'
                      }`}
                    >
                      {sp}×
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* ADJUST TAB (Video/Image adjust) */}
        {isVisual && subTab === 'adjust' && (
          <div className="space-y-3.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-medium text-[#C5CBD6]">Color Adjust</span>
              <button
                onClick={() => updateClipAdjust(clip.id, { ...DEFAULT_ADJUSTMENTS })}
                className="flex items-center gap-1 text-[10px] text-[#8C95A6] hover:text-[#00D4C8] cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Reset</span>
              </button>
            </div>
            <SliderRow
              label="Brightness"
              value={clip.props.adjust.brightness}
              min={20}
              max={200}
              displayValue={`${clip.props.adjust.brightness}%`}
              onStartDrag={pushHistorySnapshot}
              onChange={(val) => updateClipAdjust(clip.id, { brightness: val }, false)}
            />
            <SliderRow
              label="Contrast"
              value={clip.props.adjust.contrast}
              min={20}
              max={200}
              displayValue={`${clip.props.adjust.contrast}%`}
              onStartDrag={pushHistorySnapshot}
              onChange={(val) => updateClipAdjust(clip.id, { contrast: val }, false)}
            />
            <SliderRow
              label="Saturation"
              value={clip.props.adjust.saturation}
              min={0}
              max={200}
              displayValue={`${clip.props.adjust.saturation}%`}
              onStartDrag={pushHistorySnapshot}
              onChange={(val) => updateClipAdjust(clip.id, { saturation: val }, false)}
            />
            <SliderRow
              label="Sepia"
              value={clip.props.adjust.sepia}
              min={0}
              max={100}
              displayValue={`${clip.props.adjust.sepia}%`}
              onStartDrag={pushHistorySnapshot}
              onChange={(val) => updateClipAdjust(clip.id, { sepia: val }, false)}
            />
            <SliderRow
              label="Grayscale"
              value={clip.props.adjust.grayscale}
              min={0}
              max={100}
              displayValue={`${clip.props.adjust.grayscale}%`}
              onStartDrag={pushHistorySnapshot}
              onChange={(val) => updateClipAdjust(clip.id, { grayscale: val }, false)}
            />
            <SliderRow
              label="Blur"
              value={clip.props.adjust.blur}
              min={0}
              max={20}
              step={0.5}
              displayValue={`${clip.props.adjust.blur}px`}
              onStartDrag={pushHistorySnapshot}
              onChange={(val) => updateClipAdjust(clip.id, { blur: val }, false)}
            />
          </div>
        )}
      </div>
    </aside>
  );
}
