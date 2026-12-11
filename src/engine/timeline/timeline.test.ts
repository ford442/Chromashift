import { describe, expect, it } from 'vitest';
import { buildRendererState } from '../buildRendererState';
import { MAX_LAYER_COUNT } from '../graph/layerSpecs';
import { createInitialState } from '../../state/defaults';
import { isParamPath, numericLeafAt } from '../../state/settingsSchema';
import { SETTINGS_SCHEMA_VERSION } from '../../state/serializeSettings';
import type { RendererState } from '../types/RendererState';
import { applyTimelinePatchToState } from './applyToState';
import {
  TIMELINE_TARGETS_SCHEMA_VERSION,
  TIMELINE_TARGET_TEMPLATES,
  applyTimelinePatchToRendererState,
  isTimelineTarget,
  sampleTimeline,
  timelineExtensions,
  timelineLocalMs,
  type TimelineDocument,
  type TimelineInterp,
  type TimelinePatch,
  type TimelineTarget,
} from './timeline';

/** The issue's fixture: `tracerAboveIntensity` 0 → 1 over two seconds. */
function ramp(interp: TimelineInterp, loop = false): TimelineDocument {
  return {
    durationMs: 2000,
    loop,
    tracks: [{
      target: 'tracers.aboveIntensity',
      keys: [{ t: 0, value: 0, interp }, { t: 2, value: 1, interp: 'linear' }],
    }],
  };
}

describe('sampleTimeline', () => {
  it('samples a linear ramp at its endpoints and midpoint', () => {
    const doc = ramp('linear');
    expect(sampleTimeline(doc, 0)).toEqual({ 'tracers.aboveIntensity': 0 });
    expect(sampleTimeline(doc, 1000)).toEqual({ 'tracers.aboveIntensity': 0.5 });
    expect(sampleTimeline(doc, 2000)).toEqual({ 'tracers.aboveIntensity': 1 });
    expect(sampleTimeline(doc, 500)['tracers.aboveIntensity']).toBeCloseTo(0.25, 12);
  });

  it('holds a hold key until the next key', () => {
    const doc = ramp('hold');
    expect(sampleTimeline(doc, 0)).toEqual({ 'tracers.aboveIntensity': 0 });
    expect(sampleTimeline(doc, 1000)).toEqual({ 'tracers.aboveIntensity': 0 });
    expect(sampleTimeline(doc, 1999)).toEqual({ 'tracers.aboveIntensity': 0 });
    expect(sampleTimeline(doc, 2000)).toEqual({ 'tracers.aboveIntensity': 1 });
  });

  it('holds the first value before the first key and the last after the last', () => {
    const doc: TimelineDocument = {
      durationMs: 4000,
      loop: false,
      tracks: [{
        target: 'output.stampBoost',
        keys: [{ t: 1, value: 2, interp: 'linear' }, { t: 3, value: 3, interp: 'linear' }],
      }],
    };
    expect(sampleTimeline(doc, 0)['output.stampBoost']).toBe(2);
    expect(sampleTimeline(doc, 2000)['output.stampBoost']).toBe(2.5);
    expect(sampleTimeline(doc, 3500)['output.stampBoost']).toBe(3);
    // Past the end of a one-shot document: held at the end.
    expect(sampleTimeline(doc, 60_000)['output.stampBoost']).toBe(3);
  });

  it('wraps a looping document and holds a one-shot one', () => {
    expect(timelineLocalMs(ramp('linear', true), 2500)).toBe(500);
    expect(timelineLocalMs(ramp('linear', false), 2500)).toBe(2000);
    expect(sampleTimeline(ramp('linear', true), 3000)).toEqual({ 'tracers.aboveIntensity': 0.5 });
  });

  it('jumps at two keys with the same time', () => {
    const doc: TimelineDocument = {
      durationMs: 2000,
      loop: false,
      tracks: [{
        target: 'tracers.belowIntensity',
        keys: [
          { t: 0, value: 0, interp: 'linear' },
          { t: 1, value: 0.2, interp: 'linear' },
          { t: 1, value: 0.9, interp: 'linear' },
          { t: 2, value: 0.9, interp: 'linear' },
        ],
      }],
    };
    expect(sampleTimeline(doc, 999)['tracers.belowIntensity']).toBeCloseTo(0.1998, 6);
    expect(sampleTimeline(doc, 1000)['tracers.belowIntensity']).toBe(0.9);
  });

  it('returns only the targets it has tracks for', () => {
    expect(Object.keys(sampleTimeline({ durationMs: 1000, loop: false, tracks: [] }, 500))).toEqual([]);
  });
});

describe('timelineExtensions', () => {
  it('lays rate tracks over the base without touching it', () => {
    const base = [130, 230, 330];
    const out = timelineExtensions(base, { 'layers.extensions.1': 10 });
    expect(out).toEqual([130, 10, 330]);
    expect(base).toEqual([130, 230, 330]);
  });

  it('returns the base itself without a rate track, and ignores layers past the count', () => {
    const base = [130, 230, 330];
    expect(timelineExtensions(base, null)).toBe(base);
    expect(timelineExtensions(base, { 'tracers.aboveIntensity': 0.2 })).toBe(base);
    expect(timelineExtensions(base, { 'layers.extensions.7': 1 })).toBe(base);
  });
});

