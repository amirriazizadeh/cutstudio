import { createDefaultClipProps, type EditorProject, type MediaAsset } from '../types/editor';
import { BUILT_IN_AUDIO_PRESETS, getOrCreateBuiltInAudio, uid } from './mediaUtils';
import { TEXT_PRESETS } from './textPresets';

export const SAMPLE_MEDIA_URLS = {
  tokyo: '/src/assets/images/sample_tokyo_night_1798276671441.jpg',
  coastal: '/src/assets/images/sample_coastal_highway_1798276670194.jpg',
  studio: '/src/assets/images/sample_studio_desk_1798276672810.jpg',
};

export function createDefaultProject(): EditorProject {
  const tokyoAsset: MediaAsset = {
    id: 'sample_tokyo',
    name: 'Tokyo Rain Street.jpg',
    kind: 'image',
    mimeType: 'image/jpeg',
    src: SAMPLE_MEDIA_URLS.tokyo,
    isBuiltIn: true,
    duration: 4.5,
    width: 1920,
    height: 1080,
    thumbnail: SAMPLE_MEDIA_URLS.tokyo,
    filmstrip: [SAMPLE_MEDIA_URLS.tokyo],
    hasAudio: false,
  };

  const coastalAsset: MediaAsset = {
    id: 'sample_coastal',
    name: 'Pacific Highway.jpg',
    kind: 'image',
    mimeType: 'image/jpeg',
    src: SAMPLE_MEDIA_URLS.coastal,
    isBuiltIn: true,
    duration: 4.5,
    width: 1920,
    height: 1080,
    thumbnail: SAMPLE_MEDIA_URLS.coastal,
    filmstrip: [SAMPLE_MEDIA_URLS.coastal],
    hasAudio: false,
  };

  const studioAsset: MediaAsset = {
    id: 'sample_studio',
    name: 'Cinema Desk.jpg',
    kind: 'image',
    mimeType: 'image/jpeg',
    src: SAMPLE_MEDIA_URLS.studio,
    isBuiltIn: true,
    duration: 4,
    width: 1920,
    height: 1080,
    thumbnail: SAMPLE_MEDIA_URLS.studio,
    filmstrip: [SAMPLE_MEDIA_URLS.studio],
    hasAudio: false,
  };

  const ambientPreset = BUILT_IN_AUDIO_PRESETS[0];
  const ambientAudio = getOrCreateBuiltInAudio(ambientPreset);
  const ambientAsset: MediaAsset = {
    id: ambientPreset.id,
    name: ambientPreset.name,
    kind: 'audio',
    mimeType: 'audio/wav',
    src: ambientAudio.url,
    isBuiltIn: true,
    duration: ambientPreset.duration,
    waveform: ambientAudio.waveform,
    hasAudio: true,
  };

  const titlePreset = TEXT_PRESETS[0];
  const subtitlePreset = TEXT_PRESETS[1];

  return {
    version: 1,
    id: uid('proj'),
    name: 'Untitled Reel',
    canvas: {
      w: 1920,
      h: 1080,
      fps: 30,
      aspectRatio: '16:9',
      backgroundColor: '#000000',
    },
    media: [tokyoAsset, coastalAsset, studioAsset, ambientAsset],
    tracks: [
      {
        id: 'track_text',
        name: 'Text',
        type: 'text',
        muted: false,
        hidden: false,
        locked: false,
        clips: [
          {
            id: 'clip_text_1',
            kind: 'text',
            name: 'After The Rain',
            src: '',
            start: 0.4,
            duration: 3.8,
            in: 0,
            out: 3.8,
            sourceDuration: 10,
            props: createDefaultClipProps({
              y: 0,
              text: { ...titlePreset.style },
            }),
          },
          {
            id: 'clip_text_2',
            kind: 'text',
            name: 'Pacific Coast',
            src: '',
            start: 4.9,
            duration: 3.6,
            in: 0,
            out: 3.6,
            sourceDuration: 10,
            props: createDefaultClipProps({
              y: 32,
              text: { ...subtitlePreset.style },
            }),
          },
        ],
      },
      {
        id: 'track_overlay',
        name: 'Overlay',
        type: 'overlay',
        muted: false,
        hidden: false,
        locked: false,
        clips: [],
      },
      {
        id: 'track_main',
        name: 'Main Video',
        type: 'video',
        muted: false,
        hidden: false,
        locked: false,
        clips: [
          {
            id: 'clip_vid_1',
            kind: 'image',
            mediaId: tokyoAsset.id,
            name: 'Tokyo Rain Street',
            src: tokyoAsset.src,
            start: 0,
            duration: 4.5,
            in: 0,
            out: 4.5,
            sourceDuration: 12,
            props: createDefaultClipProps({ fadeIn: 0.45, fadeOut: 0.35 }),
          },
          {
            id: 'clip_vid_2',
            kind: 'image',
            mediaId: coastalAsset.id,
            name: 'Pacific Highway',
            src: coastalAsset.src,
            start: 4.5,
            duration: 4.5,
            in: 0,
            out: 4.5,
            sourceDuration: 12,
            props: createDefaultClipProps({ fadeIn: 0.35, fadeOut: 0.35 }),
          },
          {
            id: 'clip_vid_3',
            kind: 'image',
            mediaId: studioAsset.id,
            name: 'Cinema Desk',
            src: studioAsset.src,
            start: 9,
            duration: 4,
            in: 0,
            out: 4,
            sourceDuration: 12,
            props: createDefaultClipProps({ fadeIn: 0.35, fadeOut: 0.6 }),
          },
        ],
      },
      {
        id: 'track_audio',
        name: 'Audio',
        type: 'audio',
        muted: false,
        hidden: false,
        locked: false,
        clips: [
          {
            id: 'clip_aud_1',
            kind: 'audio',
            mediaId: ambientAsset.id,
            name: ambientPreset.name,
            src: ambientAudio.url,
            start: 0,
            duration: 13,
            in: 0,
            out: 13,
            sourceDuration: ambientPreset.duration,
            props: createDefaultClipProps({ volume: 0.65, fadeIn: 0.6, fadeOut: 1.5 }),
          },
        ],
      },
    ],
    updatedAt: Date.now(),
  };
}
