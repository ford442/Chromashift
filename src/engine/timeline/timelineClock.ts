/**
 * The playhead while a timeline plays, published outside React state — the
 * same reason as `telemetryStore.ts`: it moves every frame, and only the
 * scrubber and the time readout display it. Nothing else re-renders.
 */
import { useSyncExternalStore } from 'react';

type Listener = () => void;

let positionMs = 0;
const listeners = new Set<Listener>();

function subscribe(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const getPosition = (): number => positionMs;

export const timelineClock = {
  /** Called by the playback task each frame, and on every transport change. */
  publish(next: number): void {
    if (Object.is(next, positionMs)) return;
    positionMs = next;
    listeners.forEach((listener) => listener());
  },
  get: getPosition,
};

/** The playhead in ms (local to the timeline, so it wraps when looping). */
export function useTimelinePosition(): number {
  return useSyncExternalStore(subscribe, getPosition, getPosition);
}
