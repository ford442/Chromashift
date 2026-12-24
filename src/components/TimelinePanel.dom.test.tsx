import { act, fireEvent, render, screen } from '@testing-library/react';
import { useReducer } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { timelineClock } from '../engine/timeline/timelineClock';
import { chromashiftReducer } from '../state/chromashiftReducer';
import { createInitialState } from '../state/defaults';
import type { ChromashiftState } from '../state/types';
import { TimelinePanel, type TimelineControls } from './TimelinePanel';

/** The panel over the real reducer, as `useAppUiProps` wires it. */
function Harness({ onState }: { onState: (state: ChromashiftState) => void }) {
  const [state, dispatch] = useReducer(chromashiftReducer, undefined, createInitialState);
  onState(state);
  const controls: TimelineControls = {
    dispatch,
    getState: () => state,
    setExportDurationSec: vi.fn(),
  };
  return <TimelinePanel timeline={state.timeline} layerCount={state.layers.count} controls={controls} />;
}

function setup() {
  let latest = createInitialState();
  render(<Harness onState={(s) => { latest = s; }} />);
  return { state: () => latest };
}

describe('TimelinePanel', () => {
  it('offers to start a timeline when there is none', () => {
    const { state } = setup();
    fireEvent.click(screen.getByRole('button', { name: 'New timeline' }));
    expect(state().timeline.document).toMatchObject({ durationMs: 10_000, tracks: [] });
    expect(screen.getByRole('button', { name: /Timeline/ }).getAttribute('aria-expanded')).toBe('true');
  });

  it('adds a track, keys the current value at the playhead, and edits the key', () => {
    const { state } = setup();
    fireEvent.click(screen.getByRole('button', { name: 'New timeline' }));
    fireEvent.change(screen.getByRole('combobox', { name: /Add track/ }), { target: { value: 'output.stampBoost' } });
    expect(state().timeline.document?.tracks.map((t) => t.path)).toEqual(['output.stampBoost']);

    act(() => timelineClock.publish(1500));
    fireEvent.click(screen.getByRole('button', { name: /Add a Stamp boost .* key at the playhead/ }));
    const boost = createInitialState().output.stampBoost;
    expect(state().timeline.document?.tracks[0]?.keys).toEqual([{ timeMs: 1500, value: boost, easing: 'linear' }]);

    fireEvent.pointerDown(screen.getByRole('button', { name: /Stamp boost .* key 1 at/ }), { pointerId: 1 });
    fireEvent.change(screen.getByRole('combobox', { name: 'Easing' }), { target: { value: 'easeOut' } });
    fireEvent.change(screen.getByRole('spinbutton', { name: /Value/ }), { target: { value: '3' } });
    expect(state().timeline.document?.tracks[0]?.keys[0]).toEqual({ timeMs: 1500, value: 3, easing: 'easeOut' });

    fireEvent.keyDown(screen.getByRole('button', { name: /Stamp boost .* key 1 at/ }), { key: 'ArrowRight' });
    expect(state().timeline.document?.tracks[0]?.keys[0]?.timeMs).toBe(1600);
    fireEvent.click(screen.getByRole('button', { name: 'Delete key' }));
    expect(state().timeline.document?.tracks[0]?.keys).toEqual([]);
  });

  it('drives the transport', () => {
    const { state } = setup();
    fireEvent.click(screen.getByRole('button', { name: 'New timeline' }));
    fireEvent.click(screen.getByRole('button', { name: 'Play timeline' }));
    expect(state().timeline.transport).toBe('playing');
    act(() => timelineClock.publish(2500));
    fireEvent.click(screen.getByRole('button', { name: 'Pause timeline' }));
    expect(state().timeline).toMatchObject({ transport: 'paused', positionMs: 2500 });
    fireEvent.click(screen.getByRole('button', { name: 'Record timeline keys' }));
    expect(state().timeline.recordArmed).toBe(true);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Loop' }));
    expect(state().timeline.document?.loop).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Stop timeline' }));
    expect(state().timeline).toMatchObject({ transport: 'stopped', positionMs: 0 });
  });

  it('scrubbing a stopped timeline pauses it there', () => {
    const { state } = setup();
    fireEvent.click(screen.getByRole('button', { name: 'New timeline' }));
    fireEvent.change(screen.getByRole('slider', { name: 'Timeline playhead' }), { target: { value: '4000' } });
    expect(state().timeline).toMatchObject({ transport: 'paused', positionMs: 4000 });
  });
});
