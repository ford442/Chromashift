import { describe, expect, it } from 'vitest';
import {
  addTrack,
  createTimeline,
  removeKey,
  removeTrack,
  setDuration,
  updateKey,
  upsertKey,
} from './edit';
import { MAX_TIMELINE_KEYS_PER_TRACK } from './types';

describe('timeline edits', () => {
  it('creates a track on the first key and keeps keys sorted', () => {
    let tl = createTimeline(4000);
    tl = upsertKey(tl, 'output.stampBoost', { timeMs: 3000, value: 2 });
    tl = upsertKey(tl, 'output.stampBoost', { timeMs: 1000, value: 3 });
    tl = upsertKey(tl, 'output.stampBoost', { timeMs: 2000, value: 1 });
    expect(tl.tracks).toHaveLength(1);
    expect(tl.tracks[0]!.keys.map((k) => k.timeMs)).toEqual([1000, 2000, 3000]);
  });

  it('replaces a key at the same time instead of stacking one', () => {
    let tl = upsertKey(createTimeline(), 'output.stampBoost', { timeMs: 500, value: 2, easing: 'easeOut' });
    tl = upsertKey(tl, 'output.stampBoost', { timeMs: 500.4, value: 3 });
    expect(tl.tracks[0]!.keys).toEqual([{ timeMs: 500, value: 3, easing: 'easeOut' }]);
  });

  it('returns the same document for a no-op', () => {
    const tl = upsertKey(createTimeline(), 'output.stampBoost', { timeMs: 0, value: 2 });
    expect(upsertKey(tl, 'output.stampBoost', { timeMs: 0, value: 2 })).toBe(tl);
    expect(addTrack(tl, 'output.stampBoost')).toBe(tl);
    expect(removeTrack(tl, 'tracers.motionGain')).toBe(tl);
  });

  it('clamps a dragged key between its neighbours so order and index hold', () => {
    let tl = createTimeline(4000);
    for (const t of [1000, 2000, 3000]) tl = upsertKey(tl, 'output.stampBoost', { timeMs: t, value: 1 });
    tl = updateKey(tl, 'output.stampBoost', 1, { timeMs: 3500 });
    expect(tl.tracks[0]!.keys.map((k) => k.timeMs)).toEqual([1000, 3000, 3000]);
    tl = updateKey(tl, 'output.stampBoost', 0, { timeMs: -50 });
    expect(tl.tracks[0]!.keys[0]!.timeMs).toBe(0);
  });

  it('removes keys and tracks', () => {
    let tl = upsertKey(createTimeline(), 'output.stampBoost', { timeMs: 0, value: 1 });
    tl = upsertKey(tl, 'output.stampBoost', { timeMs: 100, value: 2 });
    tl = removeKey(tl, 'output.stampBoost', 0);
    expect(tl.tracks[0]!.keys).toEqual([{ timeMs: 100, value: 2, easing: 'linear' }]);
    expect(removeTrack(tl, 'output.stampBoost').tracks).toEqual([]);
  });

  it('drops keys past a shortened duration and clamps the duration', () => {
    let tl = createTimeline(5000);
    tl = upsertKey(tl, 'output.stampBoost', { timeMs: 1000, value: 1 });
    tl = upsertKey(tl, 'output.stampBoost', { timeMs: 4000, value: 2 });
    tl = setDuration(tl, 2000);
    expect(tl.durationMs).toBe(2000);
    expect(tl.tracks[0]!.keys.map((k) => k.timeMs)).toEqual([1000]);
    expect(setDuration(tl, 1).durationMs).toBe(100);
  });

  it('stops adding keys at the per-track limit', () => {
    let tl = createTimeline(600_000);
    for (let i = 0; i < MAX_TIMELINE_KEYS_PER_TRACK + 5; i += 1) {
      tl = upsertKey(tl, 'output.stampBoost', { timeMs: i * 10, value: 1 });
    }
    expect(tl.tracks[0]!.keys).toHaveLength(MAX_TIMELINE_KEYS_PER_TRACK);
  });
});
