import React, { useEffect, useState } from 'react';
import { Upload } from 'lucide-react';
import { ExportModal } from './components/ExportModal';
import { InspectorPanel } from './components/InspectorPanel';
import { LeftPanel } from './components/LeftPanel';
import { MobileDock } from './components/MobileDock';
import { OfflineIndicator } from './components/OfflineIndicator';
import { PlayerStage } from './components/PlayerStage';
import { ShortcutsModal } from './components/ShortcutsModal';
import { Timeline } from './components/Timeline';
import { TopBar } from './components/TopBar';
import { saveMediaBlob } from './lib/idb';
import { createMediaAssetFromFile } from './lib/mediaUtils';
import { useEditorStore } from './store/useEditorStore';

export default function App() {
  const hydrate = useEditorStore((s) => s.hydrate);
  const toast = useEditorStore((s) => s.toast);
  const addMediaAsset = useEditorStore((s) => s.addMediaAsset);
  const addMediaToTimeline = useEditorStore((s) => s.addMediaToTimeline);
  const showToast = useEditorStore((s) => s.showToast);
  const [globalDrag, setGlobalDrag] = useState(false);

  // Hydrate autosaved project from IndexedDB / OPFS on boot
  useEffect(() => {
    hydrate();
  }, [hydrate]);

  // Global keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isEditable =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT' ||
        target?.isContentEditable;

      if (e.key === 'Escape') {
        const st = useEditorStore.getState();
        if (st.shortcutsOpen) st.setShortcutsOpen(false);
        else if (st.exportOpen && !document.querySelector('[data-exporting]')) st.setExportOpen(false);
        else st.selectClip(null);
        return;
      }

      if (isEditable) return;

      const st = useEditorStore.getState();
      const mod = e.ctrlKey || e.metaKey;

      if (mod && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault();
        st.undo();
      } else if ((mod && e.key.toLowerCase() === 'y') || (mod && e.shiftKey && e.key.toLowerCase() === 'z')) {
        e.preventDefault();
        st.redo();
      } else if (mod && e.key.toLowerCase() === 'c') {
        e.preventDefault();
        st.copySelectedClip();
      } else if (mod && e.key.toLowerCase() === 'v') {
        e.preventDefault();
        st.pasteClipAtPlayhead();
      } else if (e.code === 'Space') {
        e.preventDefault();
        st.togglePlay();
      } else if (e.key.toLowerCase() === 's' && !mod) {
        e.preventDefault();
        st.splitClipAtPlayhead();
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        if (st.selectedClipId) {
          e.preventDefault();
          st.deleteClip();
        }
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        st.stepFrame(-1);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        st.stepFrame(1);
      } else if (e.key === '?') {
        e.preventDefault();
        st.setShortcutsOpen(!st.shortcutsOpen);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Global file drag-and-drop import
  const handleGlobalDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setGlobalDrag(false);
    if (!e.dataTransfer.files || e.dataTransfer.files.length === 0) return;

    const files = Array.from(e.dataTransfer.files);
    let count = 0;
    for (const file of files) {
      if (file.type.startsWith('video/') || file.type.startsWith('audio/') || file.type.startsWith('image/')) {
        try {
          const asset = await createMediaAssetFromFile(file, saveMediaBlob);
          addMediaAsset(asset);
          addMediaToTimeline(asset);
          count++;
        } catch (err) {
          showToast(err instanceof Error ? err.message : `Failed to import ${file.name}`);
        }
      }
    }
    if (count > 0) {
      showToast(`Imported & added ${count} file${count > 1 ? 's' : ''}`);
    }
  };

  return (
    <div
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) {
          e.preventDefault();
          setGlobalDrag(true);
        }
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setGlobalDrag(false);
      }}
      onDrop={handleGlobalDrop}
      className="h-[100dvh] w-screen overflow-hidden flex flex-col bg-[#0B0C0F] text-[#F1F3F6] relative"
    >
      <TopBar />

      {/* Upper 3-column Studio Workspace */}
      <main className="flex-1 min-h-0 flex overflow-hidden">
        <LeftPanel />
        <PlayerStage />
        <InspectorPanel />
      </main>

      {/* Bottom Multi-Track Timeline */}
      <Timeline />

      {/* Android / Mobile Touch Bottom Dock & Sheets */}
      <MobileDock />

      {/* Modals & Offline Notice */}
      <ExportModal />
      <ShortcutsModal />
      <OfflineIndicator />

      {/* Global File Drop Overlay */}
      {globalDrag && (
        <div className="fixed inset-0 z-50 bg-[#0B0C0F]/85 backdrop-blur-sm flex items-center justify-center pointer-events-none">
          <div className="px-10 py-8 rounded-xl border-2 border-dashed border-[#00D4C8] bg-[#12161D] text-center">
            <Upload className="w-8 h-8 text-[#00D4C8] mx-auto mb-2" />
            <p className="text-base font-semibold text-white">Drop media to import</p>
            <p className="text-xs text-[#9BA3B0] mt-1">Video, audio, or image files are added to your timeline</p>
          </div>
        </div>
      )}

      {/* Subtle transient toast */}
      {toast && (
        <div
          key={toast.id}
          className="fixed bottom-[284px] md:bottom-[296px] left-1/2 -translate-x-1/2 z-40 px-3.5 py-1.5 rounded-md bg-[#1A1F28] border border-[#2F3747] text-xs font-medium text-[#F1F3F6] shadow-lg pointer-events-none"
        >
          {toast.message}
        </div>
      )}
    </div>
  );
}
