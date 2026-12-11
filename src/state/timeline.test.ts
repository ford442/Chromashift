import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TimelineDocument } from '../engine/timeline/timeline';
import { chromashiftReducer } from './chromashiftReducer';
import { createInitialState } from './defaults';
import { createInitialStateFromUrl, decodeSettingsParam, encodeSettingsParam, toBase64Url } from './presetUrl';
import {
  SETTINGS_SCHEMA_VERSION,
  TIMELINE_URL_BUDGET_CHARS,
  decodeSettingsDocument,
  deserializeSettings,
  settingsToJson,
  timelineFitsShareUrl,
} from './serializeSettings';
import type { ChromashiftState } from './types';

const RAMP: TimelineDocument = {
  durationMs: 2000,
  loop: true,
  tracks: [
    {
      target: 'tracers.aboveIntensity',
      keys: [{ t: 0, value: 0, interp: 'linear' }, { t: 2, value: 1, interp: 'linear' }],
    },
    {
      target: 'layers.extensions.1',
      keys: [{ t: 0, value: 30, interp: 'hold' }, { t: 1, value: 90, interp: 'hold' }],
    },
  ],
};

function withTimeline(document: TimelineDocument): ChromashiftState {
  return chromashiftReducer(createInitialState(), { type: 'timeline/load', document });
}

/** A `?preset=` search string for a hand-written v9 document. */
function presetSearch(settings: Record<string, unknown>, version: number = SETTINGS_SCHEMA_VERSION): string {
  return `?preset=${toBase64Url(JSON.stringify({ version, settings }))}`;
}

describe('schema v9 — timeline', () => {
  beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('round-trips through a preset file', () => {
    const doc = deserializeSettings(settingsToJson(withTimeline(RAMP)));
    expect(doc?.version).toBe(9);
    expect(doc?.settings.timeline).toEqual(RAMP);
    const restored = chromashiftReducer(createInitialState(), { type: 'settings/apply', settings: doc!.settings });
    expect(restored.timeline.document).toEqual(RAMP);
  });

  it('round-trips through a share URL', () => {
    const doc = decodeSettingsParam(encodeSettingsParam(withTimeline(RAMP)));
    expect(doc?.settings.timeline).toEqual(RAMP);
  });

  it('serializes no timeline as null', () => {
    const doc = deserializeSettings(settingsToJson(createInitialState()));
    expect(doc?.settings.timeline).toBeNull();
  });

  it.each([1, 2, 3, 4, 5, 6, 7, 8])('loads a v%i document with timeline: null', (version) => {
    // Even one that carries a `timeline` key: it predates the field.
    const doc = deserializeSettings(JSON.stringify({ version, settings: { timeline: RAMP } }));
    expect(doc?.version).toBe(9);
    expect(doc?.settings.timeline).toBeNull();
  });

  it('a loaded timeline is stopped, so a preset never performs on arrival', () => {
    const playing = chromashiftReducer(withTimeline(RAMP), { type: 'timeline/transport', transport: 'playing' });
    expect(playing.timeline.transport).toBe('playing');
    const state = createInitialStateFromUrl(presetSearch({ timeline: RAMP }));
    expect(state.timeline).toMatchObject({ document: RAMP, transport: 'stopped', positionMs: 0 });
    expect(state.ui.presetLoadError).toBeNull();
    const reloaded = chromashiftReducer(playing, {
      type: 'settings/apply',
      settings: deserializeSettings(settingsToJson(playing))!.settings,
    });
    expect(reloaded.timeline.transport).toBe('stopped');
  });

  it('a partial settings patch without a timeline keeps the session’s', () => {
    const state = withTimeline(RAMP);
    const next = chromashiftReducer(state, { type: 'settings/apply', settings: { tracers: { aboveIntensity: 0.4 } } });
    expect(next.timeline).toBe(state.timeline);
  });

  const BAD: [string, unknown][] = [
    ['an unknown target', { ...RAMP, tracks: [{ target: 'layers.count', keys: [{ t: 0, value: 3, interp: 'hold' }] }] }],
    ['a structural target', { ...RAMP, tracks: [{ target: 'tracers.motionMode', keys: [{ t: 0, value: 1, interp: 'hold' }] }] }],
    ['a made-up target', { ...RAMP, tracks: [{ target: 'tracers.sparkle', keys: [{ t: 0, value: 1, interp: 'hold' }] }] }],
    ['a layer past the maximum', { ...RAMP, tracks: [{ target: 'layers.opacities.10', keys: [{ t: 0, value: 1, interp: 'hold' }] }] }],
    ['a key after the end', { ...RAMP, tracks: [{ target: 'tracers.aboveIntensity', keys: [{ t: 2.5, value: 1, interp: 'hold' }] }] }],
    ['a key before the start', { ...RAMP, tracks: [{ target: 'tracers.aboveIntensity', keys: [{ t: -1, value: 1, interp: 'hold' }] }] }],
    ['a value out of range', { ...RAMP, tracks: [{ target: 'tracers.aboveIntensity', keys: [{ t: 0, value: 1.5, interp: 'hold' }] }] }],
    ['keys out of order', { ...RAMP, tracks: [{ target: 'tracers.aboveIntensity', keys: [{ t: 1, value: 1, interp: 'hold' }, { t: 0, value: 0, interp: 'hold' }] }] }],
    ['an unknown interpolation', { ...RAMP, tracks: [{ target: 'tracers.aboveIntensity', keys: [{ t: 0, value: 1, interp: 'cubic' }] }] }],
    ['a track without keys', { ...RAMP, tracks: [{ target: 'tracers.aboveIntensity', keys: [] }] }],
    ['two tracks for one target', { ...RAMP, tracks: [RAMP.tracks[0], RAMP.tracks[0]] }],
    ['a zero duration', { ...RAMP, durationMs: 0 }],
    ['a non-object', 'dance'],
  ];

  it.each(BAD)('fails the load for %s', (_name, timeline) => {
    const json = JSON.stringify({ version: 9, settings: { tracers: { aboveIntensity: 0.4 }, timeline } });
    const { document, issues } = decodeSettingsDocument(json);
    expect(document).toBeNull();
    expect(issues.some((issue) => issue.path === 'timeline')).toBe(true);
  });

  it.each(BAD)('sets ui.presetLoadError and falls back to defaults for %s in a URL', (_name, timeline) => {
    const state = createInitialStateFromUrl(presetSearch({ tracers: { aboveIntensity: 0.4 }, timeline }));
    expect(state.ui.presetLoadError).toMatch(/could not be read/);
    expect(state.tracers.aboveIntensity).toBe(createInitialState().tracers.aboveIntensity);
    expect(state.timeline.document).toBeNull();
  });

  it('keeps a timeline that fits the URL budget and drops one that does not', () => {
    expect(timelineFitsShareUrl(withTimeline(RAMP))).toBe(true);
    const keys = Array.from({ length: 200 }, (_, i) => ({ t: i / 100, value: (i % 10) / 10, interp: 'linear' as const }));
    const long = withTimeline({ durationMs: 2000, loop: false, tracks: [{ target: 'tracers.belowIntensity', keys }] });
    expect(JSON.stringify(long.timeline.document).length).toBeGreaterThan(TIMELINE_URL_BUDGET_CHARS);
    expect(timelineFitsShareUrl(long)).toBe(false);
    // The URL keeps the pose and loses the timeline; the file keeps both.
    expect(decodeSettingsParam(encodeSettingsParam(long))?.settings.timeline).toBeNull();
    expect(deserializeSettings(settingsToJson(long))?.settings.timeline?.tracks[0]?.keys).toHaveLength(200);
  });
});

