import { memo, type ReactNode, type RefObject } from 'react';
import type { PreviewStripProps } from './AppUI.types';
import { STATIONARY_PREVIEW_SIZE } from '../engine/stationaryPreview';
import { useRenderCount } from '../debug/renderCounts';

/**
 * One thumbnail. The canvas's backing store is `STATIONARY_PREVIEW_SIZE` square,
 * the size the renderers draw the Separated and Tracer thumbnails at, so those
 * are blitted 1:1; CSS scales the canvas to the tile, which is square and as
 * wide as the strip allows (#270). `image-rendering` is left at its default:
 * `pixelated` made a tile drawn at 300 px and shown at 100 px shimmer.
 */
function PreviewTile({
  label,
  testId,
  canvasRef,
  hint,
  children,
}: {
  label: string;
  testId?: string;
  canvasRef: RefObject<HTMLCanvasElement | null>;
  /** Why the thumbnail is blank or stale right now, drawn over its corner. */
  hint?: string | null;
  children?: ReactNode;
}) {
  return (
    <figure
      aria-label={`${label} preview`}
      // In the bottom row a tile is as wide as its third of the stage (capped by
      // the window's height); in the side rail it is the CSS-variable size
      // `index.css` derives from the window's height.
      className="m-0 w-full max-w-[22dvh] min-w-0 overflow-hidden rounded border border-amber-500/30 bg-black/40 backdrop-blur-md rail:max-w-none rail:w-[var(--preview-tile)]"
    >
      <div className="relative">
        <canvas
          ref={canvasRef}
          data-testid={testId}
          width={STATIONARY_PREVIEW_SIZE}
          height={STATIONARY_PREVIEW_SIZE}
          className="block aspect-square w-full"
        />
        {hint && (
          <p
            data-testid="preview-hint"
            className="pointer-events-none absolute inset-x-1 top-1 m-0 rounded bg-black/70 px-1 py-0.5 text-center font-mono text-[10px] leading-tight text-amber-200/90"
          >
            {hint}
          </p>
        )}
      </div>
      <figcaption className="flex flex-wrap items-center justify-between gap-x-1 gap-y-1 px-1.5 py-1">
        <span className="text-xs text-amber-400 font-mono">{label}</span>
        {children}
      </figcaption>
    </figure>
  );
}

export const PreviewStrip = memo(function PreviewStrip({
  previewOriginalRef,
  previewSeparatedRef,
  previewTracerRef,
  tracerPreviewFrozen,
  setTracerPreviewFrozen,
  livePreviewEnabled,
  setLivePreviewEnabled,
  controlsCollapsed,
  thumbnailsNeedPause,
}: PreviewStripProps) {
  useRenderCount('PreviewStrip');
  const pauseHint = thumbnailsNeedPause ? 'Updates while paused' : null;
  return (
    // A row of three above the bottom bar in portrait or on a narrow screen; a
    // column in its own rail beside the stage in landscape. Never over the canvas.
    <section
      aria-label="Previews"
      data-region="previews"
      className={`z-30 col-start-2 row-start-4 grid grid-cols-3 items-start justify-items-center gap-2 px-2 pb-1 rail:col-start-3 rail:row-start-1 rail:row-span-5 rail:flex rail:flex-col rail:items-center rail:justify-center rail:p-2 ${
        controlsCollapsed ? '' : 'max-sm:invisible'
      }`}
    >
      <PreviewTile label="Original" canvasRef={previewOriginalRef} />
      <PreviewTile label="Separated" testId="preview-separated" canvasRef={previewSeparatedRef} hint={pauseHint} />
      <PreviewTile label="Tracer" canvasRef={previewTracerRef} hint={pauseHint}>
        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            onClick={() => setTracerPreviewFrozen(!tracerPreviewFrozen)}
            className={`whitespace-nowrap text-[10px] px-1.5 py-0.5 rounded transition-colors ${
              tracerPreviewFrozen
                ? 'bg-red-600 hover:bg-red-500 text-white'
                : 'bg-gray-700 hover:bg-gray-600 text-gray-300'
            }`}
            title={tracerPreviewFrozen ? 'Unfreeze thumbnail' : 'Freeze thumbnail'}
          >
            {tracerPreviewFrozen ? '⏸ Frozen' : 'Live'}
          </button>
          <button
            type="button"
            onClick={() => setLivePreviewEnabled(!livePreviewEnabled)}
            className={`whitespace-nowrap text-[10px] px-1.5 py-0.5 rounded transition-colors ${
              livePreviewEnabled
                ? 'bg-amber-700 hover:bg-amber-600 text-amber-100'
                : 'bg-zinc-800 hover:bg-zinc-700 text-zinc-300'
            }`}
            title={livePreviewEnabled ? 'Disable tracer thumbnail refresh' : 'Enable tracer thumbnail refresh'}
          >
            {livePreviewEnabled ? 'Preview On' : 'Preview Off'}
          </button>
        </div>
      </PreviewTile>
    </section>
  );
});