describe('applyTimelinePatchToRendererState', () => {
  /** One value per target the frame carries, inside each range. */
  const PATCH: TimelinePatch = {
    'layers.opacities.0': 0.4,
    'layers.opacities.2': 0.6,
    'tracers.aboveDuration': 1200,
    'tracers.aboveIntensity': 0.33,
    'tracers.belowDuration': 4500,
    'tracers.belowIntensity': 0.12,
    'tracers.motionGain': 2.5,
    'tracers.motionDecayBias': 0.7,
    'tracers.motionThreshold': 0.05,
    'output.stampBoost': 3.2,
  };

  it('writes what buildRendererState writes for the same values in the store, at any fps', () => {
    for (const fps of [30, 24, 60]) {
      const base = createInitialState();
      const state = { ...base, engine: { ...base.engine, fps } };
      const frame = buildRendererState(state, state.layers.angles);
      applyTimelinePatchToRendererState(frame, PATCH, fps);
      const expected = buildRendererState(applyTimelinePatchToState(state, PATCH), state.layers.angles);
      expect(frame).toEqual(expected);
    }
  });

  it('covers every target the frame reads', () => {
    // Every template except the spin rate (which drives the angle clock, not the frame).
    const covered = new Set(Object.keys(PATCH).map((key) => key.replace(/\.\d+$/, '.*')));
    expect([...covered].sort()).toEqual(
      TIMELINE_TARGET_TEMPLATES.filter((template) => template !== 'layers.extensions.*').sort(),
    );
  });

  it('replaces the opacity array instead of writing into the store’s', () => {
    const state = createInitialState();
    const frame: RendererState = buildRendererState(state, state.layers.angles);
    const storeOpacities = frame.layerOpacities;
    applyTimelinePatchToRendererState(frame, { 'layers.opacities.1': 0.25 }, 30);
    expect(frame.layerOpacities).toEqual([1, 0.25, 1]);
    expect(storeOpacities).toEqual([1, 1, 1]);
    expect(state.layers.opacities).toEqual([1, 1, 1]);
  });
});

describe('TimelineTarget', () => {
  /**
   * The target set is part of the preset format. Adding to it — above all a
   * structural field — must come with a schema bump: update this list *and*
   * `TIMELINE_TARGETS_SCHEMA_VERSION` together with `SETTINGS_SCHEMA_VERSION`.
   */
  it('is the closed v9 set', () => {
    expect({ version: TIMELINE_TARGETS_SCHEMA_VERSION, targets: [...TIMELINE_TARGET_TEMPLATES] }).toEqual({
      version: 9,
      targets: [
        'layers.extensions.*',
        'layers.opacities.*',
        'tracers.aboveDuration',
        'tracers.aboveIntensity',
        'tracers.belowDuration',
        'tracers.belowIntensity',
        'tracers.motionGain',
        'tracers.motionDecayBias',
        'tracers.motionThreshold',
        'output.stampBoost',
      ],
    });
    expect(TIMELINE_TARGETS_SCHEMA_VERSION).toBeLessThanOrEqual(SETTINGS_SCHEMA_VERSION);
  });

  it('has no structural member', () => {
    const structural = [
      'layers.count',
      'layers.colorMode',
      'layers.scale',
      'layers.angles.0',
      'tracers.mode',
      'tracers.scale',
      'tracers.layerBlendMode',
      'tracers.tracerBlendMode',
      'tracers.motionMode',
      'output.outputMode',
      'output.mainViewMode',
      'engine.fps',
      'viewport.canvasHdr',
      'output.canvasHdr',
      'layers.colorProfileId',
      'graph.nodes.0.kind',
      'history.frames',
    ];
    for (const path of structural) expect(isTimelineTarget(path), path).toBe(false);
  });

  it('is a subset of the automatable parameters, every layer index included', () => {
    for (const template of TIMELINE_TARGET_TEMPLATES) {
      const concrete = template.replace('*', String(MAX_LAYER_COUNT - 1));
      expect(isTimelineTarget(concrete), concrete).toBe(true);
      expect(isParamPath(concrete), concrete).toBe(true);
      expect(numericLeafAt(concrete)?.leaf.meta.automatable, concrete).toBe(true);
    }
    expect(isTimelineTarget(`layers.extensions.${MAX_LAYER_COUNT}`)).toBe(false);
    expect(isTimelineTarget('layers.extensions.*')).toBe(false);
  });

  it('rejects structural paths at the type level', () => {
    // @ts-expect-error — the layer count is a pose, not a track.
    const count: TimelineTarget = 'layers.count';
    // @ts-expect-error — so is canvas presentation.
    const hdr: TimelineTarget = 'viewport.canvasHdr';
    // @ts-expect-error — and the motion mode selector.
    const mode: TimelineTarget = 'tracers.motionMode';
    expect([count, hdr, mode]).toHaveLength(3);
  });
});
