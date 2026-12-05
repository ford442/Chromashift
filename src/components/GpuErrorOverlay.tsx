import { memo, useEffect, useRef } from 'react';
import { isFatalGpuDeviceRequestError, type GpuRuntimeError } from '../engine/gpu/gpuErrors';
import { openWebGlDiagnosticSession, readRequestedBackend } from '../engine/rendererMode';

function guidanceFor(error: GpuRuntimeError): string {
  if (error.kind === 'device-lost') {
    return 'The GPU process may have restarted. Try Retry GPU, or reload the page.';
  }
  if (isFatalGpuDeviceRequestError(error.detail ?? error.message)) {
    return 'The GPU could not create a command queue (out of memory). Do not retry WebGPU on this session — open a WebGL diagnostic session, close other GPU apps, or reload later.';
  }
  return 'WebGPU is required for the default session. Update or switch to a browser with working WebGPU, or check chrome://gpu (edge://gpu) for a blocked adapter.';
}

const BUTTON =
  'min-h-8 px-3 py-1.5 rounded border text-xs font-mono focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-400';

interface Props {
  error: GpuRuntimeError;
  onRetryGpu: () => void;
  isGpuRetrying: boolean;
}

/**
 * The full-window message for a GPU error that stops rendering: no WebGPU
 * adapter, a lost device or context, a failed boot (#270).
 *
 * A modal dialog. `AppUI` makes everything behind it `inert`, so the control
 * panel and the bars cannot be reached while it shows (they used to sit above
 * the backdrop, and the panel stayed usable on a page that could not render),
 * and focus moves into the dialog when it opens.
 */
export const GpuErrorOverlay = memo(function GpuErrorOverlay({ error, onRetryGpu, isGpuRetrying }: Props) {
  const dialogRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    dialogRef.current?.focus();
  }, []);

  return (
    <div
      // Above the control panel (z-50) and every other layer.
      className="absolute inset-0 z-[90] flex items-center justify-center overflow-y-auto bg-black/80 p-4 backdrop-blur-sm"
    >
      <div
        ref={dialogRef}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="gpu-error-title"
        aria-describedby="gpu-error-guidance"
        tabIndex={-1}
        data-testid="gpu-error"
        data-kind={error.kind}
        className="max-h-full max-w-md overflow-y-auto rounded-lg border border-red-500/50 bg-gray-900/90 p-6 text-center shadow-2xl shadow-red-900/20 backdrop-blur-md focus:outline-none"
      >
        <p id="gpu-error-title" className="font-mono text-sm text-red-400">{error.message}</p>
        {error.detail && (
          <p className="mt-2 whitespace-pre-wrap break-words font-mono text-xs text-red-300/80">{error.detail}</p>
        )}
        <p id="gpu-error-guidance" className="mt-3 text-xs text-amber-200/70">{guidanceFor(error)}</p>
        <p className="mt-2 font-mono text-[11px] text-slate-400/70">
          Automatic WebGL fallback is off. Open a new diagnostic session if you need WebGL2 / XR / screenshots.
        </p>
        <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
          {error.recoverable && (
            <button
              type="button"
              className={`${BUTTON} border-emerald-400/40 bg-emerald-500/20 text-emerald-100 hover:bg-emerald-500/30 disabled:cursor-not-allowed disabled:opacity-50`}
              onClick={onRetryGpu}
              disabled={isGpuRetrying}
            >
              {isGpuRetrying ? 'Retrying…' : 'Retry GPU'}
            </button>
          )}
          {readRequestedBackend() !== 'webgl' && (
            <button
              type="button"
              className={`${BUTTON} border-cyan-400/40 bg-cyan-500/20 text-cyan-100 hover:bg-cyan-500/30`}
              onClick={() => openWebGlDiagnosticSession()}
            >
              Open WebGL diagnostic session
            </button>
          )}
          <button
            type="button"
            className={`${BUTTON} border-amber-400/40 bg-amber-500/20 text-amber-100 hover:bg-amber-500/30`}
            onClick={() => window.location.reload()}
          >
            Reload page
          </button>
        </div>
      </div>
    </div>
  );
});
