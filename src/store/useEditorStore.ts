import { create } from 'zustand';
import {
  ASPECT_RATIO_PRESETS,
  createDefaultClipProps,
  type AspectRatioKey,
  type ClipProps,
  type EditorProject,
  type EditorTab,
  type FitMode,
  type MediaAsset,
  type TextStyleProps,
  type TimelineClip,
  type TimelineTrack,
  type TrackType,
} from '../types/editor';
import { getProjectDuration } from '../lib/compositor';
import { createDefaultProject } from '../lib/defaultProject';
import { clearSavedProject, loadProjectFromDB, saveProjectToDB } from '../lib/idb';
import { uid } from '../lib/mediaUtils';
import type { TextPresetDefinition } from '../lib/textPresets';

const MAX_HISTORY = 50;
let autosaveTimer: number | null = null;

function scheduleAutosave(project: EditorProject) {
  if (autosaveTimer) window.clearTimeout(autosaveTimer);
  autosaveTimer = window.setTimeout(() => {
    saveProjectToDB(project).catch(() => {});
  }, 600);
}

function cloneProject(p: EditorProject): EditorProject {
  return JSON.parse(JSON.stringify(p)) as EditorProject;
}

function findClipLocation(project: EditorProject, clipId: string): { track: TimelineTrack; clip: TimelineClip; trackIdx: number; clipIdx: number } | null {
  for (let t = 0; t < project.tracks.length; t++) {
    const track = project.tracks[t];
    const idx = track.clips.findIndex((c) => c.id === clipId);
    if (idx !== -1) {
      return { track, clip: track.clips[idx], trackIdx: t, clipIdx: idx };
    }
  }
  return null;
}

function isTrackCompatible(trackType: TrackType, clipKind: TimelineClip['kind']): boolean {
  if (clipKind === 'text') return trackType === 'text';
  if (clipKind === 'audio') return trackType === 'audio';
  return trackType === 'video' || trackType === 'overlay';
}

interface EditorState {
  project: EditorProject;
  past: EditorProject[];
  future: EditorProject[];
  clipboard: TimelineClip | null;

  activeTab: EditorTab;
  selectedClipId: string | null;
  selectedTrackId: string | null;
  currentTime: number;
  isPlaying: boolean;
  zoom: number; // pixels per second (20..220)
  snapEnabled: boolean;
  fitMode: FitMode;
  masterMuted: boolean;
  exportOpen: boolean;
  shortcutsOpen: boolean;
  toast: { id: number; message: string } | null;
  lastSavedAt: number | null;
  hydrated: boolean;

  // Lifecycle & persistence
  hydrate: () => Promise<void>;
  resetProject: () => Promise<void>;
  loadProjectFromObject: (p: EditorProject) => void;
  setProjectName: (name: string) => void;
  setAspectRatio: (ratio: AspectRatioKey) => void;
  setCanvasBackground: (color: string) => void;

  // UI controls
  setActiveTab: (tab: EditorTab) => void;
  selectClip: (clipId: string | null, trackId?: string | null) => void;
  setCurrentTime: (t: number) => void;
  stepFrame: (dir: 1 | -1) => void;
  setIsPlaying: (playing: boolean) => void;
  togglePlay: () => void;
  setZoom: (zoom: number) => void;
  toggleSnap: () => void;
  setFitMode: (mode: FitMode) => void;
  toggleMasterMute: () => void;
  setExportOpen: (open: boolean) => void;
  setShortcutsOpen: (open: boolean) => void;
  showToast: (message: string) => void;

  // Undo / redo
  undo: () => void;
  redo: () => void;
  pushHistorySnapshot: () => void;

  // Media library
  addMediaAsset: (asset: MediaAsset) => void;
  removeMediaAsset: (mediaId: string) => void;

  // Track actions
  addTrack: (type: TrackType) => void;
  deleteTrack: (trackId: string) => void;
  toggleTrackMute: (trackId: string) => void;
  toggleTrackHidden: (trackId: string) => void;
  toggleTrackLocked: (trackId: string) => void;
  reorderTrack: (trackId: string, direction: 'up' | 'down') => void;

