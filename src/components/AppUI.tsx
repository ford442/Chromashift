import { useCallback, useRef, useState } from 'react';
import { NunifOverlay } from './NunifOverlay';
import { initialControlsCollapsed } from './chromeLayout';
import { MainViewport } from './MainViewport';
import { PreviewStrip } from './PreviewStrip';
import { LoadStatusNotice } from './LoadStatusNotice';
import { Notices } from './Notices';
import { GpuErrorOverlay } from './GpuErrorOverlay';
import { isFatalGpuError } from '../engine/gpu/gpuErrors';
import { ChromeShell } from './ChromeShell';
import { TimelinePanel } from './TimelinePanel';
import { useOverlayProps } from './useOverlayProps';
import { useRenderCount } from '../debug/renderCounts';
import { collectImageFilesFromDataTransfer, describeIgnoredFiles } from '../engine/library/fileDrop';
import type { AppUIProps } from './AppUI.types';

export function AppUI(props: AppUIProps) {
  useRenderCount('AppUI');
  const overlayProps = useOverlayProps(props);
  const {
    containerRef,
    mainViewportRef,
    mainCanvasRef,
    canvasARef,
    canvasBRef,
    canvasCRef,
    overlaySeparatedRef,
    previewOriginalRef,
    previewSeparatedRef,
    previewTracerRef,
    photoModeImage,
    isReferenceCompareMode,
    referenceImage,
    showCanvasMainView,
    isPaused,
    mainViewMode,
    showImageOverlay,
    overlayImageSource,
    overlayPhotoImage,
    overlayUsesSeparatedCanvas,
    referenceBlendMode,
    referenceOpacity,
    compareLayout,
    compareSwipePosition,
    compareSlotBLabel,
    quadLayerIndex,
    onQuadLayerCycle,
    tracerPreviewFrozen,
    setTracerPreviewFrozen,
    livePreviewEnabled,
    setLivePreviewEnabled,
    gpuError,
    onRetryGpu,
    onDismissGpuError,
    isGpuRetrying,
    avgLuminance,
    engineMode,
    wasmAvailable,
    performanceHudEnabled,
    imageList,
    localImageCount,
    currentImageIndex,
    isImageStripOpen,
    specificImageError,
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
    setSpecificImageError,
    handleDropFiles,
    rendererBackend,
    timeline,
    timelineLayerCount,
    timelineControls,
  } = props;

  const showChrome = !kioskEnabled || !kioskUiHidden;
  // A GPU error that stops rendering is a modal: the rest of the page is inert
  // behind it. A refused pipeline is a notice and the page stays usable (#270).
  const fatalGpuError = isFatalGpuError(gpuError) ? gpuError : null;
  const dismissSourceNotice = useCallback(() => setSpecificImageError(null), [setSpecificImageError]);
  const showKioskRemote = kioskEnabled && kioskUiHidden;

  const [isDragActive, setIsDragActive] = useState(false);
  const dragDepthRef = useRef(0);

  // The control panel's open state is owned here because the rest of the chrome
  // lays out around it (#270): the stage takes the space beside it, and the
  // toggle moves between the panel header and the top bar.
  const [controlsCollapsed, setControlsCollapsed] = useState(initialControlsCollapsed);
  const toggleControls = useCallback(() => {
    const toggleHadFocus = document.activeElement?.hasAttribute('data-controls-toggle') === true;
    setControlsCollapsed((collapsed) => !collapsed);
    // The toggle unmounts in one place and mounts in the other; keep keyboard
    // focus on it rather than dropping it to <body>.
    if (toggleHadFocus) {
      requestAnimationFrame(() => document.querySelector<HTMLElement>('[data-controls-toggle]')?.focus());
    }
  }, []);

  const handleDragOver = useCallback((e: React.DragEvent<HTMLDivElement>) => {
    if (!e.dataTransfer?.types.includes('Files')) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  }, []);

  const handleDragEnter = useCallback((e: React.DragEvent<HTMLDivElement>) => {
    if (!e.dataTransfer?.types.includes('Files')) return;
    e.preventDefault();
    dragDepthRef.current += 1;
    setIsDragActive(true);
  }, []);

  const handleDragLeave = useCallback((e: React.DragEvent<HTMLDivElement>) => {
    if (!e.dataTransfer?.types.includes('Files')) return;
    e.preventDefault();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) setIsDragActive(false);
  }, []);

  const handleDrop = useCallback((e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    dragDepthRef.current = 0;
    setIsDragActive(false);
    const dataTransfer = e.dataTransfer;
    if (!dataTransfer) return;
    void collectImageFilesFromDataTransfer(dataTransfer).then(({ images, ignored }) => {
      if (images.length > 0) void handleDropFiles(images);
      // Said, not dropped silently (#270).
      if (ignored > 0) setSpecificImageError(describeIgnoredFiles(ignored, images.length));
    });
  }, [handleDropFiles, setSpecificImageError]);

  return (
    <div
      ref={containerRef}
      // One grid lays the chrome out around the stage instead of floating it over
      // the canvas (#270): [panel | stage | preview rail] by [banner, top bar,
      // stage, preview row, bottom bar]. Empty tracks collapse, so with the chrome
      // hidden (kiosk) the stage is the whole window.
      className={`fixed inset-0 grid grid-cols-[auto_minmax(0,1fr)_auto] grid-rows-[auto_auto_minmax(0,1fr)_auto_auto_auto] bg-gradient-to-br from-gray-900 via-amber-950 to-black overflow-hidden ${
        kioskEnabled ? 'kiosk-mode' : ''
      }`}
      id="chromashift-container"
      onDragOver={showChrome ? handleDragOver : undefined}
      onDragEnter={showChrome ? handleDragEnter : undefined}
      onDragLeave={showChrome ? handleDragLeave : undefined}
      onDrop={showChrome ? handleDrop : undefined}
      onClick={() => {
        if (showKioskRemote && !kioskFullscreen) {
          void toggleKioskFullscreen();
        }
      }}
    >
      <div className="contents" inert={fatalGpuError !== null}>
        {showChrome && isDragActive && (
          <div className="absolute inset-0 z-[100] pointer-events-none flex items-center justify-center bg-black/60 border-4 border-dashed border-amber-400">
            <div className="text-amber-200 font-mono text-lg px-6 py-3 rounded-xl bg-black/70 border border-amber-400/50">
              Drop images or folders to add to your local library
            </div>
          </div>
        )}

        {/* DOM order is tab order, so it follows the page's reading order: the panel
            (left), the banner, the stage and top bar, the bottom bar, the previews. */}
        {showChrome && (
          <NunifOverlay {...overlayProps} collapsed={controlsCollapsed} onToggleCollapsed={toggleControls} />
        )}

        <Notices
          webgl2Active={rendererBackend === 'webgl'}
          pipelineError={gpuError !== null && !fatalGpuError ? gpuError : null}
          onDismissPipelineError={onDismissGpuError}
          sourceNotice={specificImageError}
          onDismissSourceNotice={dismissSourceNotice}
          hidden={!controlsCollapsed}
        />

        <div data-region="stage" className="relative col-start-2 row-start-3 min-h-0 min-w-0">
          <MainViewport
            mainViewportRef={mainViewportRef}
            mainCanvasRef={mainCanvasRef}
            canvasARef={canvasARef}
            canvasBRef={canvasBRef}
            canvasCRef={canvasCRef}
            overlaySeparatedRef={overlaySeparatedRef}
            photoModeImage={photoModeImage}
            isReferenceCompareMode={isReferenceCompareMode}
            referenceImage={referenceImage}
            showCanvasMainView={showCanvasMainView}
            isPaused={isPaused}
            mainViewMode={mainViewMode}
            showImageOverlay={showImageOverlay}
            overlayImageSource={overlayImageSource}
            overlayPhotoImage={overlayPhotoImage}
            overlayUsesSeparatedCanvas={overlayUsesSeparatedCanvas}
            referenceBlendMode={referenceBlendMode}
            referenceOpacity={referenceOpacity}
            compareLayout={compareLayout}
            compareSwipePosition={compareSwipePosition}
            compareSlotBLabel={compareSlotBLabel}
            quadLayerIndex={quadLayerIndex}
            onQuadLayerCycle={onQuadLayerCycle}
          />
          <LoadStatusNotice suppress={gpuError !== null} canTryAnother={imageList.length > 1} />
        </div>

        <ChromeShell
          showChrome={showChrome}
          showKioskRemote={showKioskRemote}
          avgLuminance={avgLuminance}
          engineMode={engineMode}
          wasmAvailable={wasmAvailable}
          performanceHudEnabled={performanceHudEnabled}
          imageList={imageList}
          localImageCount={localImageCount}
          currentImageIndex={currentImageIndex}
          referenceImage={referenceImage}
          isImageStripOpen={isImageStripOpen}
          isPaused={isPaused}
          kioskEnabled={kioskEnabled}
          kioskUiHidden={kioskUiHidden}
          shortcutsOverlayVisible={shortcutsOverlayVisible}
          kioskFullscreen={kioskFullscreen}
          liveSource={liveSource}
          selectSourceIndex={selectSourceIndex}
          setIsPaused={setIsPaused}
          toggleImageStrip={toggleImageStrip}
          setMainViewMode={setMainViewMode}
          setReferenceImage={setReferenceImage}
          handleClearLocalLibrary={handleClearLocalLibrary}
          handleStartCamera={handleStartCamera}
          handleStartScreenShare={handleStartScreenShare}
          handleLoadVideoFile={handleLoadVideoFile}
          handleStopLiveSource={handleStopLiveSource}
          setAvgLuminance={setAvgLuminance}
          setShortcutsOverlayVisible={setShortcutsOverlayVisible}
          toggleKioskFullscreen={toggleKioskFullscreen}
          controlsCollapsed={controlsCollapsed}
          onToggleControls={toggleControls}
        />

        {showChrome && (
          <TimelinePanel
            timeline={timeline}
            layerCount={timelineLayerCount}
            controls={timelineControls}
            hiddenBehindDrawer={!controlsCollapsed}
          />
        )}

        {showChrome && compareLayout !== 'quad' && (
          <PreviewStrip
            previewOriginalRef={previewOriginalRef}
            previewSeparatedRef={previewSeparatedRef}
            previewTracerRef={previewTracerRef}
            tracerPreviewFrozen={tracerPreviewFrozen}
            setTracerPreviewFrozen={setTracerPreviewFrozen}
            livePreviewEnabled={livePreviewEnabled}
            setLivePreviewEnabled={setLivePreviewEnabled}
            controlsCollapsed={controlsCollapsed}
            thumbnailsNeedPause={rendererBackend === 'webgl' && !isPaused}
          />
        )}

      </div>

      {fatalGpuError && (
        <GpuErrorOverlay error={fatalGpuError} onRetryGpu={onRetryGpu} isGpuRetrying={isGpuRetrying} />
      )}
    </div>
  );
}
