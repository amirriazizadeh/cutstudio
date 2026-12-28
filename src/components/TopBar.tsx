import React, { useRef, useState } from 'react';
import {
  Download,
  FolderOpen,
  HelpCircle,
  Redo2,
  RotateCcw,
  Save,
  Undo2,
} from 'lucide-react';
import { useEditorStore } from '../store/useEditorStore';
import { ASPECT_RATIO_PRESETS, type AspectRatioKey, type EditorProject } from '../types/editor';
import { PWAInstallButton } from './PWAInstallButton';

const RATIOS: AspectRatioKey[] = ['16:9', '9:16', '1:1', '4:5'];

export function TopBar() {
  const project = useEditorStore((s) => s.project);
  const pastLen = useEditorStore((s) => s.past.length);
  const futureLen = useEditorStore((s) => s.future.length);
  const setProjectName = useEditorStore((s) => s.setProjectName);
  const setAspectRatio = useEditorStore((s) => s.setAspectRatio);
  const undo = useEditorStore((s) => s.undo);
  const redo = useEditorStore((s) => s.redo);
  const setExportOpen = useEditorStore((s) => s.setExportOpen);
  const setShortcutsOpen = useEditorStore((s) => s.setShortcutsOpen);
  const loadProjectFromObject = useEditorStore((s) => s.loadProjectFromObject);
  const resetProject = useEditorStore((s) => s.resetProject);
  const showToast = useEditorStore((s) => s.showToast);

  const [editingName, setEditingName] = useState(false);
  const [draftName, setDraftName] = useState(project.name);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleNameSubmit = () => {
    setEditingName(false);
    const trimmed = draftName.trim();
    if (trimmed && trimmed !== project.name) {
      setProjectName(trimmed);
    }
  };

  const handleSaveJSON = () => {
    const serializable: EditorProject = {
      ...project,
      media: project.media.map((m) => ({
        ...m,
        // Keep built-in paths, omit ephemeral blob URLs cleanly
        src: m.src.startsWith('blob:') && !m.isBuiltIn ? '' : m.src,
      })),
    };
    const blob = new Blob([JSON.stringify(serializable, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${project.name.replace(/[^a-zA-Z0-9_-]/g, '_') || 'cutstudio'}.cutstudio.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Saved project JSON');
  };

  const handleLoadJSON = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result)) as EditorProject;
        if (parsed && Array.isArray(parsed.tracks) && parsed.canvas) {
          loadProjectFromObject(parsed);
        } else {
          showToast('Invalid project file');
        }
      } catch {
        showToast('Could not parse JSON file');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  return (
    <header className="h-12 shrink-0 flex items-center justify-between gap-4 px-3.5 bg-[#101216] border-b border-[#22262F] select-none z-20">
      {/* Left: Brand + Editable Project Name + Undo/Redo */}
      <div className="flex items-center gap-3 min-w-0">
        <div className="flex items-center gap-2 shrink-0 pr-2 border-r border-[#22262F]">
          <svg
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            className="text-[#00D4C8]"
            aria-hidden="true"
          >
            <rect x="2" y="4" width="20" height="16" rx="3" stroke="currentColor" strokeWidth="2" />
            <path d="M9 4v16M15 4v16" stroke="currentColor" strokeWidth="1.6" strokeOpacity="0.45" />
            <path d="M5 12h14" stroke="#F1F3F6" strokeWidth="1.8" strokeLinecap="round" />
          </svg>
          <span className="text-[15px] font-bold tracking-tight text-[#F1F3F6] whitespace-nowrap">
            CutStudio
          </span>
        </div>

        {/* Inline project name */}
        {editingName ? (
          <input
            autoFocus
            value={draftName}
            onChange={(e) => setDraftName(e.target.value)}
            onBlur={handleNameSubmit}
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleNameSubmit();
              if (e.key === 'Escape') {
                setDraftName(project.name);
                setEditingName(false);
              }
            }}
            className="px-2 py-1 text-xs font-medium bg-[#181B21] text-[#F1F3F6] border border-[#00D4C8] rounded outline-none w-36 sm:w-44"
          />
        ) : (
          <button
            onClick={() => {
              setDraftName(project.name);
              setEditingName(true);
            }}
            title="Rename project"
            className="text-xs font-medium text-[#C5CBD6] hover:text-white px-2 py-1 rounded hover:bg-[#181B21] truncate max-w-[140px] sm:max-w-[200px] whitespace-nowrap transition-colors"
          >
            {project.name}
          </button>
        )}

        <div className="flex items-center gap-0.5 pl-1 border-l border-[#22262F]">
          <button
            onClick={undo}
            disabled={pastLen === 0}
            title="Undo (Ctrl+Z)"
            className="p-1.5 rounded text-[#9BA3B0] hover:text-white hover:bg-[#1B1E26] disabled:opacity-30 disabled:hover:bg-transparent transition-colors"
          >
            <Undo2 className="w-4 h-4" />
          </button>
          <button
            onClick={redo}
            disabled={futureLen === 0}
            title="Redo (Ctrl+Y)"
            className="p-1.5 rounded text-[#9BA3B0] hover:text-white hover:bg-[#1B1E26] disabled:opacity-30 disabled:hover:bg-transparent transition-colors"
          >
            <Redo2 className="w-4 h-4" />
          </button>
        </div>

        <div className="hidden lg:flex items-center gap-0.5 pl-1 border-l border-[#22262F]">
          <button
            onClick={handleSaveJSON}
            title="Save project JSON"
            className="flex items-center gap-1.5 px-2 py-1 rounded text-xs text-[#9BA3B0] hover:text-white hover:bg-[#1B1E26] whitespace-nowrap transition-colors"
          >
            <Save className="w-3.5 h-3.5" />
            <span>Save</span>
          </button>
          <button
            onClick={() => fileInputRef.current?.click()}
            title="Load project JSON"
            className="flex items-center gap-1.5 px-2 py-1 rounded text-xs text-[#9BA3B0] hover:text-white hover:bg-[#1B1E26] whitespace-nowrap transition-colors"
          >
            <FolderOpen className="w-3.5 h-3.5" />
            <span>Open</span>
          </button>
          <button
            onClick={() => resetProject()}
            title="Reset to starter project"
            className="p-1.5 rounded text-[#9BA3B0] hover:text-white hover:bg-[#1B1E26] transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            onChange={handleLoadJSON}
            className="hidden"
          />
        </div>
      </div>

      {/* Center: Aspect Ratio Selector */}
      <div className="hidden sm:flex items-center gap-0.5 p-0.5 bg-[#0B0C0F] rounded-md border border-[#22262F]">
        {RATIOS.map((ratio) => {
          const active = project.canvas.aspectRatio === ratio;
          return (
            <button
              key={ratio}
              onClick={() => setAspectRatio(ratio)}
              className={`px-2.5 py-1 text-[11px] font-mono font-medium rounded transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                active
                  ? 'bg-[#22262F] text-[#00D4C8]'
                  : 'text-[#8C95A6] hover:text-[#F1F3F6]'
              }`}
              title={`Set canvas to ${ASPECT_RATIO_PRESETS[ratio].w}×${ASPECT_RATIO_PRESETS[ratio].h}`}
            >
              {ratio}
            </button>
          );
        })}
      </div>

      {/* Right: Install + Shortcuts + Export */}
      <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
        <PWAInstallButton />

        <button
          onClick={() => setShortcutsOpen(true)}
          title="Keyboard shortcuts (?)"
          className="hidden sm:inline-flex p-1.5 rounded-md text-[#9BA3B0] hover:text-white hover:bg-[#1B1E26] transition-colors"
        >
          <HelpCircle className="w-4 h-4" />
        </button>

        <button
          onClick={() => setExportOpen(true)}
          className="flex items-center gap-1.5 px-3 sm:px-3.5 py-1.5 rounded-md bg-[#00D4C8] hover:bg-[#1AE4D8] active:bg-[#00BDB2] text-[#061413] text-xs font-semibold tracking-tight transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Download className="w-3.5 h-3.5 stroke-[2.5]" />
          <span>Export</span>
        </button>
      </div>
    </header>
  );
}
