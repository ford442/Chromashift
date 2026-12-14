import { describe, expect, it } from 'vitest';
import { chromashiftReducer, type ChromashiftAction } from './chromashiftReducer';
import { createInitialState } from './defaults';
import type { ChromashiftState } from './types';

function reduce(state: ChromashiftState, ...actions: ChromashiftAction[]): ChromashiftState {
  return actions.reduce(chromashiftReducer, state);
}

describe('timeline slice', () => {
  it('starts with no timeline, stopped', () => {
    const { timeline } = createInitialState();
    expect(timeline.document).toBeNull();
    expect(timeline.transport).toBe('stopped');
  });

  it('starts a timeline on the first key', () => {
    const state = reduce(createInitialState(), {
      type: 'timeline/upsertKey', path: 'tracers.aboveIntensity', timeMs: 0, value: 0.2,
    });
    expect(state.timeline.document?.tracks).toEqual([
      { path: 'tracers.aboveIntensity', keys: [{ timeMs: 0, value: 0.2, easing: 'linear' }] },
    ]);
  });

  it('ignores transport with no document', () => {
    const state = createInitialState();
    expect(reduce(state, { type: 'timeline/transport', transport: 'playing' })).toBe(state);
  });

  it('plays, pauses at a position, and stops back to zero', () => {
    let state = reduce(createInitialState(), { type: 'timeline/create', durationMs: 4000 });
    const r0 = state.timeline.revision;
    state = reduce(state, { type: 'timeline/transport', transport: 'playing' });
    expect(state.timeline).toMatchObject({ transport: 'playing', positionMs: 0, revision: r0 + 1 });
    state = reduce(state, { type: 'timeline/transport', transport: 'paused', positionMs: 1500 });
    expect(state.timeline).toMatchObject({ transport: 'paused', positionMs: 1500 });
    state = reduce(state, { type: 'timeline/transport', transport: 'stopped' });
    expect(state.timeline).toMatchObject({ transport: 'stopped', positionMs: 0, forceLoop: false });
  });

  it('turns a seek while stopped into a pause there (scrub preview), clamped to the duration', () => {
    let state = reduce(createInitialState(), { type: 'timeline/create', durationMs: 2000 });
    state = reduce(state, { type: 'timeline/seek', positionMs: 9000 });
    expect(state.timeline).toMatchObject({ transport: 'paused', positionMs: 2000 });
  });

  it('does not touch the preset-dirty marker on timeline edits', () => {
    let state = reduce(createInitialState(), { type: 'settings/apply', settings: {}, presetId: 'cr0p' });
    state = reduce(state, { type: 'timeline/upsertKey', path: 'output.stampBoost', timeMs: 0, value: 2 });
    expect(state.ui.activePresetId).toBe('cr0p');
  });

  it('removing the document stops the transport and disarms record', () => {
    let state = reduce(createInitialState(), { type: 'timeline/create' },
      { type: 'timeline/setRecordArmed', armed: true },
      { type: 'timeline/transport', transport: 'playing' },
      { type: 'timeline/setDocument', document: null });
    expect(state.timeline).toMatchObject({ document: null, transport: 'stopped', recordArmed: false });
    state = reduce(state, { type: 'timeline/removeKey', path: 'output.stampBoost', index: 0 });
    expect(state.timeline.document).toBeNull();
  });

  it('stops on settings/apply and takes the preset’s timeline', () => {
    let state = reduce(createInitialState(), { type: 'timeline/create' },
      { type: 'timeline/transport', transport: 'playing', positionMs: 500 });
    const incoming = { durationMs: 3000, loop: true, tracks: [] };
    state = reduce(state, { type: 'settings/apply', settings: { timeline: incoming } });
    expect(state.timeline).toMatchObject({ document: incoming, transport: 'stopped', positionMs: 0 });
    state = reduce(state, { type: 'settings/apply', settings: { timeline: null } });
    expect(state.timeline.document).toBeNull();
  });

  it('keeps the timeline when applied settings do not mention one, but still stops', () => {
    let state = reduce(createInitialState(), { type: 'timeline/create' },
      { type: 'timeline/transport', transport: 'playing' });
    const doc = state.timeline.document;
    state = reduce(state, { type: 'settings/apply', settings: { tracers: { aboveIntensity: 0.3 } } });
    expect(state.timeline.document).toBe(doc);
    expect(state.timeline.transport).toBe('stopped');
  });
});
