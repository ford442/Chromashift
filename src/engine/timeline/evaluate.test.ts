import { describe, expect, it } from 'vitest';
import { createInitialState } from '../../state/defaults';
import { ease } from './easing';
import { applyTimeline, evaluateTimeline, lastKeyTimeMs, sampleKeys, timelineLocalTime } from './evaluate';
import { EASING_IDS, type Timeline, type TimelineKeyframe } from './types';

/** The #224 fixture: above-tracer intensity 0 → 1 over two seconds. */
function ramp(easing: TimelineKeyframe['easing'] = 'linear', loop = false): Timeline {
  return {
    durationMs: 2000,
    loop,
    tracks: [{
      path: 'tracers.aboveIntensity',
      keys: [
        { timeMs: 0, value: 0, easing },
        { timeMs: 2000, value: 1, easing: 'linear' },
      ],
    }],
  };
}

describe('easing curves', () => {
  it.each(EASING_IDS.filter((id) => id !== 'step'))('%s runs from 0 to 1', (id) => {
    expect(ease(id, 0)).toBe(0);
    expect(ease(id, 1)).toBe(1);
  });

  it('step holds the leaving key for the whole segment', () => {
    expect(ease('step', 0)).toBe(0);
    expect(ease('step', 0.999)).toBe(0);
  });

  it('shapes the curve: ease-in is slow first, ease-out fast first, in-out symmetric', () => {
    expect(ease('easeIn', 0.5)).toBeLessThan(0.5);
    expect(ease('easeOut', 0.5)).toBeGreaterThan(0.5);
    expect(ease('easeInOut', 0.5)).toBeCloseTo(0.5, 12);
    expect(ease('easeInOut', 0.25) + ease('easeInOut', 0.75)).toBeCloseTo(1, 12);
  });

  it('clamps u so rounding never overshoots a key', () => {
    expect(ease('easeOut', 1.0000001)).toBe(1);
    expect(ease('easeIn', -0.1)).toBe(0);
  });
});