describe('timeline transport', () => {
  it('only stores transport changes, bumping the epoch each time', () => {
    const loaded = withTimeline(RAMP);
    expect(loaded.timeline).toMatchObject({ transport: 'stopped', positionMs: 0 });
    const playing = chromashiftReducer(loaded, { type: 'timeline/transport', transport: 'playing' });
    expect(playing.timeline.epoch).toBe(loaded.timeline.epoch + 1);
    const paused = chromashiftReducer(playing, { type: 'timeline/transport', transport: 'paused', positionMs: 750 });
    expect(paused.timeline).toMatchObject({ transport: 'paused', positionMs: 750 });
    // The same transport at the same place is a no-op: no new state, no render.
    expect(chromashiftReducer(paused, { type: 'timeline/transport', transport: 'paused', positionMs: 750 })).toBe(paused);
    const stopped = chromashiftReducer(paused, { type: 'timeline/transport', transport: 'stopped', positionMs: 900 });
    expect(stopped.timeline).toMatchObject({ transport: 'stopped', positionMs: 0 });
  });

  it('clamps a seek into the document and ignores transport without one', () => {
    const seek = chromashiftReducer(withTimeline(RAMP), { type: 'timeline/transport', transport: 'paused', positionMs: 99_999 });
    expect(seek.timeline.positionMs).toBe(RAMP.durationMs);
    const empty = createInitialState();
    expect(chromashiftReducer(empty, { type: 'timeline/transport', transport: 'playing' })).toBe(empty);
  });

  it('toggles loop without moving the transport', () => {
    const playing = chromashiftReducer(withTimeline(RAMP), { type: 'timeline/transport', transport: 'playing' });
    const once = chromashiftReducer(playing, { type: 'timeline/setLoop', loop: false });
    expect(once.timeline.document?.loop).toBe(false);
    expect(once.timeline.epoch).toBe(playing.timeline.epoch);
    expect(chromashiftReducer(once, { type: 'timeline/setLoop', loop: false })).toBe(once);
  });

  it('does not clear the active gallery preset', () => {
    const base = { ...createInitialState(), ui: { ...createInitialState().ui, activePresetId: 'x' } };
    const loaded = chromashiftReducer(base, { type: 'timeline/load', document: RAMP });
    expect(loaded.ui.activePresetId).toBe('x');
  });
});
