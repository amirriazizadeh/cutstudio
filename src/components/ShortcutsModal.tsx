import { X } from 'lucide-react';
import { useEditorStore } from '../store/useEditorStore';

const SHORTCUTS: { keys: string; desc: string }[] = [
  { keys: 'Space', desc: 'Play / Pause preview' },
  { keys: 'S', desc: 'Split clip at playhead' },
  { keys: 'Delete / Backspace', desc: 'Delete selected clip' },
  { keys: 'Ctrl / ⌘ + Z', desc: 'Undo' },
  { keys: 'Ctrl / ⌘ + Y', desc: 'Redo' },
  { keys: 'Ctrl / ⌘ + C', desc: 'Copy selected clip' },
  { keys: 'Ctrl / ⌘ + V', desc: 'Paste clip at playhead' },
  { keys: '← / →', desc: 'Step 1 frame backward / forward' },
  { keys: '?', desc: 'Toggle shortcuts overlay' },
  { keys: 'Esc', desc: 'Close modal / deselect' },
];

export function ShortcutsModal() {
  const open = useEditorStore((s) => s.shortcutsOpen);
  const setShortcutsOpen = useEditorStore((s) => s.setShortcutsOpen);

  if (!open) return null;

  return (
    <div
      onClick={() => setShortcutsOpen(false)}
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-[2px] flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[400px] rounded-xl bg-[#14171D] border border-[#282E3A] shadow-2xl overflow-hidden"
      >
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-[#222731]">
          <h2 className="text-sm font-semibold text-[#F1F3F6]">Keyboard Shortcuts</h2>
          <button
            onClick={() => setShortcutsOpen(false)}
            className="p-1 rounded text-[#8C95A6] hover:text-white hover:bg-[#222731] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 divide-y divide-[#1E222B]">
          {SHORTCUTS.map((s) => (
            <div key={s.keys} className="flex items-center justify-between py-2 text-xs">
              <span className="text-[#C5CBD6]">{s.desc}</span>
              <kbd className="font-mono text-[10px] px-2 py-0.5 rounded bg-[#1E222B] border border-[#2F3645] text-[#E8ECF2]">
                {s.keys}
              </kbd>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
