import type { MotionMode } from '../engine/motionModes';
import type { ColorProfileControls } from '../hooks/useColorProfiles';
import type { RefObject } from 'react';
import type { ChromashiftRefs } from '../hooks/useChromashiftStore';
import type { ImageEntry } from '../engine/library/imageEntry';
import type { GpuRuntimeError } from '../engine/gpu/gpuErrors';
import type { RendererBackend } from '../engine/types/RendererContracts';
import type { CompareLayoutMode } from '../engine/compareViews';
import type { MainViewMode } from '../engine/viewModes';
import type { ExportPassMode } from '../engine/types/RendererContracts';
import type { VideoCodecSupport } from '../engine/videoExport/videoCodecs';
import type { BuiltinPreset } from '../state/presetGallery';
import type { StoredPreset } from '../state/presetLibrary';
import type { LiveSourceState, VideoExportSettings } from '../state/types';
import type { VideoExportContainer, VideoExportQuality } from '../engine/videoExport/videoCodecs';
import type { AudioLevelSnapshot, MidiBinding } from '../engine/reactive/types';
import type { ParamPath } from '../state/params';
import type {
  EngineMode,
  LayerIndex,
  OverlayImageSource,
  ReferenceBlendMode,
} from './overlay/types';

export interface AppUiHandlerBundle {
  retryGpuBootstrap: () => Promise<void>;
  isGpuRetrying: boolean;
  selectSourceIndex: (index: number) => void;
  handleAngleChange: (layer: LayerIndex, angle: number) => void;
  handleExtensionChange: (layer: LayerIndex, extension: number) => void;
  handleReset: () => void;
  handleLoadSpecificImage: (url: string, label?: string) => Promise<void>;
  handleLoadFile: (file: File) => void;
  handleLoadReferenceImage: (url: string, label?: string) => void;
  handleLoadReferenceFile: (file: File) => void;
  handleDropFiles: (files: File[]) => Promise<void>;
  handleClearLocalLibrary: () => Promise<void>;
  handleStartCamera: () => Promise<void>;
  handleStartScreenShare: () => Promise<void>;
  handleLoadVideoFile: (file: File) => Promise<void>;
  handleStopLiveSource: () => void;
  swapSourceAndReference: () => void;
  handleFreezeInspect: () => void;
  handleUpscaleSource: () => Promise<void>;
  handleUpscaleOutput: () => Promise<void>;
  handleExportTracer: () => Promise<void>;
  handleExportStill: () => Promise<void>;
  exportingVideo: boolean;
  videoExportProgress: number;
  videoExportSettings: VideoExportSettings;
  codecSupport: VideoCodecSupport;
  handleExportVideo: () => Promise<void>;
  handleCancelVideoExport: () => void;
  onVideoExportDurationChange: (seconds: number) => void;
  onVideoExportFpsChange: (fps: number) => void;
  onVideoExportScaleChange: (scale: number) => void;
  onVideoExportIncludeTracersChange: (include: boolean) => void;
  onVideoExportPassModeChange: (mode: ExportPassMode) => void;
  onVideoExportFilenameChange: (filename: string) => void;
  onVideoExportUsePresetAnglesChange: (usePreset: boolean) => void;
  onVideoExportContainerChange: (container: VideoExportContainer) => void;
  onVideoExportQualityChange: (quality: VideoExportQuality) => void;
  builtinPresets: readonly BuiltinPreset[];
  savedPresets: StoredPreset[];
  presetStatus: string | null;
  activePresetId: string | null;
  presetError: string | null;
  handleSavePreset: (name: string) => void;
  handleLoadPreset: (name: string) => void;
  handleDeletePreset: (name: string) => void;
  handleApplyBuiltinPreset: (id: string) => void;
  handleCompareWithBuiltin: (id: string) => void;
  handleCompareWithSaved: (name: string) => void;
  handleCopyPresetUrl: () => void;
  handleExportPresetFile: () => void;
  handleImportPresetFile: (file: File) => void;
  /** Colour-profile selection / library controls (docs/COLOR_PROFILES.md). */
  colorProfiles: ColorProfileControls;
}

export interface KioskControls {
  isFullscreen: boolean;
  toggleFullscreen: () => Promise<void>;
}

export interface AppUIRefsProps {
  containerRef: RefObject<HTMLDivElement | null>;
  mainViewportRef: RefObject<HTMLDivElement | null>;
  mainCanvasRef: RefObject<HTMLCanvasElement | null>;
  canvasARef: RefObject<HTMLCanvasElement | null>;
  canvasBRef: RefObject<HTMLCanvasElement | null>;
  canvasCRef: RefObject<HTMLCanvasElement | null>;
  previewOriginalRef: RefObject<HTMLCanvasElement | null>;
  previewSeparatedRef: RefObject<HTMLCanvasElement | null>;
  overlaySeparatedRef: RefObject<HTMLCanvasElement | null>;
  previewTracerRef: RefObject<HTMLCanvasElement | null>;
  renderHostRef: ChromashiftRefs['renderHostRef'];
}

