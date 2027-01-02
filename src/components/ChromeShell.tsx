import { memo, useCallback } from 'react';
import { sliderProps } from '../state/params';
import { ControlsToggle } from './ControlsToggle';
import { ImageStrip } from './ImageStrip';
import { KioskRemote } from './KioskRemote';
import { ShortcutsOverlay } from './ShortcutsOverlay';
import { MAIN_VIEW_MODES } from '../engine/viewModes';
import { useCollisionStats, useLiveLuminance, useRenderCpuTiming } from '../engine/telemetryStore';
import { useRenderCount } from '../debug/renderCounts';
import type { ChromeShellProps } from './AppUI.types';
import { VersionSelector } from './VersionSelector';

/**
 * The luminance readout and its slider. While a live source runs, the
 * renderer measures its frames once a second and that value — from the
 * telemetry store, so only this control re-renders — is what the frame uses.
 */
function AvgLuminanceControl({
  avgLuminance,
  setAvgLuminance,
}: {
  avgLuminance: number;
  setAvgLuminance: (value: number) => void;
}) {
  const live = useLiveLuminance();
  const shown = live ?? avgLuminance;
  return (
    <label className="flex items-center gap-2 text-xs text-amber-400 font-mono whitespace-nowrap">
      <span>
        Avg Lum{live !== null ? ' (live)' : ''}: <span className="tabular-nums text-amber-200">{shown}</span>
      </span>
      <input
        type="range"
        {...sliderProps('engine.avgLuminance')}
        value={shown}
        disabled={live !== null}
        onChange={(e) => setAvgLuminance(Number(e.target.value))}
        className="w-28 accent-amber-400"
      />
    </label>
  );
}

/**
 * Developer telemetry: CPU ms and the collision tallies. Mounted only while the
 * Perf HUD is switched on (Diagnostics → HUD), never by default (#270) — it is
 * a debugging readout, not something a visitor needs next to the image.
 *
 * It subscribes directly to the render-loop telemetry store so the 5x/sec CPU
 * timing + 1x/sec collision-stats updates only re-render this small badge, not
 * the rest of `ChromeShell` (see `engine/telemetryStore.ts`). Unmounted, it
 * subscribes to nothing.
 */
function TelemetryBadge() {
  const renderCpuTiming = useRenderCpuTiming();
  const collisionStats = useCollisionStats();

  return (
    <div data-testid="telemetry-badge" className="flex flex-wrap items-center gap-x-2 text-[10px] font-mono">
      <span className="text-emerald-300/80">
        CPU {renderCpuTiming.last.toFixed(2)} / {renderCpuTiming.avg.toFixed(2)} ms
      </span>
      <span className="text-cyan-300/80">
        2+ {collisionStats.twoOverlapPixels} | all {collisionStats.threeOverlapPixels}
      </span>
      <span className="text-cyan-200/70">Win {collisionStats.dominantLayerWins.join('/')}</span>
    </div>
  );
}

