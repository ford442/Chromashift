import { memo, useEffect, useState, type ReactNode } from 'react';
import { runLoadRetry, useLoadStatus } from '../engine/loadStatus';
import { useRenderCount } from '../debug/renderCounts';

/** An image that takes longer than this to arrive gets an indicator; a quick one does not flicker. */
export const SLOW_IMAGE_MS = 700;

interface Props {
  /** A fatal GPU error is showing its own message; stay out of its way. */
  suppress: boolean;
  /** "Try another image" needs somewhere else to go. */
  canTryAnother: boolean;
}

function Spinner() {
  return (
    <span
      aria-hidden="true"
      className="inline-block size-3 shrink-0 animate-spin rounded-full border-2 border-amber-400/30 border-t-amber-300 motion-reduce:animate-none"
    />
  );
}

const ACTION =
  'rounded border border-red-300/40 bg-red-500/20 px-2 font-mono text-xs text-red-50 hover:bg-red-500/30 focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-400';

/**
 * What the app is waiting on, or could not get, drawn at the top of the stage
 * (#270): the renderer starting, the image list loading or failing, the current
 * image loading slowly or failing. A failure says what happened and offers a way
 * forward — Retry, or another image — instead of leaving a blank canvas.
 *
 * A leaf: it subscribes to `loadStatus` itself, so a change re-renders it and
 * nothing above it.
 */
export const LoadStatusNotice = memo(function LoadStatusNotice({ suppress, canTryAnother }: Props) {
  useRenderCount('LoadStatusNotice');
  const { renderer, corpus, image } = useLoadStatus();

  // Slow, not merely loading: the load that started at `since` has run past the
  // threshold. Kept as the `since` the timer fired for, so a newer load starts
  // quiet again without resetting state from an effect.
  const loadingSince = image.phase === 'loading' ? image.since : null;
  const [slowSince, setSlowSince] = useState<number | null>(null);
  useEffect(() => {
    if (loadingSince === null) return;
    const timer = setTimeout(() => setSlowSince(loadingSince), Math.max(0, loadingSince + SLOW_IMAGE_MS - Date.now()));
    return () => clearTimeout(timer);
  }, [loadingSince]);
  const imageIsSlow = loadingSince !== null && slowSince === loadingSince;

  if (suppress) return null;

  let state: string;
  let body: ReactNode;
  if (renderer === 'starting') {
    state = 'starting';
    body = (
      <div role="status" className="flex items-center gap-2 text-amber-200">
        <Spinner />
        <span>Starting the renderer…</span>
      </div>
    );
  } else if (corpus.phase === 'failed') {
    state = 'corpus-failed';
    body = (
      <div role="alert" className="flex flex-wrap items-center gap-x-3 gap-y-1 text-red-100">
        <span>{corpus.message}</span>
        <button type="button" className={ACTION} onClick={() => runLoadRetry('corpus')}>
          Retry
        </button>
      </div>
    );
  } else if (corpus.phase === 'loading') {
    state = 'corpus-loading';
    body = (
      <div role="status" className="flex items-center gap-2 text-amber-200">
        <Spinner />
        <span>Loading the image list…</span>
      </div>
    );
  } else if (image.phase === 'failed') {
    state = 'image-failed';
    body = (
      <div role="alert" className="flex flex-wrap items-center gap-x-3 gap-y-1 text-red-100">
        <span>{image.message}</span>
        <span className="flex items-center gap-1">
          <button type="button" className={ACTION} onClick={() => runLoadRetry('image')}>
            Retry
          </button>
          {canTryAnother && (
            <button type="button" className={ACTION} onClick={() => runLoadRetry('other-image')}>
              Try another image
            </button>
          )}
        </span>
      </div>
    );
  } else if (imageIsSlow && image.phase === 'loading') {
    state = 'image-slow';
    body = (
      <div role="status" className="flex items-center gap-2 text-amber-200">
        <Spinner />
        <span>Still loading {image.label}…</span>
      </div>
    );
  } else {
    return null;
  }

  const failed = state.endsWith('failed');
  return (
    <div className="pointer-events-none absolute inset-x-2 top-2 z-30 flex justify-center">
      <div
        data-testid="load-status"
        data-state={state}
        className={`pointer-events-auto max-w-full rounded border px-3 py-1.5 font-mono text-xs shadow-lg backdrop-blur-md ${
          failed ? 'border-red-500/50 bg-red-950/85' : 'border-amber-500/30 bg-black/70'
        }`}
      >
        {body}
      </div>
    </div>
  );
});
