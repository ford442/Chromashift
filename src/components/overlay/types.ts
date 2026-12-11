import type { MotionMode } from '../../engine/motionModes';
import type { ColorProfileControls } from '../../hooks/useColorProfiles';
import type { ExportPanelProps } from './ExportPanel';
import type { PresetsPanelProps } from './PresetsPanel';
import type { RendererBackend } from '../../engine/types/RendererContracts';

export type ReferenceBlendMode = 'hidden' | 'overlay' | 'split' | 'checker' | 'difference' | 'edge';
// Defined in the engine (it must not import UI); re-exported so panels keep their import sites.
import type { OverlayImageSource } from '../../engine/library/overlayImageSource';
import type { EngineMode } from '../../engine/rendererMode';
export type { OverlayImageSource, EngineMode };
/**
 * Index of a band layer, `0 … layers.count - 1`.
 *
 * A plain number rather than a `0 | 1 | 2` union: the panel renders as many
 * rows as the session has layers, and the reducer — not the type — is what
 * rejects an index outside the current count.
 */
export type LayerIndex = number;

export type OverlaySectionId =
  | 'renderer'
  | 'layers'
  | 'tracer'
  | 'reactive'
  | 'upscale'
  | 'diagnostics'
  | 'export'
  | 'viewport'
  | 'presets';

export interface PlayPanelProps {
  isAutoPlayActive: boolean;
  onAutoPlayToggle: (active: boolean) => void;
  onReset: () => void;
  imageChangeInterval: number;
  onImageChangeIntervalChange: (seconds: number) => void;
  isImageStripOpen: boolean;
  onToggleImageStrip: () => void;
  onLoadSpecificImage: (url: string) => Promise<void>;
  onLoadFile: (file: File) => void;
  referenceImageLabel: string | null;
  onLoadReferenceImage: (url: string) => void;
  onLoadReferenceFile: (file: File) => void;
}

export interface RendererPanelProps {
  rendererBackend: RendererBackend;
  rendererFallbackReason: string | null;
  webglDebugMode: number;
  onRendererBackendChange: (backend: RendererBackend) => void;
  onWebglDebugModeChange: (mode: number) => void;
  engineMode: EngineMode;
  wasmAvailable: boolean;
  onEngineModeChange: (mode: EngineMode) => void;
  xrAvailable: boolean;
  xrReason: string | null;
  xrImmersive: boolean;
  xrBusy: boolean;
  xrError: string | null;
  xrEnterAllowed: boolean;
  kioskEnabled: boolean;
  onEnterXr: () => void;
  onExitXr: () => void;
}

export interface LayerPanelProps {
  /** Band layers in this session, 1–`MAX_LAYER_COUNT`. Every array below is this long. */
  layerCount: number;
  onLayerCountChange: (count: number) => void;
  layerExtensions: number[];
  frameRate: number;
  layerOpacity: number;
  layerOpacities: number[];
  layerScale: number;
  tracerScale: number;
  colorMode: number;
  sobelEnabled: boolean;
  softCropEnabled: boolean;
  onAngleChange: (layer: LayerIndex, angle: number) => void;
  onExtensionChange: (layer: LayerIndex, extension: number) => void;
  onFrameRateChange: (fps: number) => void;
  onLayerOpacityChange: (opacity: number) => void;
  onLayerOpacityPerLayerChange: (layer: LayerIndex, opacity: number) => void;
  onLayerScaleChange: (value: number) => void;
  onTracerScaleChange: (value: number) => void;
  onColorModeChange: (value: number) => void;
  onSobelEnabledToggle: (value: boolean) => void;
  onSoftCropEnabledToggle: (value: boolean) => void;
  colorProfiles: ColorProfileControls;
}

export interface TracerPanelProps {
  tracerAboveIntensity: number;
  tracerBelowIntensity: number;
  tracerAboveDuration: number;
  tracerBelowDuration: number;
  tracerMode: number;
  /** Temporal tracer term — see `engine/motionModes.ts`. */
  motionMode: MotionMode;
  motionGain: number;
  motionDecayBias: number;
  motionThreshold: number;
  outputMode: number;
  layerBlendMode: number;
  tracerBlendMode: number;
  isViewingTracer: boolean;
  mainViewMode: number;
  currentImageLabel: string | null;
  referenceImageLabel: string | null;
  referenceBlendMode: ReferenceBlendMode;
  overlayImageSource: OverlayImageSource;
  referenceOpacity: number;
  isImageStripOpen: boolean;
  onTracerAboveIntensityChange: (value: number) => void;
  onTracerBelowIntensityChange: (value: number) => void;
  onTracerAboveDurationChange: (value: number) => void;
  onTracerBelowDurationChange: (value: number) => void;
  onTracerModeChange: (value: number) => void;
  onMotionModeChange: (value: MotionMode) => void;
  onMotionGainChange: (value: number) => void;
  onMotionDecayBiasChange: (value: number) => void;
  onMotionThresholdChange: (value: number) => void;
  onOutputModeChange: (value: number) => void;
  onLayerBlendModeChange: (value: number) => void;
  onTracerBlendModeChange: (value: number) => void;
  onTracerViewToggle: (value: boolean) => void;
  onMainViewModeChange: (value: number) => void;
  onReferenceBlendModeChange: (value: ReferenceBlendMode) => void;
  onOverlayImageSourceChange: (value: OverlayImageSource) => void;
  onReferenceOpacityChange: (value: number) => void;
  onSwapSourceReference: () => void;
  onToggleImageStrip: () => void;
}