describe('evaluateTimeline', () => {
  it('samples the endpoints and midpoint of a linear ramp', () => {
    const tl = ramp('linear');
    expect(evaluateTimeline(tl, 0)['tracers.aboveIntensity']).toBe(0);
    expect(evaluateTimeline(tl, 1000)['tracers.aboveIntensity']).toBeCloseTo(0.5, 12);
    expect(evaluateTimeline(tl, 2000)['tracers.aboveIntensity']).toBe(1);
  });

  it('holds with step (hold) until the next key', () => {
    const tl = ramp('step');
    expect(evaluateTimeline(tl, 0)['tracers.aboveIntensity']).toBe(0);
    expect(evaluateTimeline(tl, 1000)['tracers.aboveIntensity']).toBe(0);
    expect(evaluateTimeline(tl, 1999)['tracers.aboveIntensity']).toBe(0);
    expect(evaluateTimeline(tl, 2000)['tracers.aboveIntensity']).toBe(1);
  });

  it('applies the leaving key’s easing to its segment', () => {
    const tl = ramp('easeIn');
    expect(evaluateTimeline(tl, 1000)['tracers.aboveIntensity']).toBeCloseTo(0.125, 12);
  });

  it('clamps before the first key and after the last', () => {
    const keys: TimelineKeyframe[] = [
      { timeMs: 500, value: 0.2, easing: 'linear' },
      { timeMs: 1500, value: 0.8, easing: 'linear' },
    ];
    expect(sampleKeys(keys, 0)).toBe(0.2);
    expect(sampleKeys(keys, 499)).toBe(0.2);
    expect(sampleKeys(keys, 1500)).toBe(0.8);
    expect(sampleKeys(keys, 1999)).toBe(0.8);
    expect(sampleKeys([], 100)).toBeUndefined();
  });

  it('lands exactly on each key at its boundary', () => {
    const keys: TimelineKeyframe[] = [
      { timeMs: 0, value: 0.1, easing: 'easeInOut' },
      { timeMs: 400, value: 0.9, easing: 'easeOut' },
      { timeMs: 900, value: 0.3, easing: 'linear' },
    ];
    for (const key of keys) expect(sampleKeys(keys, key.timeMs)).toBe(key.value);
  });

  it('treats two keys at one time as a jump to the later one', () => {
    const keys: TimelineKeyframe[] = [
      { timeMs: 0, value: 0, easing: 'linear' },
      { timeMs: 1000, value: 0.5, easing: 'linear' },
      { timeMs: 1000, value: 1, easing: 'linear' },
      { timeMs: 2000, value: 1, easing: 'linear' },
    ];
    expect(sampleKeys(keys, 999.9)).toBeCloseTo(0.5, 3);
    expect(sampleKeys(keys, 1000)).toBe(1);
  });

  it('clamps time to the duration when not looping', () => {
    const tl = ramp();
    expect(timelineLocalTime(tl, -500)).toBe(0);
    expect(timelineLocalTime(tl, 2500)).toBe(2000);
    expect(evaluateTimeline(tl, 9000)['tracers.aboveIntensity']).toBe(1);
  });

  it('wraps time around the duration when looping', () => {
    const tl = ramp('linear', true);
    expect(timelineLocalTime(tl, 2000)).toBe(0);
    expect(timelineLocalTime(tl, 2500)).toBe(500);
    expect(timelineLocalTime(tl, -500)).toBe(1500);
    expect(evaluateTimeline(tl, 5000)['tracers.aboveIntensity']).toBeCloseTo(0.5, 12);
  });

  it('treats a non-finite time as the start', () => {
    expect(timelineLocalTime(ramp(), Number.NaN)).toBe(0);
  });

  it('skips tracks with no keys', () => {
    const tl: Timeline = { durationMs: 1000, loop: false, tracks: [{ path: 'output.stampBoost', keys: [] }] };
    expect(evaluateTimeline(tl, 500)).toEqual({});
  });

  it('reports where the content ends', () => {
    expect(lastKeyTimeMs(ramp())).toBe(2000);
  });
});

describe('applyTimeline', () => {
  it('writes sampled values over the state and leaves the rest alone', () => {
    const state = createInitialState();
    const next = applyTimeline(state, ramp(), 1000);
    expect(next.tracers.aboveIntensity).toBeCloseTo(0.5, 12);
    expect(next.tracers.belowIntensity).toBe(state.tracers.belowIntensity);
    expect(next.layers).toBe(state.layers);
  });

  it('coerces a value into the parameter’s range', () => {
    const tl: Timeline = {
      durationMs: 1000,
      loop: false,
      tracks: [{ path: 'output.stampBoost', keys: [{ timeMs: 0, value: 40, easing: 'linear' }] }],
    };
    expect(applyTimeline(createInitialState(), tl, 0).output.stampBoost).toBe(4);
  });

  it('skips the parameters held by hand', () => {
    const state = createInitialState();
    const next = applyTimeline(state, ramp(), 1000, new Set(['tracers.aboveIntensity']));
    expect(next).toBe(state);
  });

  it('ignores a per-layer track past the session’s layer count', () => {
    const state = createInitialState();
    const tl: Timeline = {
      durationMs: 1000,
      loop: false,
      tracks: [{ path: 'layers.extensions.7', keys: [{ timeMs: 0, value: 10, easing: 'linear' }] }],
    };
    expect(applyTimeline(state, tl, 0)).toBe(state);
  });

  it('drives a per-layer spin rate', () => {
    const tl: Timeline = {
      durationMs: 1000,
      loop: false,
      tracks: [{
        path: 'layers.extensions.1',
        keys: [{ timeMs: 0, value: 0, easing: 'linear' }, { timeMs: 1000, value: 100, easing: 'linear' }],
      }],
    };
    expect(applyTimeline(createInitialState(), tl, 250).layers.extensions[1]).toBe(25);
  });
});