  // Clip actions
  addMediaToTimeline: (asset: MediaAsset, targetTrackId?: string, startTime?: number) => void;
  addTextPresetToTimeline: (preset: TextPresetDefinition, startTime?: number) => void;
  moveClip: (clipId: string, newStart: number, targetTrackId?: string, commit?: boolean) => void;
  trimClip: (clipId: string, edge: 'in' | 'out', newTime: number, commit?: boolean) => void;
  splitClipAtPlayhead: (clipId?: string) => void;
  deleteClip: (clipId?: string) => void;
  duplicateClip: (clipId?: string) => void;
  mirrorClip: (clipId?: string) => void;
  setClipSpeed: (clipId: string, speed: number) => void;
  updateClipProps: (clipId: string, partial: Partial<ClipProps>, commit?: boolean) => void;
  updateClipAdjust: (clipId: string, partial: Partial<ClipProps['adjust']>, commit?: boolean) => void;
  updateClipText: (clipId: string, partial: Partial<TextStyleProps>, commit?: boolean) => void;
  copySelectedClip: () => void;
  pasteClipAtPlayhead: () => void;
}

export const useEditorStore = create<EditorState>((set, get) => {
  const commit = (updater: (draft: EditorProject) => void, skipHistory = false) => {
    const state = get();
    const prevSnapshot = skipHistory ? null : cloneProject(state.project);
    const nextProject = cloneProject(state.project);
    updater(nextProject);
    nextProject.updatedAt = Date.now();
    scheduleAutosave(nextProject);

    set((s) => ({
      project: nextProject,
      past: prevSnapshot ? [...s.past.slice(-(MAX_HISTORY - 1)), prevSnapshot] : s.past,
      future: skipHistory ? s.future : [],
      lastSavedAt: nextProject.updatedAt,
    }));
  };

  return {
    project: createDefaultProject(),
    past: [],
    future: [],
    clipboard: null,

    activeTab: 'media',
    selectedClipId: 'clip_text_1',
    selectedTrackId: 'track_text',
    currentTime: 0,
    isPlaying: false,
    zoom: 76,
    snapEnabled: true,
    fitMode: 'fit',
    masterMuted: false,
    exportOpen: false,
    shortcutsOpen: false,
    toast: null,
    lastSavedAt: null,
    hydrated: false,

    hydrate: async () => {
      const saved = await loadProjectFromDB();
      if (saved && Array.isArray(saved.tracks) && saved.tracks.length > 0) {
        set({
          project: saved,
          selectedClipId: saved.tracks[0]?.clips[0]?.id || null,
          selectedTrackId: saved.tracks[0]?.id || null,
          lastSavedAt: saved.updatedAt || Date.now(),
          hydrated: true,
        });
      } else {
        set({ hydrated: true });
      }
    },

    resetProject: async () => {
      await clearSavedProject();
      const fresh = createDefaultProject();
      set({
        project: fresh,
        past: [],
        future: [],
        currentTime: 0,
        isPlaying: false,
        selectedClipId: null,
        selectedTrackId: null,
        lastSavedAt: Date.now(),
      });
      scheduleAutosave(fresh);
      get().showToast('Started a fresh project');
    },

    loadProjectFromObject: (p) => {
      const safe = cloneProject(p);
      set({
        project: safe,
        past: [],
        future: [],
        currentTime: 0,
        isPlaying: false,
        selectedClipId: null,
        selectedTrackId: null,
        lastSavedAt: Date.now(),
      });
      scheduleAutosave(safe);
      get().showToast(`Loaded "${safe.name}"`);
    },

    setProjectName: (name) => {
      commit((draft) => {
        draft.name = name || 'Untitled Project';
      });
    },

    setAspectRatio: (ratio) => {
      const preset = ASPECT_RATIO_PRESETS[ratio];
      commit((draft) => {
        draft.canvas.aspectRatio = ratio;
        draft.canvas.w = preset.w;
        draft.canvas.h = preset.h;
      });
      get().showToast(`Canvas set to ${ratio}`);
    },

    setCanvasBackground: (color) => {
      commit((draft) => {
        draft.canvas.backgroundColor = color;
      });
    },

    setActiveTab: (tab) => set({ activeTab: tab }),

    selectClip: (clipId, trackId) => {
      if (!clipId) {
        set({ selectedClipId: null, selectedTrackId: trackId ?? null });
        return;
      }
      const loc = findClipLocation(get().project, clipId);
      set({ selectedClipId: clipId, selectedTrackId: trackId ?? loc?.track.id ?? null });
    },

    setCurrentTime: (t) => {
      const dur = getProjectDuration(get().project);
      set({ currentTime: Math.max(0, Math.min(dur, t)) });
    },

    stepFrame: (dir) => {
      const { project, currentTime } = get();
      const dt = 1 / (project.canvas.fps || 30);
      const dur = getProjectDuration(project);
      set({
        isPlaying: false,
        currentTime: Math.max(0, Math.min(dur, Math.round((currentTime + dir * dt) * 1000) / 1000)),
      });
    },

    setIsPlaying: (playing) => set({ isPlaying: playing }),

    togglePlay: () => {
      const { isPlaying, currentTime, project } = get();
      const dur = getProjectDuration(project);
      if (!isPlaying && currentTime >= dur - 0.05) {
        set({ currentTime: 0, isPlaying: true });
      } else {
        set({ isPlaying: !isPlaying });
      }
    },

    setZoom: (zoom) => set({ zoom: Math.max(20, Math.min(220, zoom)) }),
    toggleSnap: () => set((s) => ({ snapEnabled: !s.snapEnabled })),
    setFitMode: (mode) => set({ fitMode: mode }),
    toggleMasterMute: () => set((s) => ({ masterMuted: !s.masterMuted })),
    setExportOpen: (open) => set({ exportOpen: open, isPlaying: open ? false : get().isPlaying }),
    setShortcutsOpen: (open) => set({ shortcutsOpen: open }),

    showToast: (message) => {
      const id = Date.now();
      set({ toast: { id, message } });
      window.setTimeout(() => {
        if (get().toast?.id === id) set({ toast: null });
      }, 2400);
    },

    pushHistorySnapshot: () => {
      const snap = cloneProject(get().project);
      set((s) => ({
        past: [...s.past.slice(-(MAX_HISTORY - 1)), snap],
        future: [],
      }));
    },

    undo: () => {
      const { past, future, project } = get();
      if (past.length === 0) return;
      const previous = past[past.length - 1];
      scheduleAutosave(previous);
      set({
        project: previous,
        past: past.slice(0, -1),
        future: [cloneProject(project), ...future.slice(0, MAX_HISTORY - 1)],
      });
      get().showToast('Undid last change');
    },

    redo: () => {
      const { past, future, project } = get();
      if (future.length === 0) return;
      const next = future[0];
      scheduleAutosave(next);
      set({
        project: next,
        past: [...past.slice(-(MAX_HISTORY - 1)), cloneProject(project)],
        future: future.slice(1),
      });
      get().showToast('Redid change');
    },

    addMediaAsset: (asset) => {
      commit((draft) => {
        draft.media.unshift(asset);
      }, true);
    },

    removeMediaAsset: (mediaId) => {
      commit((draft) => {
        draft.media = draft.media.filter((m) => m.id !== mediaId);
      });
    },

    addTrack: (type) => {
      const count = get().project.tracks.filter((t) => t.type === type).length + 1;
      const labelMap: Record<TrackType, string> = {
        text: `Text ${count}`,
        overlay: `Overlay ${count}`,
        video: `Video ${count}`,
        audio: `Audio ${count}`,
      };
      const newTrack: TimelineTrack = {
        id: uid('trk'),
        name: labelMap[type],
        type,
        muted: false,
        hidden: false,
        locked: false,
        clips: [],
      };
      commit((draft) => {
        if (type === 'audio') {
          draft.tracks.push(newTrack);
        } else if (type === 'text') {
          draft.tracks.unshift(newTrack);
        } else {
          const firstVideoIdx = draft.tracks.findIndex((t) => t.type === 'overlay' || t.type === 'video');
          if (firstVideoIdx === -1) draft.tracks.unshift(newTrack);
          else draft.tracks.splice(firstVideoIdx, 0, newTrack);
        }
      });
      get().showToast(`Added ${labelMap[type]} track`);
    },

    deleteTrack: (trackId) => {
      if (get().project.tracks.length <= 1) return;
      commit((draft) => {
        draft.tracks = draft.tracks.filter((t) => t.id !== trackId);
      });
    },

    toggleTrackMute: (trackId) => {
      commit((draft) => {
        const t = draft.tracks.find((tr) => tr.id === trackId);
        if (t) t.muted = !t.muted;
      });
    },

    toggleTrackHidden: (trackId) => {
      commit((draft) => {
        const t = draft.tracks.find((tr) => tr.id === trackId);
        if (t) t.hidden = !t.hidden;
      });
    },

    toggleTrackLocked: (trackId) => {
      commit((draft) => {
        const t = draft.tracks.find((tr) => tr.id === trackId);
        if (t) t.locked = !t.locked;
      });
    },

    reorderTrack: (trackId, direction) => {
      commit((draft) => {
        const idx = draft.tracks.findIndex((t) => t.id === trackId);
        if (idx === -1) return;
        const targetIdx = direction === 'up' ? idx - 1 : idx + 1;
        if (targetIdx < 0 || targetIdx >= draft.tracks.length) return;
        const [moved] = draft.tracks.splice(idx, 1);
        draft.tracks.splice(targetIdx, 0, moved);
      });
    },

    addMediaToTimeline: (asset, targetTrackId, startTime) => {
      let createdClipId = '';
      let createdTrackId = '';

      commit((draft) => {
        // Ensure asset exists in project media list
        if (!draft.media.some((m) => m.id === asset.id)) {
          draft.media.unshift(asset);
        }

        let track = targetTrackId ? draft.tracks.find((t) => t.id === targetTrackId) : undefined;
        if (!track || !isTrackCompatible(track.type, asset.kind)) {
          if (asset.kind === 'audio') {
            track = draft.tracks.find((t) => t.type === 'audio');
          } else {
            track = draft.tracks.find((t) => t.type === 'video') || draft.tracks.find((t) => t.type === 'overlay');
          }
        }
        if (!track) {
          const newType: TrackType = asset.kind === 'audio' ? 'audio' : 'video';
          track = {
            id: uid('trk'),
            name: newType === 'audio' ? 'Audio' : 'Main Video',
            type: newType,
            muted: false,
            hidden: false,
            locked: false,
            clips: [],
          };
          if (newType === 'audio') draft.tracks.push(track);
          else draft.tracks.unshift(track);
        }

        let start = startTime;
        if (start === undefined) {
          // Append cleanly at end of track
          start = track.clips.reduce((acc, c) => Math.max(acc, c.start + c.duration), 0);
        }
        const duration = Math.max(0.2, asset.duration || (asset.kind === 'image' ? 5 : 4));
        const clip: TimelineClip = {
          id: uid('clip'),
          kind: asset.kind,
          mediaId: asset.id,
          name: asset.name.replace(/\.[^/.]+$/, ''),
          src: asset.src,
          start: Math.max(0, start),
          duration,
          in: 0,
          out: duration,
          sourceDuration: asset.kind === 'image' ? 60 : duration,
          props: createDefaultClipProps({
            scale: track.type === 'overlay' ? 0.55 : 1,
          }),
        };

        track.clips.push(clip);
        track.clips.sort((a, b) => a.start - b.start);
        createdClipId = clip.id;
        createdTrackId = track.id;
      });

      set({ selectedClipId: createdClipId, selectedTrackId: createdTrackId });
      get().showToast(`Added "${asset.name.replace(/\.[^/.]+$/, '')}"`);
    },

    addTextPresetToTimeline: (preset, startTime) => {
      let createdClipId = '';
      let createdTrackId = '';

      commit((draft) => {
        let track = draft.tracks.find((t) => t.type === 'text');
        if (!track) {
          track = {
            id: uid('trk'),
            name: 'Text',
            type: 'text',
            muted: false,
            hidden: false,
            locked: false,
            clips: [],
          };
          draft.tracks.unshift(track);
        }
        const start = startTime !== undefined ? Math.max(0, startTime) : get().currentTime;
        const clip: TimelineClip = {
          id: uid('txt'),
          kind: 'text',
          name: preset.label,
          src: '',
          start,
          duration: preset.duration,
          in: 0,
          out: preset.duration,
          sourceDuration: 60,
          props: createDefaultClipProps({
            y: preset.defaultY,
            text: { ...preset.style },
          }),
        };
        track.clips.push(clip);
        track.clips.sort((a, b) => a.start - b.start);
        createdClipId = clip.id;
        createdTrackId = track.id;
      });

      set({ selectedClipId: createdClipId, selectedTrackId: createdTrackId });
      get().showToast(`Added ${preset.label} clip`);
    },

    moveClip: (clipId, newStart, targetTrackId, commitFlag = false) => {
      commit((draft) => {
        const loc = findClipLocation(draft, clipId);
        if (!loc || loc.track.locked) return;
        const safeStart = Math.max(0, Math.round(newStart * 1000) / 1000);

        if (targetTrackId && targetTrackId !== loc.track.id) {
          const destTrack = draft.tracks.find((t) => t.id === targetTrackId);
          if (destTrack && !destTrack.locked && isTrackCompatible(destTrack.type, loc.clip.kind)) {
            loc.track.clips.splice(loc.clipIdx, 1);
            loc.clip.start = safeStart;
            destTrack.clips.push(loc.clip);
            destTrack.clips.sort((a, b) => a.start - b.start);
            set({ selectedTrackId: destTrack.id });
            return;
          }
        }
        loc.clip.start = safeStart;
        loc.track.clips.sort((a, b) => a.start - b.start);
      }, !commitFlag);
    },

    trimClip: (clipId, edge, newTime, commitFlag = false) => {
      const minDur = 0.2;
      commit((draft) => {
        const loc = findClipLocation(draft, clipId);
        if (!loc || loc.track.locked) return;
        const c = loc.clip;
        const speed = c.props.speed || 1;

        if (edge === 'in') {
          const clipEnd = c.start + c.duration;
          let targetStart = Math.max(0, Math.min(clipEnd - minDur, newTime));
          const deltaTimeline = targetStart - c.start;
          const nextIn = c.in + deltaTimeline * speed;
          if (c.kind !== 'image' && c.kind !== 'text' && nextIn < 0) {
            const maxShift = -c.in / speed;
            targetStart = c.start + maxShift;
          }
          const finalDelta = targetStart - c.start;
          c.start = Math.round(targetStart * 1000) / 1000;
          c.duration = Math.round((c.duration - finalDelta) * 1000) / 1000;
          c.in = Math.max(0, Math.round((c.in + finalDelta * speed) * 1000) / 1000);
        } else {
          let targetEnd = Math.max(c.start + minDur, newTime);
          let nextDuration = targetEnd - c.start;
          if (c.kind !== 'image' && c.kind !== 'text') {
            const maxDuration = (c.sourceDuration - c.in) / speed;
            if (nextDuration > maxDuration) nextDuration = Math.max(minDur, maxDuration);
          }
          c.duration = Math.round(nextDuration * 1000) / 1000;
          c.out = Math.round((c.in + c.duration * speed) * 1000) / 1000;
        }
      }, !commitFlag);
    },

    splitClipAtPlayhead: (clipId) => {
      const { project, currentTime, selectedClipId } = get();
      let targetId = clipId || selectedClipId;
      let loc = targetId ? findClipLocation(project, targetId) : null;

      // If no clip selected or playhead isn't inside selected clip, find clip under playhead
      if (!loc || currentTime <= loc.clip.start + 0.08 || currentTime >= loc.clip.start + loc.clip.duration - 0.08) {
        loc = null;
        for (let t = 0; t < project.tracks.length; t++) {
          const track = project.tracks[t];
          if (track.locked) continue;
          const hitIdx = track.clips.findIndex(
            (c) => currentTime > c.start + 0.08 && currentTime < c.start + c.duration - 0.08
          );
          if (hitIdx !== -1) {
            loc = { track, clip: track.clips[hitIdx], trackIdx: t, clipIdx: hitIdx };
            targetId = track.clips[hitIdx].id;
            break;
          }
        }
      }

      if (!loc || !targetId) {
        get().showToast('Move playhead inside a clip to split');
        return;
      }

      let rightId = '';
      commit((draft) => {
        const dLoc = findClipLocation(draft, targetId!);
        if (!dLoc || dLoc.track.locked) return;
        const c = dLoc.clip;
        const splitOffset = currentTime - c.start;
        if (splitOffset < 0.08 || splitOffset > c.duration - 0.08) return;
        const speed = c.props.speed || 1;
        const splitSourceTime = c.in + splitOffset * speed;

        const rightClip: TimelineClip = JSON.parse(JSON.stringify(c));
        rightClip.id = uid(c.kind === 'text' ? 'txt' : 'clip');
        rightClip.start = Math.round(currentTime * 1000) / 1000;
        rightClip.duration = Math.round((c.duration - splitOffset) * 1000) / 1000;
        rightClip.in = Math.round(splitSourceTime * 1000) / 1000;
        rightClip.props.fadeIn = 0;

        c.duration = Math.round(splitOffset * 1000) / 1000;
        c.out = Math.round(splitSourceTime * 1000) / 1000;
        c.props.fadeOut = 0;

        dLoc.track.clips.push(rightClip);
        dLoc.track.clips.sort((a, b) => a.start - b.start);
        rightId = rightClip.id;
      });

      if (rightId) {
        set({ selectedClipId: rightId });
        get().showToast('Clip split at playhead');
      }
    },

    deleteClip: (clipId) => {
      const target = clipId || get().selectedClipId;
      if (!target) return;
      commit((draft) => {
        const loc = findClipLocation(draft, target);
        if (!loc || loc.track.locked) return;
        loc.track.clips.splice(loc.clipIdx, 1);
      });
      if (get().selectedClipId === target) {
        set({ selectedClipId: null });
      }
    },

    duplicateClip: (clipId) => {
      const target = clipId || get().selectedClipId;
      if (!target) return;
      let newId = '';
      commit((draft) => {
        const loc = findClipLocation(draft, target);
        if (!loc || loc.track.locked) return;
        const copy: TimelineClip = JSON.parse(JSON.stringify(loc.clip));
        copy.id = uid(copy.kind === 'text' ? 'txt' : 'clip');
        copy.start = Math.round((loc.clip.start + loc.clip.duration + 0.05) * 1000) / 1000;
        loc.track.clips.push(copy);
        loc.track.clips.sort((a, b) => a.start - b.start);
        newId = copy.id;
      });
      if (newId) {
        set({ selectedClipId: newId });
        get().showToast('Duplicated clip');
      }
    },

    mirrorClip: (clipId) => {
      const target = clipId || get().selectedClipId;
      if (!target) return;
      commit((draft) => {
        const loc = findClipLocation(draft, target);
        if (!loc) return;
        loc.clip.props.flipH = !loc.clip.props.flipH;
      });
    },

    setClipSpeed: (clipId, speed) => {
      const safeSpeed = Math.max(0.25, Math.min(4, speed));
      commit((draft) => {
        const loc = findClipLocation(draft, clipId);
        if (!loc) return;
        const c = loc.clip;
        const sourceSpan = Math.max(0.1, c.out - c.in);
        c.props.speed = safeSpeed;
        if (c.kind === 'video' || c.kind === 'audio') {
          c.duration = Math.max(0.2, Math.round((sourceSpan / safeSpeed) * 1000) / 1000);
        }
      });
    },

    updateClipProps: (clipId, partial, commitFlag = true) => {
      commit((draft) => {
        const loc = findClipLocation(draft, clipId);
        if (!loc) return;
        loc.clip.props = { ...loc.clip.props, ...partial };
      }, !commitFlag);
    },

    updateClipAdjust: (clipId, partial, commitFlag = true) => {
      commit((draft) => {
        const loc = findClipLocation(draft, clipId);
        if (!loc) return;
        loc.clip.props.adjust = { ...loc.clip.props.adjust, ...partial };
      }, !commitFlag);
    },

    updateClipText: (clipId, partial, commitFlag = true) => {
      commit((draft) => {
        const loc = findClipLocation(draft, clipId);
        if (!loc || !loc.clip.props.text) return;
        loc.clip.props.text = { ...loc.clip.props.text, ...partial };
        if (typeof partial.text === 'string') {
          loc.clip.name = partial.text.split('\n')[0].slice(0, 24) || 'Text';
        }
      }, !commitFlag);
    },

    copySelectedClip: () => {
      const { selectedClipId, project } = get();
      if (!selectedClipId) return;
      const loc = findClipLocation(project, selectedClipId);
      if (!loc) return;
      set({ clipboard: JSON.parse(JSON.stringify(loc.clip)) });
      get().showToast('Copied clip');
    },

    pasteClipAtPlayhead: () => {
      const { clipboard, currentTime } = get();
      if (!clipboard) return;
      let newId = '';
      commit((draft) => {
        const copy: TimelineClip = JSON.parse(JSON.stringify(clipboard));
        copy.id = uid(copy.kind === 'text' ? 'txt' : 'clip');
        copy.start = Math.round(currentTime * 1000) / 1000;
        let track = draft.tracks.find((t) => !t.locked && isTrackCompatible(t.type, copy.kind));
        if (!track) {
          const type: TrackType = copy.kind === 'text' ? 'text' : copy.kind === 'audio' ? 'audio' : 'video';
          track = { id: uid('trk'), name: type, type, muted: false, hidden: false, locked: false, clips: [] };
          if (type === 'audio') draft.tracks.push(track);
          else draft.tracks.unshift(track);
        }
        track.clips.push(copy);
        track.clips.sort((a, b) => a.start - b.start);
        newId = copy.id;
      });
      if (newId) {
        set({ selectedClipId: newId });
        get().showToast('Pasted clip at playhead');
      }
    },
  };
});
