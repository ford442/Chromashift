import { memo } from 'react';
import type { GpuRuntimeError } from '../engine/gpu/gpuErrors';
import { useRenderCount } from '../debug/renderCounts';

interface Props {
  /** The WebGL2 diagnostic renderer is running instead of WebGPU. */
  webgl2Active: boolean;
  /** A refused pipeline: the session keeps drawing, so this informs rather than blocks. */
  pipelineError: GpuRuntimeError | null;
  onDismissPipelineError: () => void;
  /** Why the image just asked for (`?img=`, a pick, a drop) could not be used. */
  sourceNotice: string | null;
  onDismissSourceNotice: () => void;
  /** Hidden — not removed — behind an open drawer, so it cannot be tabbed to. */
  hidden: boolean;
}

const DISMISS =
  'min-h-6 shrink-0 rounded border border-red-300/40 bg-red-500/20 px-2 font-mono text-xs text-red-50 hover:bg-red-500/30 focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-400';

/**
 * The banner row above the top bar (#270). Everything here is a message that
 * does not stop the app, in a row of its own so none of it floats over the
 * canvas; with nothing to say the row has no height. Errors that stop rendering
 * are `GpuErrorOverlay`'s.
 */
export const Notices = memo(function Notices({
  webgl2Active,
  pipelineError,
  onDismissPipelineError,
  sourceNotice,
  onDismissSourceNotice,
  hidden,
}: Props) {
  useRenderCount('Notices');
  return (
    <div
      data-region="banner"
      className={`z-30 col-start-2 row-start-1 flex min-w-0 flex-col gap-1 px-2 empty:hidden [&>*:first-child]:mt-2 ${
        hidden ? 'max-sm:invisible' : ''
      }`}
    >
      {webgl2Active && (
        <div
          data-testid="webgl2-banner"
          role="status"
          aria-live="polite"
          className="rounded-md border-2 border-cyan-300 bg-cyan-950/95 px-3 py-1 text-center shadow-lg shadow-cyan-900/50 short:py-0"
        >
          <div className="font-mono text-sm font-bold tracking-wide text-cyan-50">WEBGL2 active</div>
          <div className="font-mono text-[10px] leading-tight text-cyan-100/90 short:hidden">
            Opt-in diagnostic renderer. WebGPU is not running this session.
          </div>
        </div>
      )}

      {pipelineError && (
        <div
          role="alert"
          data-testid="gpu-error"
          data-kind="pipeline"
          className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-md border border-red-500/50 bg-red-950/90 px-3 py-1.5 font-mono text-xs text-red-100 shadow-lg"
        >
          <span className="min-w-0 break-words">
            {pipelineError.message}
            <span className="block text-[11px] text-red-200/80">
              A shader failed to compile, so that view stays on the composite; the rest of the session is unaffected.
            </span>
          </span>
          {pipelineError.detail && (
            <details className="w-full text-[11px] text-red-200/80">
              <summary className="min-h-6 cursor-pointer">Compiler message</summary>
              <pre className="max-h-32 overflow-auto whitespace-pre-wrap break-words">{pipelineError.detail}</pre>
            </details>
          )}
          <button type="button" className={DISMISS} onClick={onDismissPipelineError}>
            Dismiss
          </button>
        </div>
      )}

      {sourceNotice && (
        <div
          role="alert"
          data-testid="source-notice"
          className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-md border border-red-500/50 bg-red-950/90 px-3 py-1.5 font-mono text-xs text-red-100 shadow-lg"
        >
          <span className="min-w-0 break-words">{sourceNotice}</span>
          <button type="button" className={DISMISS} onClick={onDismissSourceNotice}>
            Dismiss
          </button>
        </div>
      )}
    </div>
  );
});