export interface AppUIMainViewportProps {
  photoModeImage: ImageEntry | null;
  isReferenceCompareMode: boolean;
  referenceImage: ImageEntry | null;
  showCanvasMainView: boolean;
  isPaused: boolean;
  mainViewMode: MainViewMode;
  showImageOverlay: boolean;
  overlayImageSource: OverlayImageSource;
  overlayPhotoImage: ImageEntry | null;
  overlayUsesSeparatedCanvas: boolean;
  referenceBlendMode: ReferenceBlendMode;
  referenceOpacity: number;
  compareLayout: CompareLayoutMode;
  compareSwipePosition: number;
  compareSlotBLabel: string;
  quadLayerIndex: import('../engine/compareViews').QuadLayerIndex;
  onQuadLayerCycle: () => void;
}

export interface AppUIPreviewStripProps {
  tracerPreviewFrozen: boolean;
  setTracerPreviewFrozen: (frozen: boolean) => void;
  livePreviewEnabled: boolean;
  setLivePreviewEnabled: (enabled: boolean) => void;
}

export interface AppUIChromeProps {
  gpuError: GpuRuntimeError | null;
  onRetryGpu: () => void;
  /** Close a non-fatal error (a refused pipeline); the session kept drawing. */
  onDismissGpuError: () => void;
  isGpuRetrying: boolean;
  avgLuminance: number;
  engineMode: EngineMode;
  wasmAvailable: boolean;
  performanceHudEnabled: boolean;
  imageList: ImageEntry[];
  /** Derived in the reducer so the strip never scans `imageList` per render. */
  localImageCount: number;
  currentImageIndex: number;
  referenceImage: ImageEntry | null;
  isImageStripOpen: boolean;
  isPaused: boolean;
  specificImageError: string | null;
  kioskEnabled: boolean;
  kioskUiHidden: boolean;
  shortcutsOverlayVisible: boolean;
  kioskFullscreen: boolean;
  liveSource: LiveSourceState;
  selectSourceIndex: (index: number) => void;
  setIsPaused: (paused: boolean) => void;
  toggleImageStrip: () => void;
  setMainViewMode: (mode: MainViewMode) => void;
  setReferenceImage: (img: ImageEntry | null) => void;
  handleClearLocalLibrary: () => Promise<void>;
  handleStartCamera: () => Promise<void>;
  handleStartScreenShare: () => Promise<void>;
  handleLoadVideoFile: (file: File) => Promise<void>;
  handleStopLiveSource: () => void;
  setAvgLuminance: (value: number) => void;
  setShortcutsOverlayVisible: (visible: boolean) => void;
  toggleKioskFullscreen: () => Promise<void>;
  setSpecificImageError: (error: string | null) => void;
}

