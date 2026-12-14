import { describe, expect, it } from 'vitest';
import { chromashiftReducer } from '../../state/chromashiftReducer';
import { createInitialState } from '../../state/defaults';
import type { ChromashiftState } from '../../state/types';
import { advanceAngles } from '../math/rotation';
import { applyTimeline } from '../timeline/evaluate';
import { TimelinePlayer } from '../timeline/TimelinePlayer';
import type { Timeline } from '../timeline/types';
import type { ExportFrameResult, ExportRenderer } from '../types/RendererContracts';
import type { RendererState } from '../types/RendererState';
import { exportFrameState, exportVideoFrameLoop } from './exportVideoFrameLoop';
import type { VideoExportRequest } from './VideoExporter';

/** The #224 fixture: above-tracer intensity 0 → 1 over two seconds, and layer 0 spinning up. */
const RAMP: Timeline = {
  durationMs: 2000,
  loop: false,
  tracks: [
    {
      path: 'tracers.aboveIntensity',
      keys: [{ timeMs: 0, value: 0, easing: 'linear' }, { timeMs: 2000, value: 1, easing: 'linear' }],
    },
    {
      path: 'layers.extensions.0',
      keys: [{ timeMs: 0, value: 0, easing: 'linear' }, { timeMs: 2000, value: 60, easing: 'easeIn' }],
    },
  ],
};

function recordingRenderer(): { renderer: ExportRenderer; frames: RendererState[] } {
  const frames: RendererState[] = [];
  const renderer: ExportRenderer = {
    clearPersistence: () => {},
    restoreRenderSize: () => {},
    exportFrame: async (state) => {
      frames.push(structuredClone(state));
      return { pixels: new Uint8ClampedArray(4), width: 1, height: 1 } as unknown as ExportFrameResult;
    },
  };
  return { renderer, frames };
}

async function exportFrames(state: ChromashiftState, fps: number, totalFrames: number, timelineStartMs?: number) {
  const { renderer, frames } = recordingRenderer();
  const request: VideoExportRequest = {
    durationSec: totalFrames / fps,
    fps,
    resolutionScale: 1,
    includeTracers: true,
    passMode: 'composite',
    filename: 'x',
    usePresetAngles: true,
    container: 'webm',
    quality: 'high',
    timelineStartMs,
  };
  const dims = { fps, totalFrames, width: 4, height: 4, canvasWidth: 4, canvasHeight: 4, passMode: request.passMode };
  for await (const frame of exportVideoFrameLoop(renderer, state, [0, 0, 0], request, dims)) void frame;
  return frames;
}

function withRamp(): ChromashiftState {
  return chromashiftReducer(createInitialState(), { type: 'timeline/setDocument', document: RAMP });
}

describe('video export with a timeline', () => {
  it('renders each frame with the intensity sampled at that frame’s time', async () => {
    const fps = 30;
    const frames = await exportFrames(withRamp(), fps, 60);
    expect(frames).toHaveLength(60);
    frames.forEach((frame, i) => {
      expect(frame.tracerAboveIntensity).toBeCloseTo((i * 1000) / fps / 2000, 12);
    });
    expect(frames[0]!.tracerAboveIntensity).toBe(0);
    expect(frames[30]!.tracerAboveIntensity).toBeCloseTo(0.5, 12);
  });

  it('is deterministic: two exports are identical frame for frame', async () => {
    const a = await exportFrames(withRamp(), 24, 48);
    const b = await exportFrames(withRamp(), 24, 48);
    expect(a).toEqual(b);
  });

  it('matches the live player at the same playhead, frame for frame', async () => {
    const fps = 30;
    const frames = await exportFrames(withRamp(), fps, 60);
    const player = new TimelinePlayer();
    const playing = chromashiftReducer(withRamp(), { type: 'timeline/transport', transport: 'playing' });
    player.update(playing, 0);
    frames.forEach((frame, i) => {
      const live = player.effectiveState(playing, (i * 1000) / fps);
      expect(frame.tracerAboveIntensity).toBe(live.tracers.aboveIntensity);
      expect(exportFrameState(withRamp(), i, fps).tracers).toEqual(live.tracers);
    });
  });

  it('advances layer angles by the timeline’s spin rate', async () => {
    const fps = 30;
    const state = withRamp();
    const frames = await exportFrames(state, fps, 10);
    let angles = [0, 0, 0];
    frames.forEach((frame, i) => {
      expect(frame.layers[0]!.angleDeg).toBeCloseTo(angles[0]!, 9);
      angles = advanceAngles(angles, applyTimeline(state, RAMP, (i * 1000) / fps).layers.extensions, fps);
    });
    // The rate ramps from 0, so the layer has moved, and by less than a constant 60 would have.
    expect(frames[9]!.layers[0]!.angleDeg).toBeGreaterThan(0);
  });

  it('starts at timelineStartMs', async () => {
    const frames = await exportFrames(withRamp(), 10, 2, 1000);
    expect(frames[0]!.tracerAboveIntensity).toBeCloseTo(0.5, 12);
    expect(frames[1]!.tracerAboveIntensity).toBeCloseTo(0.55, 12);
  });

  it('exports the session unchanged without a timeline', async () => {
    const frames = await exportFrames(createInitialState(), 30, 3);
    for (const frame of frames) expect(frame.tracerAboveIntensity).toBe(createInitialState().tracers.aboveIntensity);
  });
});
