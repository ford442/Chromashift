import { describe, expect, it } from 'vitest';
import { chromashiftReducer, type ChromashiftAction } from '../../state/chromashiftReducer';
import { createInitialState } from '../../state/defaults';
import type { ChromashiftState } from '../../state/types';
import { applyTimeline } from './evaluate';
import { TimelinePlayer } from './TimelinePlayer';
import type { Timeline } from './types';

const RAMP: Timeline = {
  durationMs: 2000,
  loop: false,
  tracks: [
    {
      path: 'tracers.aboveIntensity',
      keys: [{ timeMs: 0, value: 0, easing: 'linear' }, { timeMs: 2000, value: 1, easing: 'linear' }],
    },
    {
      path: 'output.stampBoost',
      keys: [{ timeMs: 0, value: 1, easing: 'linear' }, { timeMs: 2000, value: 3, easing: 'linear' }],
    },
  ],
};

function reduce(state: ChromashiftState, ...actions: ChromashiftAction[]): ChromashiftState {
  return actions.reduce(chromashiftReducer, state);
}

function withTimeline(): ChromashiftState {
  return reduce(createInitialState(), { type: 'timeline/setDocument', document: RAMP });
}

describe('TimelinePlayer', () => {
  it('leaves the state alone while stopped', () => {
    const player = new TimelinePlayer();
    const state = withTimeline();
    player.update(state, 0);
    expect(player.engaged).toBe(false);
    expect(player.effectiveState(state, 1000)).toBe(state);
  });

  it('plays from the anchor on the frame clock', () => {
    const player = new TimelinePlayer();
    const state = reduce(withTimeline(), { type: 'timeline/transport', transport: 'playing', positionMs: 500 });
    player.update(state, 10_000);
    expect(player.positionMs(10_500)).toBe(1000);
    expect(player.effectiveState(state, 10_500).tracers.aboveIntensity).toBeCloseTo(0.5, 12);
  });

  it('holds while paused and reports a non-looping play running off the end', () => {
    const player = new TimelinePlayer();
    let state = reduce(withTimeline(), { type: 'timeline/transport', transport: 'playing' });
    player.update(state, 0);
    expect(player.ended(1999)).toBe(false);
    expect(player.ended(2000)).toBe(true);
    state = reduce(state, { type: 'timeline/transport', transport: 'paused', positionMs: 1500 });
    player.update(state, 5000);
    expect(player.positionMs(99_999)).toBe(1500);
    expect(player.ended(99_999)).toBe(false);
  });

  it('loops when forced (kiosk attract) without changing the document', () => {
    const player = new TimelinePlayer();
    const state = reduce(withTimeline(), {
      type: 'timeline/transport', transport: 'playing', positionMs: 0, forceLoop: true,
    });
    player.update(state, 0);
    expect(player.ended(5000)).toBe(false);
    expect(player.positionMs(5000)).toBe(1000);
    expect(player.effectiveState(state, 5000).tracers.aboveIntensity).toBeCloseTo(0.5, 12);
    expect(state.timeline.document?.loop).toBe(false);
  });

  it('samples exactly what applyTimeline gives the exporter at the same playhead', () => {
    const player = new TimelinePlayer();
    const state = reduce(withTimeline(), { type: 'timeline/transport', transport: 'playing' });
    player.update(state, 0);
    for (const t of [0, 1000 / 30, 700, 1234.5, 1999]) {
      expect(player.effectiveState(state, t)).toEqual(applyTimeline(state, RAMP, t));
    }
  });

  it('caches one sample per (state, playhead)', () => {
    const player = new TimelinePlayer();
    const state = reduce(withTimeline(), { type: 'timeline/transport', transport: 'paused', positionMs: 800 });
    player.update(state, 0);
    expect(player.effectiveState(state, 1)).toBe(player.effectiveState(state, 2));
  });

  describe('manual input overrides the timeline', () => {
    it('for the moved parameter only, until playback restarts', () => {
      const player = new TimelinePlayer();
      let state = reduce(withTimeline(), { type: 'timeline/transport', transport: 'playing' });
      player.update(state, 0);

      // A knob twist mid-play: the store's own value moves.
      state = reduce(state, { type: 'param/set', path: 'tracers.aboveIntensity', value: 0.9 });
      expect(player.update(state, 1000).moved).toEqual(['tracers.aboveIntensity']);
      const live = player.effectiveState(state, 1000);
      expect(live.tracers.aboveIntensity).toBe(0.9);
      expect(live.output.stampBoost).toBeCloseTo(2, 12);
      expect([...player.overriddenPaths()]).toEqual(['tracers.aboveIntensity']);

      // Still held after a seek or pause…
      state = reduce(state, { type: 'timeline/transport', transport: 'paused', positionMs: 1500 });
      player.update(state, 1500);
      expect(player.effectiveState(state, 1500).tracers.aboveIntensity).toBe(0.9);

      // …released on the next play.
      state = reduce(state, { type: 'timeline/transport', transport: 'playing', positionMs: 1000 });
      player.update(state, 2000);
      expect(player.overriddenPaths().size).toBe(0);
      expect(player.effectiveState(state, 2000).tracers.aboveIntensity).toBeCloseTo(0.5, 12);
    });

    it('survives a seek during the take, and ends with a re-play over it', () => {
      const player = new TimelinePlayer();
      let state = reduce(withTimeline(), { type: 'timeline/transport', transport: 'playing' });
      player.update(state, 0);
      state = reduce(state, { type: 'param/set', path: 'output.stampBoost', value: 3.5 });
      player.update(state, 100);
      state = reduce(state, { type: 'timeline/seek', positionMs: 1500 });
      player.update(state, 200);
      expect(player.effectiveState(state, 200).output.stampBoost).toBe(3.5);
      state = reduce(state, { type: 'timeline/transport', transport: 'playing', positionMs: 0 });
      player.update(state, 300);
      expect(player.effectiveState(state, 300).output.stampBoost).toBe(1);
    });

    it('is not noticed while stopped, and the same state twice is one update', () => {
      const player = new TimelinePlayer();
      let state = withTimeline();
      player.update(state, 0);
      state = reduce(state, { type: 'param/set', path: 'output.stampBoost', value: 2.5 });
      expect(player.update(state, 1).moved).toEqual([]);

      state = reduce(state, { type: 'timeline/transport', transport: 'playing' });
      player.update(state, 2);
      state = reduce(state, { type: 'param/set', path: 'output.stampBoost', value: 3.5 });
      const first = player.update(state, 3);
      expect(first.moved).toEqual(['output.stampBoost']);
      expect(player.update(state, 4)).toBe(first);
    });

    it('does not count timeline edits as moves', () => {
      const player = new TimelinePlayer();
      let state = reduce(withTimeline(), { type: 'timeline/transport', transport: 'playing' });
      player.update(state, 0);
      state = reduce(state, { type: 'timeline/upsertKey', path: 'output.stampBoost', timeMs: 500, value: 4 });
      expect(player.update(state, 10).moved).toEqual([]);
    });
  });
});