export interface AppUIControlProps {
  rendererBackend: RendererBackend;
  rendererFallbackReason: string | null;
  webglDebugMode: number;
  setWebglDebugMode: (mode: number) => void;
  isAutoPlayActive: boolean;
  setIsAutoPlayActive: (active: boolean) => void;
  handleLoadFile: (file: File) => void;
  handleLoadSpecificImage: (url: string, label?: string) => Promise<void>;
  handleLoadReferenceFile: (file: File) => void;
  handleLoadReferenceImage: (url: string, label?: string) => void;
  handleDropFiles: (files: File[]) => Promise<void>;
  swapSourceAndReference: () => void;
  setReferenceBlendMode: (mode: ReferenceBlendMode) => void;
  setOverlayImageSource: (source: OverlayImageSource) => void;
  setReferenceOpacity: (opacity: number) => void;
  handleFreezeInspect: () => void;
  tracerInspectZoom: number;
  setTracerInspectZoom: (zoom: number) => void;
  tracerInspectHeatmap: boolean;
  setTracerInspectHeatmap: (enabled: boolean) => void;
  tracerInspectExposure: number;
  setTracerInspectExposure: (exposure: number) => void;
  tracerInspectTonemap: boolean;
  setTracerInspectTonemap: (enabled: boolean) => void;
  tracerInspectShowLayers: boolean;
  setTracerInspectShowLayers: (enabled: boolean) => void;
  handleResetInspectView: () => void;
  exportingTracer: boolean;
  handleExportTracer: () => Promise<void>;
  handleExportStill: () => Promise<void>;
  exportingVideo: boolean;
  videoExportProgress: number;
  videoExportSettings: VideoExportSettings;
  codecSupport: VideoCodecSupport;
  handleExportVideo: () => Promise<void>;
  handleCancelVideoExport: () => void;
  onVideoExportDurationChange: (seconds: number) => void;
  onVideoExportFpsChange: (fps: number) => void;
  onVideoExportScaleChange: (scale: number) => void;
  onVideoExportIncludeTracersChange: (include: boolean) => void;
  onVideoExportPassModeChange: (mode: ExportPassMode) => void;
  onVideoExportFilenameChange: (filename: string) => void;
  onVideoExportUsePresetAnglesChange: (usePreset: boolean) => void;
  onVideoExportContainerChange: (container: VideoExportContainer) => void;
  onVideoExportQualityChange: (quality: VideoExportQuality) => void;
  builtinPresets: readonly BuiltinPreset[];
  savedPresets: StoredPreset[];
  presetStatus: string | null;
  activePresetId: string | null;
  presetError: string | null;
  handleSavePreset: (name: string) => void;
  handleLoadPreset: (name: string) => void;
  handleDeletePreset: (name: string) => void;
  handleApplyBuiltinPreset: (id: string) => void;
  handleCopyPresetUrl: () => void;
  handleExportPresetFile: () => void;
  handleImportPresetFile: (file: File) => void;
  colorProfiles: ColorProfileControls;
  compareLayout: CompareLayoutMode;
  compareSyncPlay: boolean;
  compareDualAvailable: boolean;
  comparePerformanceNote: string | null;
  onCompareLayoutChange: (layout: CompareLayoutMode) => void;
  onCompareSyncPlayToggle: (sync: boolean) => void;
  onCompareSwipePositionChange: (position: number) => void;
  onCompareWithBuiltin: (id: string) => void;
  onCompareWithSaved: (name: string) => void;
  handleAngleChange: (layer: LayerIndex, angle: number) => void;
  layerCount: number;
  setLayerCount: (count: number) => void;
  layerExtensions: number[];
  handleExtensionChange: (layer: LayerIndex, extension: number) => void;
  frameRate: number;
  setFrameRate: (fps: number) => void;
  layerOpacity: number;
  setLayerOpacity: (opacity: number) => void;
  layerOpacities: number[];
  setLayerOpacities: (opacities: number[]) => void;
  layerScale: number;
  setLayerScale: (scale: number) => void;
  tracerScale: number;
  setTracerScale: (scale: number) => void;
  tracerAboveIntensity: number;
  setTracerAboveIntensity: (value: number) => void;
  tracerBelowIntensity: number;
  setTracerBelowIntensity: (value: number) => void;
  tracerAboveDuration: number;
  setTracerAboveDuration: (value: number) => void;
  tracerBelowDuration: number;
  setTracerBelowDuration: (value: number) => void;
  tracerMode: number;
  setTracerMode: (mode: number) => void;
  motionMode: MotionMode;
  setMotionMode: (mode: MotionMode) => void;
  motionGain: number;
  setMotionGain: (value: number) => void;
  motionDecayBias: number;
  setMotionDecayBias: (value: number) => void;
  motionThreshold: number;
  setMotionThreshold: (value: number) => void;
  layerBlendMode: number;
  setLayerBlendMode: (mode: number) => void;
  tracerBlendMode: number;
  setTracerBlendMode: (mode: number) => void;
  outputMode: number;
  setOutputMode: (mode: number) => void;
  diagnosticsMode: boolean;
  setDiagnosticsMode: (enabled: boolean) => void;
  diagnosticsOpacity: number;
  setDiagnosticsOpacity: (opacity: number) => void;
  stampBoost: number;
  setStampBoost: (value: number) => void;
  peakCollisionsOnly: boolean;
  setPeakCollisionsOnly: (enabled: boolean) => void;
  performanceAutoDegrade: boolean;
  setPerformanceHudEnabled: (enabled: boolean) => void;
  setPerformanceAutoDegrade: (enabled: boolean) => void;
  applyPerformanceDegrade: () => void;
  colorMode: number;
  setColorMode: (mode: number) => void;
  sobelEnabled: boolean;
  setSobelEnabled: (enabled: boolean) => void;
  softCropEnabled: boolean;
  setSoftCropEnabled: (enabled: boolean) => void;
  viewportQuarterZoom: boolean;
  setViewportQuarterZoom: (enabled: boolean) => void;
  viewportHalfOverlay: boolean;
  setViewportHalfOverlay: (enabled: boolean) => void;
  squareCanvas: boolean;
  setSquareCanvas: (enabled: boolean) => void;
  antialiasEnabled: boolean;
  setAntialiasEnabled: (enabled: boolean) => void;
  displayColorSpace: import('../engine/gpu/gpuOptions').DisplayColorSpace;
  setDisplayColorSpace: (space: import('../engine/gpu/gpuOptions').DisplayColorSpace) => void;
  canvasHdr: boolean;
  setCanvasHdr: (enabled: boolean) => void;
  handleReset: () => void;
  imageChangeInterval: number;
  setImageChangeInterval: (seconds: number) => void;
  upscaleModel: string;
  setUpscaleModel: (model: string) => void;
  handleUpscaleSource: () => Promise<void>;
  handleUpscaleOutput: () => Promise<void>;
  upscaleBusy: boolean;
  upscaleProgress: number;
  upscaleInfo: string;
  upscaleError: string;
  engineMode: EngineMode;
  setEngineMode: (mode: EngineMode) => void;
  wasmAvailable: boolean;
  xrAvailable: boolean;
  xrReason: string | null;
  xrImmersive: boolean;
  xrBusy: boolean;
  xrError: string | null;
  xrEnterAllowed: boolean;
  onEnterXr: () => void;
  onExitXr: () => void;
  isViewingTracer: boolean;
  currentImage: ImageEntry | null;
  isWasmReady: () => boolean;
  kioskEnabled: boolean;
  reactiveEnabled: boolean;
  audioEnabled: boolean;
  midiEnabled: boolean;
  micActive: boolean;
  micError: string | null;
  midiAvailable: boolean;
  midiError: string | null;
  midiLearnTarget: ParamPath | null;
  midiBindings: MidiBinding[];
  audioLevels: AudioLevelSnapshot;
  audioSensitivity: number;
  onReactiveEnabledChange: (enabled: boolean) => void;
  onAudioEnabledChange: (enabled: boolean) => void;
  onMidiEnabledChange: (enabled: boolean) => void;
  onAudioSensitivityChange: (value: number) => void;
  onStartMicDemo: () => void;
  onMidiLearnTargetChange: (target: ParamPath | null) => void;
  onRemoveMidiBinding: (param: ParamPath) => void;
}

