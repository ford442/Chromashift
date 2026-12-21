import { describe, expect, it } from 'vitest';
import { MAX_LAYER_COUNT } from '../engine/graph/layerSpecs';
import type { TimelineTrack } from '../engine/timeline/types';
import { listParams } from './params';
import { numericLeaves } from './schemaFields';
import { decodeSettingsDocument } from './serializeSettings';
import { settingLeavesSchema } from './settingsSchema';

function decodeTimeline(timeline: unknown) {
  return decodeSettingsDocument(JSON.stringify({ version: 9, settings: { timeline } }));
}

function oneTrack(path: string, keys: unknown[] = [{ timeMs: 0, value: 0.5, easing: 'linear' }]) {
  return { durationMs: 2000, loop: false, tracks: [{ path, keys }] };
}

/** Every concrete path a leaf template stands for, at the schema's layer limit. */
function concretePaths(template: string): string[] {
  return template.includes('*')
    ? Array.from({ length: MAX_LAYER_COUNT }, (_, i) => template.replace('*', String(i)))
    : [template];
}

describe('timeline targets come from the settings schema', () => {
  const leaves = numericLeaves(settingLeavesSchema);

  it('accepts a track on every automatable leaf, at every layer', () => {
    const automatable = leaves.filter((leaf) => leaf.meta.automatable).flatMap((leaf) => concretePaths(leaf.path));
    expect(automatable.sort()).toEqual(listParams(MAX_LAYER_COUNT).map((spec) => spec.path).sort());
    for (const path of automatable) {
      const { document, issues } = decodeTimeline(oneTrack(path, []));
      expect(issues, path).toEqual([]);
      expect(document?.settings.timeline?.tracks[0]?.path).toBe(path);
    }
  });

  it('refuses a track on every structural (non-automatable) leaf', () => {
    const structural = leaves.filter((leaf) => !leaf.meta.automatable).flatMap((leaf) => concretePaths(leaf.path));
    expect(structural).toContain('layers.count');
    for (const path of structural) {
      const { document, issues } = decodeTimeline(oneTrack(path, []));
      expect(document?.settings.timeline?.tracks, path).toEqual([]);
      expect(issues.map((i) => i.path)).toEqual(['timeline.tracks.0.path']);
    }
  });

  it('has no structural field in the track path type', () => {
    // Compile-time: a structural field is not a `ParamPath`, so not a track target.
    // Making one automatable in the schema fails this file's type-check.
    // @ts-expect-error — layer count changes compiled pipelines
    const count: TimelineTrack['path'] = 'layers.count';
    // @ts-expect-error — render scale reallocates targets
    const scale: TimelineTrack['path'] = 'layers.scale';
    // @ts-expect-error — not a numeric leaf at all
    const hdr: TimelineTrack['path'] = 'viewport.canvasHdr';
    const ok: TimelineTrack['path'] = 'tracers.aboveIntensity';
    expect([count, scale, hdr, ok]).toHaveLength(4);
  });
});

describe('timeline decoder', () => {
  it('drops an unknown target and reports it by path', () => {
    const { document, issues } = decodeTimeline(oneTrack('tracers.nope'));
    expect(document?.settings.timeline?.tracks).toEqual([]);
    expect(issues).toEqual([{ path: 'timeline.tracks.0.path', message: 'not an automatable parameter, track dropped' }]);
  });

  it('clamps an out-of-range key value with that parameter’s own range', () => {
    const { document, issues } = decodeTimeline(oneTrack('tracers.aboveIntensity', [
      { timeMs: 0, value: 7, easing: 'linear' },
    ]));
    expect(document?.settings.timeline?.tracks[0]?.keys[0]?.value).toBe(1);
    expect(issues.map((i) => i.path)).toEqual(['timeline.tracks.0.keys.0.value']);
  });

  it('clamps a key time into the duration, sorts keys, and defaults an unknown easing', () => {
    const { document, issues } = decodeTimeline(oneTrack('output.stampBoost', [
      { timeMs: 5000, value: 2, easing: 'bounce' },
      { timeMs: 100, value: 1 },
    ]));
    expect(document?.settings.timeline?.tracks[0]?.keys).toEqual([
      { timeMs: 100, value: 1, easing: 'linear' },
      { timeMs: 2000, value: 2, easing: 'linear' },
    ]);
    expect(issues.map((i) => i.path).sort()).toEqual([
      'timeline.tracks.0.keys',
      'timeline.tracks.0.keys.0.easing',
      'timeline.tracks.0.keys.0.timeMs',
    ]);
  });

  it('drops a key that is not a key and a second track for the same path', () => {
    const { document, issues } = decodeTimeline({
      durationMs: 1000,
      tracks: [
        { path: 'output.stampBoost', keys: ['x', { timeMs: 'soon', value: 1 }, { timeMs: 0, value: 2 }] },
        { path: 'output.stampBoost', keys: [] },
      ],
    });
    expect(document?.settings.timeline?.tracks).toEqual([
      { path: 'output.stampBoost', keys: [{ timeMs: 0, value: 2, easing: 'linear' }] },
    ]);
    expect(issues.map((i) => i.path)).toEqual([
      'timeline.tracks.0.keys.0',
      'timeline.tracks.0.keys.1.timeMs',
      'timeline.tracks.1.path',
    ]);
  });

  it('drops a timeline with no usable duration, keeping the rest of the preset', () => {
    const { document, issues } = decodeSettingsDocument(JSON.stringify({
      version: 9,
      settings: { tracers: { aboveIntensity: 0.4 }, timeline: { tracks: [] } },
    }));
    expect(document?.settings.tracers?.aboveIntensity).toBe(0.4);
    expect(document?.settings.timeline).toBeNull();
    expect(issues.map((i) => i.path)).toEqual(['timeline.durationMs']);
  });

  it('clamps the duration into range', () => {
    const { document } = decodeTimeline({ durationMs: 10_000_000, tracks: [] });
    expect(document?.settings.timeline?.durationMs).toBe(600_000);
  });
});
