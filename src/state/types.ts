import type { ImageEntry } from '../engine/library/imageEntry';
import type { RendererBackend } from '../engine/types/RendererContracts';
import type { MainViewMode } from '../engine/viewModes';
import type { EngineKind } from '../engine/WasmEngine';
import type { GpuRuntimeError } from '../engine/gpu/gpuErrors';
import type { ExportPassMode } from '../engine/types/RendererContracts';
import type { VideoExportContainer, VideoExportQuality } from '../engine/videoExport/videoCodecs';
import type { OverlayImageSource, ReferenceBlendMode } from '../components/overlay/types';
import type { CompareViewState } from '../engine/compareViews';
import type { ColorProfile } from '../engine/color/colorProfile';
import type { MotionMode } from '../engine/motionModes';
import type { ReactiveSlice } from '../engine/reactive/types';
import type { Timeline } from '../engine/timeline/types';
export type { MotionMode } from '../engine/motionModes';

export type DisplayColorSpace = import('../engine/gpu/gpuOptions').DisplayColorSpace;

/**
 * A value carried once per band layer.
 *
 * Deliberately a plain array and not a 3-tuple: a session's layer count is
 * {@link LayersSlice.count} (1–`MAX_LAYER_COUNT`), and every consumer sizes
 * itself from `.length` rather than from a type-level width. `engine/layerCount.test.ts`
 * fails if a fixed-width tuple is reintroduced anywhere on this contract.
 */
export type PerLayer<T> = T[];

export interface TracerInspectState {
  zoom: number;
  pan: { x: number; y: number };
  heatmap: boolean;
  exposure: number;
  tonemap: boolean;
  showLayers: boolean;
}

export type LiveSourceKind = 'camera' | 'screen' | 'video-file';

/**
 * Runtime-only state for a webcam / screen-share / looping video-file source
 * driving the main composite in place of a still image. Never serialized into
 * presets (see `ChromashiftSettingsInput` in `chromashiftReducer.ts`) — the
 * underlying `MediaStream`/`HTMLVideoElement` can't round-trip through JSON,
 * so a shared preset URL never auto-requests camera/screen access.
 */
export interface LiveSourceState {
  active: boolean;
  kind: LiveSourceKind | null;
  label: string | null;
  width: number;
  height: number;
  error: string | null;
}

export interface MediaSlice {
  imageList: ImageEntry[];
  /**
   * Number of `imageList` entries backed by the local IndexedDB library.
   * Derived by the reducer whenever `imageList` is replaced, so the image strip
   * can read it in O(1) instead of scanning thousands of entries per render.
   */
  localCount: number;
  currentIndex: number;
  reference: ImageEntry | null;
  previous: ImageEntry | null;
  aspect: number;
  specificError: string | null;
  liveSource: LiveSourceState;
}

export interface LayersSlice {
  /**
   * How many band layers this session renders, 1–`MAX_LAYER_COUNT` (10 — one
   * per canonical threshold in shared/band.json). Every `PerLayer` array in
   * this slice is exactly this long; the reducer resizes them together so the
   * invariant can never be broken by a partial patch.
   */
  count: number;
  angles: PerLayer<number>;
  /**
   * Per-layer spin rate in degrees, normalized so wall-clock °/s = value × 30.
   * Changing FPS only changes sampling density, not angular speed.
   */
  extensions: PerLayer<number>;
  opacity: number;
  opacities: PerLayer<number>;
  scale: number;
  colorMode: number;
  sobelEnabled: boolean;
  softCropEnabled: boolean;
  /**
   * Active named colour profile (see docs/COLOR_PROFILES.md). `cr0p-classic`
   * keeps the branchy shader path; any other id renders through the LUT path.
   */
  colorProfileId: string;
  /**
   * Full profile document for non-built-in profiles, embedded so a preset file
   * carries the table with it. `null` for built-ins and for ids resolved from
   * the local profile library.
   */
  colorProfile: ColorProfile | null;
}

export interface TracersSlice {
  aboveIntensity: number;
  belowIntensity: number;
  aboveDuration: number;
  belowDuration: number;
  mode: number;
  scale: number;
  layerBlendMode: number;
  tracerBlendMode: number;
  /**
   * Temporal term applied on top of the purely spatial coincidence test —
   * `off` (the default) is behaviourally identical to the pre-motion pipeline.
   * See `engine/motionModes.ts` and `docs/LIVE_SOURCE.md`.
   */
  motionMode: MotionMode;
  /** How strongly motion boosts a fresh stamp. */
  motionGain: number;
  /** How much motion slows local decay (0 = none, 1 = trail fully held). */
  motionDecayBias: number;
  /** Noise floor on the frame difference, so sensor grain does not light up. */
  motionThreshold: number;
}

