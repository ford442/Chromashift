import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { renderTelemetry } from '../../engine/telemetryStore';
import type { TimelineSlice } from '../../state/types';
import { TimelinePanel } from './TimelinePanel';

const SLICE: TimelineSlice = {
  document: {
    durationMs: 2000,
    loop: false,
    tracks: [{ target: 'tracers.aboveIntensity', keys: [{ t: 0, value: 0, interp: 'linear' }, { t: 2, value: 1, interp: 'linear' }] }],
  },
  transport: 'stopped',
  positionMs: 0,
  epoch: 1,
};

describe('TimelinePanel', () => {
  it('says there is no timeline without a document', () => {
    render(<TimelinePanel timeline={{ ...SLICE, document: null }} onTimelineTransport={vi.fn()} onTimelineLoopChange={vi.fn()} />);
    expect(screen.getByTestId('timeline-empty')).toBeTruthy();
  });

  it('lists tracks and drives the transport', () => {
    const onTransport = vi.fn();
    const onLoop = vi.fn();
    render(<TimelinePanel timeline={SLICE} onTimelineTransport={onTransport} onTimelineLoopChange={onLoop} />);
    expect(screen.getByRole('list', { name: 'Timeline tracks' }).textContent).toContain('Tracer above intensity');
    fireEvent.click(screen.getByRole('button', { name: 'Play' }));
    expect(onTransport).toHaveBeenLastCalledWith('playing');
    fireEvent.change(screen.getByLabelText('Timeline position'), { target: { value: '1500' } });
    expect(onTransport).toHaveBeenLastCalledWith('paused', 1500);
    fireEvent.click(screen.getByRole('checkbox'));
    expect(onLoop).toHaveBeenCalledWith(true);
  });

  it('reads the playing position from telemetry and pauses there', () => {
    const onTransport = vi.fn();
    render(<TimelinePanel timeline={{ ...SLICE, transport: 'playing' }} onTimelineTransport={onTransport} onTimelineLoopChange={vi.fn()} />);
    act(() => renderTelemetry.setTimelinePosition(1250));
    expect(screen.getByTestId('timeline-position').textContent).toBe('1.25s / 2.00s');
    fireEvent.click(screen.getByRole('button', { name: 'Pause' }));
    expect(onTransport).toHaveBeenLastCalledWith('paused', 1250);
    act(() => renderTelemetry.setTimelinePosition(null));
  });
});
