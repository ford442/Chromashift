import { describe, expect, it } from 'vitest';
import type { Timeline } from '../engine/timeline/types';
import { chromashiftReducer, applySettingsToState } from './chromashiftReducer';
import { createInitialState } from './defaults';
import {
  SHARE_URL_TIMELINE_BUDGET,
  createInitialStateFromUrl,
  decodeSettingsParam,
  encodeShareParam,
} from './presetUrl';
import { deserializeSettings, serializeSettings, settingsToJson, SUPPORTED_SETTINGS_VERSIONS } from './serializeSettings';

const TIMELINE: Timeline = {
  durationMs: 8000,
  loop: true,
  tracks: [
    {
      path: 'tracers.belowIntensity',
      keys: [{ timeMs: 0, value: 0.3, easing: 'easeInOut' }, { timeMs: 8000, value: 0.85, easing: 'linear' }],
    },
    { path: 'layers.extensions.1', keys: [{ timeMs: 2000, value: 4, easing: 'step' }] },
  ],
};

function stateWith(timeline: Timeline | null) {
  return chromashiftReducer(createInitialState(), { type: 'timeline/setDocument', document: timeline });
}

function longTimeline(): Timeline {
  const keys = Array.from({ length: 256 }, (_, i) => ({ timeMs: i * 100, value: (i % 10) / 10, easing: 'easeInOut' as const }));
  return { durationMs: 600_000, loop: false, tracks: [{ path: 'tracers.aboveIntensity', keys }] };
}

describe('schema v9 timeline persistence', () => {
  it('round-trips a timeline through a preset file', () => {
    const doc = deserializeSettings(settingsToJson(stateWith(TIMELINE)));
    expect(doc?.version).toBe(9);
    expect(doc?.settings.timeline).toEqual(TIMELINE);
    const restored = applySettingsToState(createInitialState(), doc!.settings);
    expect(restored.timeline.document).toEqual(TIMELINE);
    expect(restored.timeline.transport).toBe('stopped');
  });

  it('serializes the document only — never the transport', () => {
    const playing = chromashiftReducer(stateWith(TIMELINE), {
      type: 'timeline/transport', transport: 'playing', positionMs: 1200,
    });
    const settings = serializeSettings(playing).settings as Record<string, unknown>;
    expect(settings.timeline).toEqual(TIMELINE);
    expect(JSON.stringify(settings)).not.toContain('transport');
  });

  it('writes timeline: null for a session without one', () => {
    expect(serializeSettings(createInitialState()).settings.timeline).toBeNull();
  });

  it.each(SUPPORTED_SETTINGS_VERSIONS.filter((v) => v < 9))('loads a v%i document with timeline: null', (version) => {
    const doc = deserializeSettings(JSON.stringify({ version, settings: { tracers: { aboveIntensity: 0.4 } } }));
    expect(doc?.version).toBe(9);
    expect(doc?.settings.timeline).toBeNull();
    expect(doc?.settings.tracers?.aboveIntensity).toBe(0.4);
  });
});

describe('share URLs and the timeline size budget', () => {
  it('carries a short timeline in the URL', () => {
    const { param, timelineOmitted } = encodeShareParam(stateWith(TIMELINE));
    expect(timelineOmitted).toBe(false);
    expect(decodeSettingsParam(param)?.settings.timeline).toEqual(TIMELINE);
  });

  it('drops a timeline over the budget and says so, keeping the preset', () => {
    const state = chromashiftReducer(stateWith(longTimeline()), {
      type: 'tracers/patch', patch: { belowIntensity: 0.61 },
    });
    const { param, timelineOmitted } = encodeShareParam(state);
    expect(timelineOmitted).toBe(true);
    expect(param.length).toBeLessThanOrEqual(SHARE_URL_TIMELINE_BUDGET);
    const doc = decodeSettingsParam(param);
    expect(doc?.settings.timeline).toBeNull();
    expect(doc?.settings.tracers?.belowIntensity).toBe(0.61);
  });

  it('loads a shared timeline stopped, so the URL does not start performing', () => {
    const { param } = encodeShareParam(stateWith(TIMELINE));
    const state = createInitialStateFromUrl(`?preset=${param}`);
    expect(state.timeline.document).toEqual(TIMELINE);
    expect(state.timeline.transport).toBe('stopped');
  });
});