export interface OutputSlice {
  mainViewMode: MainViewMode;
  outputMode: number;
  diagnosticsMode: boolean;
  diagnosticsOpacity: number;
  stampBoost: number;
  peakCollisionsOnly: boolean;
  webglDebugMode: number;
  viewportQuarterZoom: boolean;
  viewportHalfOverlay: boolean;
  squareCanvas: boolean;
  antialiasEnabled: boolean;
  /** Canvas presentation colour space (WebGPU `GPUCanvasConfiguration.colorSpace`). LUTs stay sRGB. */
  displayColorSpace: DisplayColorSpace;
  /**
   * Opt-in Canvas HDR: `hdr-extended` presentation (rgba16float + extended tone
   * mapping) where the UA supports it. Export stays SDR either way.
   */
  canvasHdr: boolean;
  tracerInspect: TracerInspectState;
  tracerPreviewFrozen: boolean;
  livePreviewEnabled: boolean;
  /** Show per-pass GPU timing HUD in the Diagnostics panel (WebGPU only). */
  performanceHudEnabled: boolean;
  /** Automatically reduce MSAA / tracer scale / live readback when over frame budget. */
  performanceAutoDegrade: boolean;
}

export interface EngineSlice {
  backend: RendererBackend;
  fallbackReason: string | null;
  engineMode: EngineKind;
  wasmAvailable: boolean;
  fps: number;
  paused: boolean;
  gpuReady: boolean;
  gpuError: GpuRuntimeError | null;
  avgLuminance: number;
}

export type { VideoExportContainer, VideoExportQuality } from '../engine/videoExport/videoCodecs';

export interface VideoExportSettings {
  durationSec: number;
  fps: number;
  resolutionScale: number;
  includeTracers: boolean;
  passMode: ExportPassMode;
  filename: string;
  usePresetAngles: boolean;
  container: VideoExportContainer;
  quality: VideoExportQuality;
}

export interface UiSlice {
  isAutoPlayActive: boolean;
  imageChangeInterval: number;
  isImageStripOpen: boolean;
  referenceBlendMode: ReferenceBlendMode;
  overlayImageSource: OverlayImageSource;
  referenceOpacity: number;
  exportingTracer: boolean;
  exportingVideo: boolean;
  videoExportProgress: number;
  videoExportSettings: VideoExportSettings;
  upscaleModel: string;
  upscaleBusy: boolean;
  upscaleProgress: number;
  upscaleInfo: string;
  /** Why the last upscale failed; empty when it did not. Shown in the panel after the busy bar is gone. */
  upscaleError: string;
  /** Friendly message when a ?preset= URL parameter could not be applied. */
  presetLoadError: string | null;
  /**
   * Gallery preset the render settings currently match exactly as applied, or
   * null. Set by `settings/apply` with a `presetId`; cleared by any later edit
   * to the layers / tracers / output slices.
   */
  activePresetId: string | null;
  /** Set from `?kiosk=1` — gallery / installation mode. */
  kioskEnabled: boolean;
  /** When true, NUNIF and peripheral chrome are hidden for a clean canvas. */
  kioskUiHidden: boolean;
  /** Slow parameter drift for unattended attract loops. */
  kioskAttractMode: boolean;
  shortcutsOverlayVisible: boolean;
  /** Multi-view comparison layout (dual A/B, etc.) — see docs/COMPARE_VIEWS.md. */
  compareView: CompareViewState;
}

/**
 * `stopped`: the timeline is not applied; the session shows its own values.
 * `paused`: the timeline holds at `positionMs` (scrubbing previews here).
 * `playing`: the timeline advances from `positionMs` on the frame clock.
 */
export type TimelineTransport = 'stopped' | 'paused' | 'playing';

/**
 * The performance timeline (#224). Only `document` is saved in a preset; the
 * rest is transport. The playhead while playing is *not* here — it moves every
 * frame, so it lives in `engine/timeline/timelineClock.ts`, outside React
 * state; this slice changes only on play / pause / stop / seek and edits.
 */
export interface TimelineSlice {
  document: Timeline | null;
  transport: TimelineTransport;
  /** The playhead when paused or stopped; where the current play started from. */
  positionMs: number;
  /** Bumped by every transport action and seek, so the player re-anchors its clock. */
  revision: number;
  /**
   * Bumped by every play action (not by a seek): a new take. Manual overrides
   * last until the next take, or a stop.
   */
  take: number;
  /** While armed, moving a control writes a key at the playhead (playing or paused). */
  recordArmed: boolean;
  /** Loop regardless of `document.loop` — kiosk attract plays a timeline forever. */
  forceLoop: boolean;
}

export interface ChromashiftState {
  media: MediaSlice;
  layers: LayersSlice;
  tracers: TracersSlice;
  output: OutputSlice;
  engine: EngineSlice;
  ui: UiSlice;
  reactive: ReactiveSlice;
  timeline: TimelineSlice;
}