export interface DiagnosticsPanelProps {
  diagnosticsMode: boolean;
  diagnosticsOpacity: number;
  stampBoost: number;
  peakCollisionsOnly: boolean;
  isPaused: boolean;
  mainViewMode: number;
  exportingTracer: boolean;
  tracerInspectHeatmap: boolean;
  tracerInspectZoom: number;
  tracerInspectExposure: number;
  tracerInspectTonemap: boolean;
  tracerInspectShowLayers: boolean;
  performanceHudEnabled: boolean;
  performanceAutoDegrade: boolean;
  frameRate: number;
  rendererBackend: RendererBackend;
  onDiagnosticsModeChange: (value: boolean) => void;
  onDiagnosticsOpacityChange: (value: number) => void;
  onStampBoostChange: (value: number) => void;
  onPeakCollisionsOnlyChange: (value: boolean) => void;
  onPerformanceHudToggle: (value: boolean) => void;
  onPerformanceAutoDegradeToggle: (value: boolean) => void;
  onApplyPerformanceDegrade: () => void;
  onFreezeInspect: () => void;
  onExportTracer: () => Promise<void>;
  /** PNG of the composite, tagged with the presentation space applied. */
  onExportStill: () => Promise<void>;
  onTracerInspectHeatmapToggle: (value: boolean) => void;
  onTracerInspectZoomChange: (value: number) => void;
  onTracerInspectExposureChange: (value: number) => void;
  onTracerInspectTonemapToggle: (value: boolean) => void;
  onTracerInspectShowLayersToggle: (value: boolean) => void;
  onResetInspectView: () => void;
}

export interface UpscalePanelProps {
  upscaleModel: string;
  upscaleBusy: boolean;
  upscaleProgress: number;
  upscaleInfo: string;
  upscaleError: string;
  onUpscaleModelChange: (value: string) => void;
  onUpscaleSource: () => Promise<void>;
  onUpscaleOutput: () => Promise<void>;
}

export interface ViewportPanelProps {
  squareCanvas: boolean;
  antialiasEnabled: boolean;
  displayColorSpace: import('../../engine/gpu/gpuOptions').DisplayColorSpace;
  canvasHdr: boolean;
  viewportQuarterZoom: boolean;
  viewportHalfOverlay: boolean;
  isViewingTracer: boolean;
  mainViewMode: number;
  onSquareCanvasToggle: (value: boolean) => void;
  onAntialiasToggle: (value: boolean) => void;
  onDisplayColorSpaceChange: (space: import('../../engine/gpu/gpuOptions').DisplayColorSpace) => void;
  onCanvasHdrToggle: (enabled: boolean) => void;
  onViewportQuarterZoomToggle: (value: boolean) => void;
  onViewportHalfOverlayToggle: (value: boolean) => void;
  compareLayout: import('../../engine/compareViews').CompareLayoutMode;
  compareSyncPlay: boolean;
  /** False when the WebGPU backend is unavailable or kiosk mode is on. */
  compareDualAvailable: boolean;
  comparePerformanceNote: string | null;
  onCompareLayoutChange: (layout: import('../../engine/compareViews').CompareLayoutMode) => void;
  onCompareSyncPlayToggle: (value: boolean) => void;
}

export interface ReactivePanelProps {
  reactiveEnabled: boolean;
  audioEnabled: boolean;
  midiEnabled: boolean;
  micActive: boolean;
  micError: string | null;
  midiAvailable: boolean;
  midiError: string | null;
  midiLearnTarget: import('../../state/params').ParamPath | null;
  midiBindings: import('../../engine/reactive/types').MidiBinding[];
  audioLevels: import('../../engine/reactive/types').AudioLevelSnapshot;
  audioSensitivity: number;
  /** Lists the per-layer parameters once per layer of the session. */
  layerCount: number;
  onReactiveEnabledChange: (enabled: boolean) => void;
  onAudioEnabledChange: (enabled: boolean) => void;
  onMidiEnabledChange: (enabled: boolean) => void;
  onAudioSensitivityChange: (value: number) => void;
  onStartMicDemo: () => void;
  onMidiLearnTargetChange: (target: import('../../state/params').ParamPath | null) => void;
  onRemoveMidiBinding: (param: import('../../state/params').ParamPath) => void;
}

export interface TimelinePanelProps {
  timeline: import('../../state/types').TimelineSlice;
  onTimelineTransport: (transport: import('../../state/types').TimelineTransport, positionMs?: number) => void;
  onTimelineLoopChange: (loop: boolean) => void;
}

export type OverlayProps =
  PlayPanelProps &
  TimelinePanelProps &
  RendererPanelProps &
  LayerPanelProps &
  TracerPanelProps &
  DiagnosticsPanelProps &
  UpscalePanelProps &
  ExportPanelProps &
  ViewportPanelProps &
  PresetsPanelProps &
  ReactivePanelProps;
