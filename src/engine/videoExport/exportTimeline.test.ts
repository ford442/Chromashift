import { describe, expect, it } from 'vitest';
import { chromashiftReducer } from '../../state/chromashiftReducer';
import { createInitialState } from '../../state/defaults';
import type { TimelineDocument } from '../timeline/timeline';
import type { ExportFrameResult, ExportRenderer } from '../types/RendererContracts';
import type { RendererState } from '../types/RendererState';
import { exportVideoFrameLoop } from './exportVideoFrameLoop';
import type { VideoExportRequest } from './VideoExporter';
import type { ExportDimensions } from './exportVideoUtils';

/** The issue's fixture: `tracerAboveIntensity` 0 → 1 over two seconds, with a spin-rate jump at 1s. */
const RAMP: TimelineDocument = {
  durationMs: 2000,
  loop: false,
  tracks: [
    {
      target: 'tracers.aboveIntensity',
      keys: [{ t: 0, value: 0, interp: 'linear' }, { t: 2, value: 1, interp: 'linear' }],
    },
    {
      target: 'layers.extensions.0',
      keys: [{ t: 0, value: 0, interp: 'hold' }, { t: 1, value: 10, interp: 'hold' }],
    },
  ],
};

const FPS = 10;

function recordingRenderer(frames: RendererState[]): ExportRenderer {
  return {
    clearPersistence: () => {},
    restoreRenderSize: () => {},
    exportFrame: (state) => {
      frames.push({ ...state, layers: state.layers.map((layer) => ({ ...layer })) });
      return Promise.resolve({} as ExportFrameResult);
    },
  };
}

async function exportClip(state: ReturnType<typeof createInitialState>): Promise<RendererState[]> {
  const frames: RendererState[] = [];
  const request = { durationSec: 2, fps: FPS, includeTracers: true, usePresetAngles: true } as VideoExportRequest;
  const dims = { fps: FPS, totalFrames: 2 * FPS + 1, width: 8, height: 8, canvasWidth: 8, canvasHeight: 8, passMode: 'composite' } satisfies ExportDimensions;
  for await (const frame of exportVideoFrameLoop(recordingRenderer(frames), state, [...state.layers.angles], request, dims)) {
    void frame;
  }
  return frames;
}

describe('video export with a timeline', () => {
  it('renders each frame with the intensity sampled at its time', async () => {
    const state = chromashiftReducer(createInitialState(), { type: 'timeline/load', document: RAMP });
    const frames = await exportClip(state);
    expect(frames).toHaveLength(21);
    frames.forEach((frame, n) => {
      expect(frame.tracerAboveIntensity, `frame ${n}`).toBeCloseTo(n / (2 * FPS), 12);
    });
  });

  it('drives the angle clock from the sampled spin rate', async () => {
    const state = chromashiftReducer(createInitialState(), { type: 'timeline/load', document: RAMP });
    const frames = await exportClip(state);
    // Rate 0 for the first second, so layer 0 stands still…
    expect(frames[10]!.layers[0]!.angleDeg).toBe(frames[0]!.layers[0]!.angleDeg);
    // …then 10 (normalized at 30 fps → 30°/frame at 10 fps).
    expect(frames[11]!.layers[0]!.angleDeg).toBeCloseTo(frames[10]!.layers[0]!.angleDeg + 30, 9);
  });

  it('exports the pose alone without a timeline', async () => {
    const state = createInitialState();
    const frames = await exportClip(state);
    for (const frame of frames) expect(frame.tracerAboveIntensity).toBe(state.tracers.aboveIntensity);
  });

  it('samples from the start of the document whatever the live transport is doing', async () => {
    const loaded = chromashiftReducer(createInitialState(), { type: 'timeline/load', document: RAMP });
    const paused = chromashiftReducer(loaded, { type: 'timeline/transport', transport: 'paused', positionMs: 1500 });
    const frames = await exportClip(paused);
    expect(frames[0]!.tracerAboveIntensity).toBe(0);
  });
});