export const ChromeShell = memo(function ChromeShell({
  showChrome,
  showKioskRemote,
  avgLuminance,
  engineMode,
  wasmAvailable,
  performanceHudEnabled,
  imageList,
  localImageCount,
  currentImageIndex,
  referenceImage,
  isImageStripOpen,
  isPaused,
  kioskEnabled,
  kioskUiHidden,
  shortcutsOverlayVisible,
  kioskFullscreen,
  liveSource,
  selectSourceIndex,
  setIsPaused,
  toggleImageStrip,
  setMainViewMode,
  setReferenceImage,
  handleClearLocalLibrary,
  handleStartCamera,
  handleStartScreenShare,
  handleLoadVideoFile,
  handleStopLiveSource,
  setAvgLuminance,
  setShortcutsOverlayVisible,
  toggleKioskFullscreen,
  controlsCollapsed,
  onToggleControls,
}: ChromeShellProps) {
  useRenderCount('ChromeShell');

  // `ImageStrip` renders one row per corpus entry (thousands of them), so its
  // `memo()` has to hold. Inline arrows here would hand it fresh callbacks on
  // every render and make that memo miss every time.
  const handleSelectSource = useCallback((index: number) => {
    if (liveSource.active) handleStopLiveSource();
    selectSourceIndex(index);
    setMainViewMode(MAIN_VIEW_MODES.PROCESSED_COMPOSITE);
  }, [liveSource.active, handleStopLiveSource, selectSourceIndex, setMainViewMode]);

  const handleSelectReference = useCallback((index: number) => {
    setReferenceImage(imageList[index] ?? null);
  }, [imageList, setReferenceImage]);

  // Below `sm` an open panel is a drawer over everything: what is behind it is
  // hidden, not just covered, so it cannot be tabbed to or read out.
  const hiddenBehindDrawer = controlsCollapsed ? '' : 'max-sm:invisible';

  const startCamera = useCallback(() => { void handleStartCamera(); }, [handleStartCamera]);
  const startScreenShare = useCallback(() => { void handleStartScreenShare(); }, [handleStartScreenShare]);
  const loadVideoFile = useCallback((file: File) => { void handleLoadVideoFile(file); }, [handleLoadVideoFile]);
  return (
    <>
      {showChrome && (
        // Top bar: a row of its own above the stage, so nothing floats over the
        // canvas. It wraps on a narrow screen instead of overflowing.
        <div
          data-region="topbar"
          className={`z-40 col-start-2 row-start-2 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 p-2 ${hiddenBehindDrawer}`}
        >
          {controlsCollapsed && <ControlsToggle collapsed onToggle={onToggleControls} />}
          {imageList.length > 1 && (
            <nav
              aria-label="Image navigation"
              className="flex items-center gap-1 bg-black/40 backdrop-blur-md rounded px-2 py-0.5 border border-amber-500/20"
            >
              <button
                type="button"
                onClick={() => selectSourceIndex(Math.max(0, currentImageIndex - 1))}
                disabled={currentImageIndex === 0}
                aria-label="Previous image"
                className="text-amber-400 hover:text-amber-200 font-mono text-sm disabled:opacity-30 transition-colors"
              >◀</button>
              <span className="text-amber-300 font-mono text-xs tabular-nums select-none px-1" data-testid="corpus-position">
                {currentImageIndex + 1} / {imageList.length}
              </span>
              <button
                type="button"
                onClick={() => selectSourceIndex(Math.min(imageList.length - 1, currentImageIndex + 1))}
                disabled={currentImageIndex === imageList.length - 1}
                aria-label="Next image"
                className="text-amber-400 hover:text-amber-200 font-mono text-sm disabled:opacity-30 transition-colors"
              >▶</button>
              <button
                type="button"
                onClick={() => selectSourceIndex(Math.floor(Math.random() * imageList.length))}
                className="text-amber-400/60 hover:text-amber-300 font-mono text-xs transition-colors"
                aria-label="Random image"
                title="Random image"
              >⚄</button>
            </nav>
          )}
          <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-0.5 bg-black/40 backdrop-blur-md rounded px-2 py-0.5 border border-amber-500/30">
            <AvgLuminanceControl avgLuminance={avgLuminance} setAvgLuminance={setAvgLuminance} />
            <span className={`text-[10px] font-mono ${
              engineMode === 'wasm' && wasmAvailable
                ? 'text-cyan-400'
                : 'text-amber-500/60'
            }`}>
              {engineMode === 'wasm' && wasmAvailable ? '⚡ C++ WASM' : '🔷 TS'}
            </span>
            {performanceHudEnabled && <TelemetryBadge />}
            <VersionSelector />
          </div>
        </div>
      )}

      {showChrome && (
        // Bottom bar: pause + the source buttons. The corpus browser opens as a
        // drawer above it, so opening it never resizes the canvas.
        <div
          data-region="bottombar"
          className={`relative z-40 col-start-2 row-start-6 flex flex-wrap items-center justify-center gap-2 p-2 ${hiddenBehindDrawer}`}
        >
          <button
            type="button"
            onClick={() => setIsPaused(!isPaused)}
            className={`px-3 py-1 rounded-full font-mono text-xs transition-colors ${
              isPaused
                ? 'bg-amber-500 hover:bg-amber-400 text-black'
                : 'bg-gray-800 hover:bg-gray-700 text-amber-400 border border-amber-500/50'
            }`}
          >
            {isPaused ? '▶ Resume' : '⏸ Pause'}
          </button>
          <ImageStrip
            images={imageList}
            localCount={localImageCount}
            currentIndex={currentImageIndex}
            referenceUrl={referenceImage?.url ?? null}
            isOpen={isImageStripOpen}
            onToggleOpen={toggleImageStrip}
            onSelectSource={handleSelectSource}
            onSelectReference={handleSelectReference}
            onClearLibrary={handleClearLocalLibrary}
            liveSource={liveSource}
            onStartCamera={startCamera}
            onStartScreenShare={startScreenShare}
            onLoadVideoFile={loadVideoFile}
            onStopLiveSource={handleStopLiveSource}
          />
        </div>
      )}

      {showKioskRemote && (
        <KioskRemote
          currentIndex={currentImageIndex}
          imageCount={imageList.length}
          onPrevious={() => selectSourceIndex(Math.max(0, currentImageIndex - 1))}
          onNext={() => selectSourceIndex(Math.min(imageList.length - 1, currentImageIndex + 1))}
          onRandom={() => {
            if (imageList.length > 0) {
              selectSourceIndex(Math.floor(Math.random() * imageList.length));
            }
          }}
          onToggleFullscreen={() => { void toggleKioskFullscreen(); }}
          isFullscreen={kioskFullscreen}
        />
      )}

      {showKioskRemote && !kioskFullscreen && (
        <div className="absolute top-4 left-1/2 -translate-x-1/2 z-40 pointer-events-none text-amber-200/50 font-mono text-xs bg-black/30 px-3 py-1 rounded-full border border-amber-500/20">
          Click canvas or press F for fullscreen · ? for shortcuts · Esc restores panels
        </div>
      )}

      {shortcutsOverlayVisible && (
        <ShortcutsOverlay
          kioskEnabled={kioskEnabled}
          kioskUiHidden={kioskUiHidden}
          onClose={() => setShortcutsOverlayVisible(false)}
        />
      )}
    </>
  );
});