/** The timeline panel under the stage (`TimelinePanel.tsx`). */
export interface AppUITimelineProps {
  timeline: import('../state/types').TimelineSlice;
  timelineLayerCount: number;
  timelineControls: import('./TimelinePanel').TimelineControls;
}

export type AppUIProps =
  AppUIRefsProps &
  AppUIMainViewportProps &
  AppUIPreviewStripProps &
  AppUIChromeProps &
  AppUIControlProps &
  AppUITimelineProps;

export type MainViewportProps = Pick<
  AppUIRefsProps,
  'mainViewportRef' | 'mainCanvasRef' | 'canvasARef' | 'canvasBRef' | 'canvasCRef' | 'overlaySeparatedRef'
> &
  Pick<
    AppUIMainViewportProps,
    | 'photoModeImage'
    | 'isReferenceCompareMode'
    | 'referenceImage'
    | 'showCanvasMainView'
    | 'isPaused'
    | 'mainViewMode'
    | 'showImageOverlay'
    | 'overlayImageSource'
    | 'overlayPhotoImage'
    | 'overlayUsesSeparatedCanvas'
    | 'referenceBlendMode'
    | 'referenceOpacity'
    | 'compareLayout'
    | 'compareSwipePosition'
    | 'compareSlotBLabel'
    | 'quadLayerIndex'
    | 'onQuadLayerCycle'
  >;

/**
 * Layout state `AppUI` owns itself (not part of the store-derived `AppUIProps`):
 * whether the control panel is collapsed. Below `sm` an open panel is a drawer
 * over the whole screen, so the chrome behind it is hidden while it is open.
 */
export interface ChromeLayoutProps {
  controlsCollapsed: boolean;
}

/** Layout/status state `AppUI` derives for the preview strip. */
export interface PreviewStripStatusProps {
  /**
   * The WebGL diagnostic backend refreshes the Separated and Tracer thumbnails
   * only while paused (reading pixels back while it draws drains the context),
   * so while it plays they are blank or stale — the tiles say so.
   */
  thumbnailsNeedPause: boolean;
}

export type PreviewStripProps = Pick<
  AppUIRefsProps,
  'previewOriginalRef' | 'previewSeparatedRef' | 'previewTracerRef'
> &
  Pick<
    AppUIPreviewStripProps,
    'tracerPreviewFrozen' | 'setTracerPreviewFrozen' | 'livePreviewEnabled' | 'setLivePreviewEnabled'
  > &
  ChromeLayoutProps &
  PreviewStripStatusProps;

/** What `Notices` and `GpuErrorOverlay` show — the rest of the chrome props go to `ChromeShell`. */
type NoticeChromeKeys =
  | 'gpuError'
  | 'onRetryGpu'
  | 'onDismissGpuError'
  | 'isGpuRetrying'
  | 'specificImageError'
  | 'setSpecificImageError';

export type ChromeShellProps = Omit<AppUIChromeProps, NoticeChromeKeys> &
  ChromeLayoutProps & {
    showChrome: boolean;
    showKioskRemote: boolean;
    onToggleControls: () => void;
  };
