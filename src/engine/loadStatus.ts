/**
 * What the app is waiting on, or failed to get — the image list and the current
 * image — published outside React state (#270).
 *
 * Both used to fail silently (`console.warn` only) and load invisibly. The
 * writers are the loading hooks; the one reader is the leaf `LoadStatusNotice`
 * in the stage, so a change re-renders that notice and nothing above it (the
 * same reason `telemetryStore` is not reducer state).
 *
 * Retry is not state: a hook registers what "try again" means for its kind, and
 * the notice's button calls it. That keeps the callbacks out of props, so the
 * memoized panels never see them change.
 */
import { useSyncExternalStore } from 'react';

type Listener = () => void;

export type CorpusStatus =
  | { phase: 'idle' | 'loading' | 'ready' }
  | { phase: 'failed'; message: string };

export type ImageStatus =
  | { phase: 'idle' }
  | { phase: 'loading'; label: string; since: number }
  | { phase: 'failed'; label: string; message: string };

export interface LoadStatusSnapshot {
  /** `starting` from page load until the renderer has booted — the first-load state. */
  renderer: 'starting' | 'ready';
  corpus: CorpusStatus;
  image: ImageStatus;
}

const IDLE: LoadStatusSnapshot = { renderer: 'starting', corpus: { phase: 'idle' }, image: { phase: 'idle' } };

let snapshot: LoadStatusSnapshot = IDLE;
const listeners = new Set<Listener>();

function publish(next: LoadStatusSnapshot): void {
  snapshot = next;
  listeners.forEach((listener) => listener());
}

/** Imperative writers, called from the loading hooks — never from render. */
export const loadStatus = {
  rendererStarting: () => {
    if (snapshot.renderer !== 'starting') publish({ ...snapshot, renderer: 'starting' });
  },
  rendererReady: () => {
    if (snapshot.renderer !== 'ready') publish({ ...snapshot, renderer: 'ready' });
  },
  corpusLoading: () => publish({ ...snapshot, corpus: { phase: 'loading' } }),
  corpusReady: () => publish({ ...snapshot, corpus: { phase: 'ready' } }),
  corpusFailed: (message: string) => publish({ ...snapshot, corpus: { phase: 'failed', message } }),
  imageLoading: (label: string) => publish({ ...snapshot, image: { phase: 'loading', label, since: Date.now() } }),
  imageReady: () => {
    if (snapshot.image.phase !== 'idle') publish({ ...snapshot, image: { phase: 'idle' } });
  },
  imageFailed: (label: string, message: string) =>
    publish({ ...snapshot, image: { phase: 'failed', label, message } }),
  /** Test-only: back to nothing loading and nothing failed. */
  resetForTests: () => {
    retryHandlers.clear();
    publish(IDLE);
  },
};

const subscribe = (listener: Listener): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/** The current snapshot, for code that is not a component (and tests). */
export const getLoadStatus = (): LoadStatusSnapshot => snapshot;

export function useLoadStatus(): LoadStatusSnapshot {
  return useSyncExternalStore(subscribe, getLoadStatus);
}

export type RetryKind = 'corpus' | 'image' | 'other-image';

const retryHandlers = new Map<RetryKind, () => void>();

/** Register what retrying `kind` does; returns the unregister. */
export function registerLoadRetry(kind: RetryKind, handler: () => void): () => void {
  retryHandlers.set(kind, handler);
  return () => {
    if (retryHandlers.get(kind) === handler) retryHandlers.delete(kind);
  };
}

export function hasLoadRetry(kind: RetryKind): boolean {
  return retryHandlers.has(kind);
}

export function runLoadRetry(kind: RetryKind): void {
  retryHandlers.get(kind)?.();
}
