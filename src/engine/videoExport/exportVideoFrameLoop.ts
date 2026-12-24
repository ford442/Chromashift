import { buildRendererState } from '../buildRendererState';
import { FrameClock } from '../frame/FrameClock';
import { advanceAngles } from '../math/rotation';
import { applyTimeline } from '../timeline/evaluate';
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
 * With a timeline in `state`, frame `i` renders the session with the
 * timeline applied at `timelineStartMs + i × 1000 / fps` ({@link exportFrameState})
 * — a time derived from the frame index, never the wall clock, so an export is
 * deterministic and samples exactly the values the live player shows at that
 * playhead. Manual overrides from a live take are not exported: the file is
 * the authored performance.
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
  let frameIndex = 0;
  let frameState = state;

  const clock = request.clock ?? new FrameClock();
  const exitOffline = clock.enterOffline(typeof performance !== 'undefined' ? performance.now() : 0);
  const unregister = clock.register('render', async () => {
    frameState = exportFrameState(state, frameIndex, dims.fps, request.timelineStartMs);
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
      frameIndex = frame;
      await clock.step(1000 / dims.fps);
      if (!frameResult) {
        throw new Error(`Failed to render export frame ${frame + 1}/${dims.totalFrames}.`);
      }

      yield { frameResult, frameIndex: frame };

      // The spin rate is a timeline target too: advance by this frame's.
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

/**
 * The session state export frame `frameIndex` renders: `state` itself, or with
 * its timeline applied at `startMs + frameIndex × 1000 / fps`. Pure — the
 * timeline's own tests and the export tests both hold it to the live sampler.
 */
export function exportFrameState(
  state: ChromashiftState,
  frameIndex: number,
  fps: number,
  startMs = 0,
): ChromashiftState {
  const timeline = state.timeline.document;
  if (!timeline) return state;
  return applyTimeline(state, timeline, startMs + (frameIndex * 1000) / fps);
}
