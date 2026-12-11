import { buildRendererState } from '../buildRendererState';
import { FrameClock } from '../frame/FrameClock';
import { advanceAngles } from '../math/rotation';
import { applyTimelinePatchToState } from '../timeline/applyToState';
import { sampleTimeline } from '../timeline/timeline';
import type { ExportRenderer, ExportFrameResult } from '../types/RendererContracts';
import type { ChromashiftState } from '../../state/types';
import type { VideoExportRequest } from './VideoExporter';
import {
  resolveStartAngles,
  yieldToMain,
  type ExportDimensions,
} from './exportVideoUtils';

export interface ExportFrameYield {
  frameResult: ExportFrameResult;
  frameIndex: number;
}

/**
 * Deterministic offline render loop shared by MediaRecorder and WebCodecs export paths.
 * Caller must call `renderer.clearPersistence()` before iterating and
 * `renderer.restoreRenderSize()` in a `finally` block.
 *
 * Each frame is one offline {@link FrameClock.step} of `1000 / fps` ms: the
 * frame is rendered by a `render`-phase task, after whatever `input` /
 * `sources` / `modulate` tasks the live session has registered — the same
 * phases, in the same order, as a live frame.
 *
 * When the session has a keyframe timeline, frame `n` is rendered from the
 * pose with the timeline sampled at `n / fps` seconds laid over it — from the
 * start of the document, whatever the live transport is doing, so an export
 * is the same file every time. The spin rates it samples drive the angles.
 */
export async function* exportVideoFrameLoop(
  renderer: ExportRenderer,
  state: ChromashiftState,
  liveAngles: number[],
  request: VideoExportRequest,
  dims: ExportDimensions,
): AsyncGenerator<ExportFrameYield> {
  let angles = resolveStartAngles(state, liveAngles, request.usePresetAngles);
  let frameResult: ExportFrameResult | null = null;
  const timeline = state.timeline?.document ?? null;
  let frameState = state;

  const clock = request.clock ?? new FrameClock();
  const exitOffline = clock.enterOffline(typeof performance !== 'undefined' ? performance.now() : 0);
  const unregister = clock.register('render', async () => {
    const exportState = buildRendererState(frameState, angles, {
      paused: false,
      mainViewMode: 0,
      viewportQuarterZoom: false,
      viewportHalfOverlay: false,
      diagnosticsMode: false,
      // Video files stay SDR sRGB: the muxer stores no colour space, so the
      // frames are never encoded for Display P3 (docs/VIDEO_EXPORT.md).
      presentationSpace: 'srgb',
      ...(request.includeTracers
        ? {}
        : { tracerAboveIntensity: 0, tracerBelowIntensity: 0 }),
    });
    frameResult = await renderer.exportFrame(exportState, {
      width: dims.width,
      height: dims.height,
      fps: dims.fps,
      passMode: dims.passMode,
    });
  }, 'video-export');

  try {
    for (let frame = 0; frame < dims.totalFrames; frame += 1) {
      if (request.signal?.aborted) {
        throw new DOMException('Export cancelled', 'AbortError');
      }

      frameResult = null;
      if (timeline) {
        frameState = applyTimelinePatchToState(state, sampleTimeline(timeline, (frame * 1000) / dims.fps));
      }
      await clock.step(1000 / dims.fps);
      if (!frameResult) {
        throw new Error(`Failed to render export frame ${frame + 1}/${dims.totalFrames}.`);
      }

      yield { frameResult, frameIndex: frame };

      angles = advanceAngles(angles, frameState.layers.extensions, dims.fps);
      request.onProgress?.(frame + 1, dims.totalFrames);

      if (frame % 2 === 1) {
        await yieldToMain();
      }
    }
  } finally {
    unregister();
    exitOffline();
  }
}
