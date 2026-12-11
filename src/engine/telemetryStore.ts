/**
 * Render-loop telemetry — angles, CPU/GPU timing, frame history, budget and
 * collision stats — published outside React state.
 *
 * `useAnimationLoop` and the collision-stats poller used to `dispatch()` this
 * data into the reducer 5-20x/sec, which re-rendered the entire component
 * tree (every panel, `ImageStrip`'s few-thousand-entry corpus list, etc.) on
 * every tick even though only a handful of small readouts ever display it.
 * None of it is serialized into presets (see `serializeSettings.ts`), so it
 * never belonged in `ChromashiftState` to begin with.
 *
 * This is a minimal `useSyncExternalStore` store: one slice per independent
 * piece of telemetry, so a component subscribing to (say) CPU timing does
 * not re-render when the frame-time history changes. Writers call `set*`
 * directly (no dispatch, no re-render outside subscribers); readers use the
 * `use*` hooks below.
 */
import { useSyncExternalStore } from 'react';
import { DEFAULT_ANGLES, DEFAULT_COLLISION_STATS } from '../state/defaults';
import { EMPTY_GPU_RENDER_TIMING } from './types/RendererContracts';
import type { GpuRenderTiming } from './types/RendererContracts';
import type { CollisionStats } from './types/RendererState';

type Listener = () => void;

function createSlice<T>(initial: T) {
  let value = initial;
  const listeners = new Set<Listener>();
  return {
    get: () => value,
    // Arrow properties, not method shorthand: they are handed out unbound
    // (`setAngles: anglesSlice.set`, `useSyncExternalStore(slice.subscribe, ...)`)
    // and use no `this`, which is exactly what `unbound-method` guards.
    set: (next: T) => {
      value = next;
      listeners.forEach((listener) => listener());
    },
    subscribe: (listener: Listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

const anglesSlice = createSlice<number[]>([...DEFAULT_ANGLES]);
const renderCpuTimingSlice = createSlice<{ last: number; avg: number }>({ last: 0, avg: 0 });
const renderGpuTimingSlice = createSlice<GpuRenderTiming>(EMPTY_GPU_RENDER_TIMING);
const frameTimeHistorySlice = createSlice<readonly number[]>([]);
const performanceBudgetExceededSlice = createSlice<boolean>(false);
const collisionStatsSlice = createSlice<CollisionStats>({ ...DEFAULT_COLLISION_STATS });
/** The live source's measured luminance (`engine/live/liveLuminance.ts`), `null` without one. */
const liveLuminanceSlice = createSlice<number | null>(null);
/** Where a playing timeline is (ms into its document), published by the render service; `null` when none plays. */
const timelinePositionSlice = createSlice<number | null>(null);

/** Imperative writers — called from the render loop / pollers, never from React render. */
export const renderTelemetry = {
  setAngles: anglesSlice.set,
  setRenderCpuTiming: renderCpuTimingSlice.set,
  setRenderGpuTiming: renderGpuTimingSlice.set,
  setFrameTimeHistory: frameTimeHistorySlice.set,
  setPerformanceBudgetExceeded: performanceBudgetExceededSlice.set,
  setCollisionStats: collisionStatsSlice.set,
  setLiveLuminance: liveLuminanceSlice.set,
  setTimelinePosition: timelinePositionSlice.set,
};

/** The last published playing position, for a pause to stop where the picture is (not a hook). */
export function currentTimelinePosition(): number | null {
  return timelinePositionSlice.get();
}

/** The playing timeline's position — only the transport readout subscribes, so nothing else re-renders. */
export function useTimelinePosition(): number | null {
  return useSyncExternalStore(timelinePositionSlice.subscribe, timelinePositionSlice.get);
}

/**
 * Live per-layer rotation angle (deg). Only the rotary-knob readouts need this.
 *
 * Falls back to 0 for a layer the published array does not cover: the panel
 * renders `layers.count` knobs, and for one commit after the count grows the
 * telemetry store still holds the shorter array.
 */
export function useLiveLayerAngle(layer: number): number {
  return useSyncExternalStore(anglesSlice.subscribe, () => anglesSlice.get()[layer] ?? 0);
}

export function useRenderCpuTiming(): { last: number; avg: number } {
  return useSyncExternalStore(renderCpuTimingSlice.subscribe, renderCpuTimingSlice.get);
}

export function useRenderGpuTiming(): GpuRenderTiming {
  return useSyncExternalStore(renderGpuTimingSlice.subscribe, renderGpuTimingSlice.get);
}

export function useFrameTimeHistory(): readonly number[] {
  return useSyncExternalStore(frameTimeHistorySlice.subscribe, frameTimeHistorySlice.get);
}

export function usePerformanceBudgetExceeded(): boolean {
  return useSyncExternalStore(performanceBudgetExceededSlice.subscribe, performanceBudgetExceededSlice.get);
}

export function useCollisionStats(): CollisionStats {
  return useSyncExternalStore(collisionStatsSlice.subscribe, collisionStatsSlice.get);
}

/**
 * The luminance the renderer measured on the live source (once a second), or
 * `null` while there is none — then the store's `engine.avgLuminance` holds.
 */
export function useLiveLuminance(): number | null {
  return useSyncExternalStore(liveLuminanceSlice.subscribe, liveLuminanceSlice.get);
}
