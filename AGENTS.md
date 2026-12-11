# Chromashift — AI Agent Guide

## Project Overview

Chromashift is a WebGPU-based visual engine that renders images through a multi-pass colour-separation pipeline. It replaces a legacy Canvas 2D / Emscripten slideshow. The current implementation uses a **5-pass GPU pipeline**:

1. **Layer 0** — isolates high-luminance pixels and maps them to red/orange hues.
2. **Layer 1** — isolates mid-high luminance and maps them to violet/blue hues.
3. **Layer 2** — isolates mid luminance and maps them to green/yellow hues.
4. **Persistence pass** — detects spatial overlap between 2+ layers and accumulates the mixed colour into a pair of ping-pong "tracer" textures that decay over time.
5. **Compositor pass** — blends the live layers with the decaying tracer textures and draws the final result to the canvas.

Each layer has independent rotation (driven by a `mat3x3` uniform) and can be flipped. The UI is a fixed left-side control panel built with React and Tailwind CSS v4, using a gold-tinted glass-morphism theme.

For what's already shipped vs. planned next, see [docs/ROADMAP.md](docs/ROADMAP.md) (also summarised in [README.md#roadmap](README.md#roadmap)).

## Tech Stack

| Layer | Technology | Version |
|---|---|---|
| Bundler | Vite | ^7.0.0 |
| UI | React + TypeScript | 19, ~5.9 |
| Styling | Tailwind CSS v4 | ^4.2.1 |
| GPU API | WebGPU + WGSL; WebGL2 + GLSL ES 3.00 as explicit diagnostic / XR / screenshot backend | — |

## Common Commands

```bash
npm run dev       # Start Vite dev server (http://localhost:5173)
npm run build     # Type-check with tsc then build to dist/
npm run lint      # ESLint (flat config, v9+)
npm run knip      # Unused files, exports and dependencies (knip.json)
npm test          # Vitest: src/**/*.test.ts on node, src/**/*.dom.test.tsx on happy-dom
npm run test:coverage  # The same with v8 coverage (coverage/, gitignored)
npm run shaders:validate  # Dump every WGSL/GLSL variant; naga + glslangValidator over each
npm run test:e2e  # Playwright E2E (all projects; install browsers first)
npm run test:e2e:webgl   # Playwright chromium: explicit WebGL diagnostic backend
npm run test:e2e:webgpu  # WebGPU smoke + compare layouts (chromium-webgpu project)
npm run test:gpu  # Vitest project `gpu`: Dawn in Node — pixel goldens + browser parity (needs a Vulkan driver)
npx chromashift render <settings.json> --image <img> --out clip.mp4  # Headless CLI — see docs/HEADLESS.md
npm run test:e2e:browsers  # WebGPU smoke + executor specs in Firefox and WebKit (skip without navigator.gpu or on Firefox blocklist)
npm run test:cpp  # C++ host tests (g++, no Emscripten); :werror / :asan variants exist
npm run test:cpp:simd # the same suite on the em++ -msimd128 build + bit-exact SIMD/scalar parity (needs emsdk)
npm run test:cpp:simd:asan # the SIMD128 build under ASan + UBSan (emcc -fsanitize; needs emsdk); :asan is the scalar build
npm run bench:wasm # WASM kernel throughput (add -- --assert to enforce the CI floors)
npm run preview   # Preview the production build locally
```

## Key Dependency Constraints

- `@tailwindcss/vite` v4 supports **Vite `^5-7` only** — do **not** upgrade Vite to v8 or higher until Tailwind's Vite plugin publishes support for it.
- `@vitejs/plugin-react` v5 is required for Vite 7 compatibility; v6 requires Vite 8.

## Architecture

**Dependency direction: UI imports engine; the engine does not import UI.** Panels, hooks and
`App.tsx` call into `src/engine/`; nothing under `src/engine/` may import `src/components/`,
`src/hooks/` or `App` (type-only imports included). Shared names such as `OverlayImageSource`
and `EngineMode` live in the engine and `components/overlay/types.ts` re-exports them.
`no-restricted-imports` in `eslint.config.js` enforces this in `npm run lint` (the `web` CI job).
The frame path also stays off the page (#253): `no-restricted-globals` fails `window` and
`document` under `engine/graph/exec`, `engine/webgpu` and `engine/frame`, which run in the
render worker (see *Render transport* below).

This tree covers every top-level directory under `src/`; file comments are illustrative,
not exhaustive — grep the directory itself for the full file list.

```
src/
├── main.tsx                  # React entry point (createRoot + StrictMode)
├── App.tsx                   # Root component — wires all hooks below, renders <AppUI>
├── index.css                 # @import "tailwindcss" + extensive gold/glass custom CSS
├── components/
│   ├── AppUI.tsx              # Presentational root: the layout grid (see *Page layout*), owns `controlsCollapsed`
│   ├── ChromeShell.tsx, PreviewStrip.tsx, ControlsToggle.tsx, chromeLayout.ts  # top/bottom bars, previews, panel toggle, the collapse breakpoint
│   ├── Notices.tsx, GpuErrorOverlay.tsx, LoadStatusNotice.tsx  # the banner row, the fatal-GPU modal, the loading/failed notice in the stage
│   ├── ImageStrip.tsx         # Bottom toolbar: browser toggle + live-source controls
│   ├── CorpusBrowser.tsx      # Virtualized, searchable corpus panel (LOCAL/REMOTE badges)
│   ├── RotaryKnob.tsx         # Reusable rotation-angle dial control
│   └── overlay/               # NunifOverlay split into per-concern section panels
│       ├── NunifOverlay.tsx       # Shell that composes the panels below
│       ├── LayerPanel.tsx, TracerPanel.tsx, PlayPanel.tsx, ViewportPanel.tsx,
│       │   RendererPanel.tsx, DiagnosticsPanel.tsx, ExportPanel.tsx,
│       │   PresetsPanel.tsx, UpscalePanel.tsx  # one panel per settings group
│       └── useOverlaySections.ts, types.ts, constants.ts
├── hooks/                    # App.tsx's logic, extracted so the component stays declarative
│   ├── useChromashiftStore.ts    # Thin façade: reducer + ref-sync + composed actions (see refs/, store/)
│   ├── refs/                     # Typed ref sub-bundles (Dom, Gpu — the RenderHost —, Media, Compare, Reactive)
│   ├── store/                    # Ref-dependent store helpers (selectSourceIndex, angle handlers)
│   ├── appUiProps/               # Segment prop builders aligned with AppUI.types segments
│   ├── useAppUiProps.ts          # Composes appUiProps/* builders into AppUIProps
│   ├── useAppWebGPUInit.ts       # When to boot (RenderHost.boot), the GPU overlay, initial image list + local library merge
│   ├── useImagePlayback.ts       # Loads the current/reference texture on index change, evicts old ones
│   ├── useMediaHandlers.ts       # File/drop/upscale handlers (handleDropFiles, handleLoadFile, …)
│   ├── useAnimationLoop.ts, useAppLifecycle.ts, useClassificationMask.ts,
│   │   useTracerInspectInteraction.ts, useVideoExport.ts, usePresets.ts
├── headless/                 # Node only, never bundled: the renderer on Dawn + `bin/chromashift` — see docs/HEADLESS.md
│   ├── session.ts, HeadlessSurface.ts, dawn.ts  # The page's bootstrap over an offscreen PresentationTarget
│   ├── cli.ts, render.ts, encode.ts, settings.ts, image.ts  # render / still / golden: export loop → ffmpeg | PNGs
│   └── goldens.ts, *.gpu.test.ts, __golden__/  # The canonical pixel goldens (vitest project `gpu`)
├── state/                    # Reducer, slices, and (de)serialization — see `ChromashiftState`
│   ├── chromashiftReducer.ts, defaults.ts, types.ts
│   ├── actions/                  # Dispatch wrapper factories mirroring reducer slices (media, compare, reactive, …)
│   ├── settingsSchema.ts, schemaFields.ts  # The preset schema (ranges + metadata) and its lenient decoder
│   ├── params.ts                 # ParamPath registry: ParamSpec, getParam/withParam, sliderProps
│   └── serializeSettings.ts, presetUrl.ts, presetLibrary.ts, presetGallery.ts  # see docs/PRESETS.md
├── test/                     # DOM test support: domSetup.ts (RTL cleanup), renderAppHook.tsx (hook under the real store)
└── engine/
    ├── graph/                # Pass-graph IR + compiler + WebGPU executor — see docs/PASS_GRAPH.md
    │   ├── types.ts, nodeKinds.ts     # The IR and the per-node-kind registry
    │   ├── validate.ts, schedule.ts, allocate.ts  # DAG/type check, pass order (compute + render), transient texture + buffer pool
    │   ├── hash.ts, compile.ts        # Structural hash cache; validate→schedule→allocate→emit
    │   ├── capabilities.ts            # Which node kinds each backend can emit (WebGL: no warp/blur)
    │   ├── defaultGraph.ts            # Today's pipeline as a graph, for any layer count
    │   ├── layerSpecs.ts              # The band table the band-layer templates read
    │   ├── variants.ts                # GraphVariant / PassGraphSource: the graph built per frame (withMotionTerm)
    │   ├── gate.ts                    # ?graph=blur|warp|smear|feedback|trails3|particles (the shape) + window.passGraph* breadcrumbs
    │   ├── altGraphs.ts               # Named graph shapes the gate can select (blur, warp, the particle chain)
    │   ├── exec/                      # Phase 2: walks compiled.passes and encodes the frame
    │   │   ├── plan.ts                # CompiledGraph → encodable steps (no WebGPU; owns coincidence fusion)
    │   │   ├── pool.ts                # AllocationPlan → textures, lazily; ping-pong + MSAA targets
    │   │   ├── bufferPool.ts          # AllocationPlan.buffers → GPU buffers (the particle ring), lazily, byte-counted
    │   │   ├── nodePipelines.ts       # One emitted pass → shared program (layout + pipeline) + per-executor uniforms
    │   │   ├── programCache.ts        # Programs per device, shared by every slot's executor (keyed on the structural hash)
    │   │   ├── uniforms.ts            # RendererState → uniform values, for every encode path and both backends
    │   │   └── WebGpuGraphExecutor.ts # The WebGPU encode path — every frame, every view, every slot
    │   ├── templates/                 # WGSL + GLSL emitter per node kind; uniformLayout.ts = typed uniform blocks
    │   └── __golden__/                # Pre-refactor shader sources (pixel-identity baseline)
    ├── shaders/              # WGSL modules assembled in TS (thin assembler)
    │   ├── index.ts          # Re-exports all shader sources (import via './shaders')
    │   ├── bandLiterals.ts   # BAND_WGSL / BAND_GLSL f32 literals from shared/band.json
    │   ├── decayLiterals.ts  # DECAY_WGSL / DECAY_GLSL f32 literals from shared/decay.json
    │   ├── common.ts         # Vertex shaders, blend helpers; colour helpers emitted from graph/templates
    │   │                     # (band thresholds generated from math/bandClassification.ts BAND)
    │   ├── layers.ts         # Layer fragment shaders, emitted from the band-layer template
    │   ├── persistence.ts    # Tracer persistence pass (emitted coincidence+decay template)
    │   ├── compositor.ts     # Final compositor pass (emitted blend template)
    │   └── diagnostics.ts    # Tracer view, display, heatmap, diagnostic, compare passes
    ├── webgpu/               # The WebGPU backend
    │   ├── WebGPURenderer.ts     # One canvas's WebGPU frame: picks the graph variant, the executor draws it
    │   ├── webgpuSession.ts      # bootstrapWebGpu(): one canvas's session on the page's leased device
    │   ├── adapter.ts            # Adapter + page device gate (≤ 2 requestDevice strategies), capability reports
    │   ├── canvasConfig.ts       # Canvas configure: SDR / hdr-extended, tone-mapping + HDR probes
    │   ├── presentationTarget.ts # PresentationTarget: the canvas-context subset the renderer holds (canvas or HeadlessSurface)
    │   ├── webgpuProbe.ts        # Boot probe: adapter/device pre-flight + the failure overlay's report
    │   ├── TextureManager.ts     # Image fetch, ImageBitmap → GPUTexture, URL cache, evictExcept()
    │   ├── MotionFieldPass.ts    # WebGPU motion field (borrows the shared chore backend); halfFloat.ts packs its upload
    │   ├── WebGPUPipelines.ts, TracerInspectPass.ts, GpuReadback.ts  # inspect views + readback (they read the graph's outputs)
    │   ├── StationaryPreviewRenderer.ts  # Isolated 256×256 side-preview thumbnails at preset angles (`STATIONARY_PREVIEW_SIZE`, drawn 1:1 on the Preview strip’s canvases)
    │   └── bindGroups.ts, GpuTimestampProfiler.ts  # identity-keyed bind-group slots; WebGPU perf HUD
    ├── webgl/                # WebGL2 diagnostic / XR renderer — draws the pass graph (graph/exec/WebGLGraphExecutor.ts)
    │   ├── WebGLRenderer.ts, WebGLDebugPasses.ts, WebGLReadback.ts,
    │   │   WebGLMotionField.ts, WebGLStationaryPreviewRenderer.ts
    │   ├── WebGLTextureManager.ts  # Image fetch, HTMLImageElement/raw pixels → WebGLTexture
    │   ├── webgl2Context.ts      # createWebGL2Context (sticky per canvas) + context-loss watch
    │   ├── resources.ts, programUtils.ts
    │   └── shaders/          # GLSL sources — layers/persistence/compositor emitted from graph/templates/glsl.ts
    ├── gpu/                  # Backend-agnostic GPU setup
    │   ├── gpuOptions.ts         # Canvas/context options matrix both backends build from
    │   ├── renderCanvas.ts       # The only getContext('webgpu' | 'webgl2'), configure() and requestDevice() calls
    │   ├── readbackContext.ts    # The only 2D getContext: colour space + willReadFrequently per use
    │   └── gpuErrors.ts          # GpuRuntimeError + mappings, error scopes, device diagnostics, fatal breaker
    ├── textures/             # TextureCache: URL cache, LRU byte budget, in-flight dedupe — both texture managers sit on it
    ├── library/              # Where images come from
    │   ├── imageEntry.ts         # ImageEntry: one corpus URL or local upload
    │   ├── corpusManifest.ts, corpusIndex.ts  # Remote corpus list (revalidated IndexedDB copy) + search index
    │   ├── LocalLibrary.ts       # IndexedDB-backed local image library (drag-and-drop uploads)
    │   ├── fileDrop.ts           # Flattens a drop's DataTransfer (incl. folders) into File[]
    │   └── overlayImageSource.ts # Whether an overlay image source (source/reference/previous) is loaded
    ├── live/                 # Camera / screen / video-file source: LiveSource.ts, its texture, breadcrumbs,
    │                         # and liveMotionField.ts (CPU-lane motion sampler for the WebGL backend)
    ├── upscale/              # Lazy-loaded AI upscalers (see "Upscaler (lazy-loaded)")
    │   ├── Upscaler.ts           # Lazy Web Worker wrapper for the two upscale backends below
    │   ├── upscaler.worker.ts    # TF.js Real-ESRGAN / Real-CUGAN
    │   └── nunif.worker.ts       # onnxruntime-web swin_unet (waifu2x)
    ├── render/               # Render transport (#253): RenderService (the renderer), render.worker.ts, RenderHost (the page side), protocol.ts
    ├── workers/              # rpc.ts: the one typed main-thread ↔ worker channel all five workers use
    ├── frame/                # FrameClock: the one requestAnimationFrame loop, in ordered phases
    ├── reactive/             # Audio analyser, MIDI controller, modulation
    ├── xr/                   # WebXR presenter (immersive-vr spike)
    ├── wasm/                 # WASM engine loader, dispatch, TypeScript fallbacks (WasmEngine.ts is the barrel)
    ├── viewModes.ts          # MAIN_VIEW_MODES enum (composite, tracer, layers, quarter-zoom, …)
    ├── rendererMode.ts       # URL/localStorage renderer selection + runtime breadcrumbs
    ├── types/                # RendererState, RendererContracts (renderer/texture-manager interfaces), TextureHandle — import the module directly
    ├── motionModes.ts         # MotionMode enum + defaults for the temporal tracer term
    ├── stationaryPreview.ts  # Side-preview plan/states shared by both StationaryPreviewRenderers
    ├── collisionStats.ts     # Collision-stats tally + one-at-a-time request, shared by both readbacks
    ├── telemetryStore.ts     # useSyncExternalStore telemetry (angles, CPU/GPU timing, collision stats) — outside React state
    ├── videoExport/          # Offline frame-by-frame WebM/MP4 export (WebCodecs + mediabunny, MediaRecorder fallback) — see docs/VIDEO_EXPORT.md
    ├── color/               # Named colour profiles — schema, validation, LUT baking
    │   ├── colorProfile.ts      # Types, built-ins (shared/colorProfiles.json), buildColorProfileLut
    │   ├── colorProfileLibrary.ts  # localStorage user profiles + resolution order
    │   └── ProfileLutTexture.ts    # 256×max(count,3) RGBA LUT texture bound to every layer pipeline
    ├── compute/
    │   ├── chores/              # gpu-chores facade — the shared kit boundary
    │   │   ├── types.ts             # Kit API shapes (ChoreJob/ChoreResult/backend order)
    │   │   ├── runtime.ts           # runJob() — walks webgpu → wasm → ts
    │   │   ├── webgpuBackend.ts     # WebGPU compute lane (adopts renderer device)
    │   │   ├── cpuBackend.ts        # WASM + TypeScript lanes (injected host)
    │   │   ├── motionKernel.ts      # Portable frame difference + Lucas–Kanade flow reference
    │   │   ├── motionFlowKernels.ts # WGSL for the two Lucas–Kanade compute passes
    │   │   ├── motionWorkerHost.ts  # Worker-backed motion kernel (CpuMotionFieldHost)
    │   │   ├── kernels.ts           # Shared WGSL threshold helpers (C++ parity)
    │   │   ├── support.ts           # Feature detection, kill switch, breadcrumbs
    │   │   ├── chromashiftHost.ts   # Binds the CPU lanes to WasmEngine (app-specific)
    │   │   └── index.ts             # Public entry — sibling apps import from here
    │   ├── analysis.worker.ts    # Off-main-thread image-analysis CPU lane
    │   ├── motion.worker.ts      # Off-main-thread motion-field CPU lane (the LK solve)
    │   ├── GpuImageAnalysis.ts   # Thin adapter over the chores WebGPU lane
    │   └── GpuChoreSession.ts    # One WebGpuChoreBackend per GPUDevice, ref-counted leases
    └── math/                 # Pure TS (bandClassification, rotation, decay) shared with tests/C++ parity
```

**Store layout:** `useChromashiftStore` is a thin composer — refs live in `hooks/refs/` (Dom, Gpu, Media, Compare, Reactive sub-bundles), dispatch wrappers in `state/actions/` (one module per reducer slice), and ref-dependent callbacks in `hooks/store/`. New compare or reactive setters belong in `state/actions/compareActions.ts` or `state/actions/reactiveActions.ts`, not inline in the store hook. `useAppUiProps` composes segment builders from `hooks/appUiProps/` that align with the `AppUI.types` prop segments.

**Subscription model — how a dispatch reaches the UI.** All app state is one reducer, so any state that reaches React reaches the root; three rules keep a dispatch from re-rendering the whole tree, and a change that breaks any of them re-renders everything.

1. **The reducer bails out on a no-op patch.** Every `*/patch` case goes through `patchSlice`/`withSlice` (`state/chromashiftReducer.ts`), which returns the *same* state object when nothing moved — `useReducer` compares by identity, so React skips the render entirely. This matters because several writers re-publish a value they recomputed rather than one they know changed (the luminance sampler re-reports the same rounded average ~2×/sec; image loads re-report the same aspect ratio), and without the bail-out a merely-running session re-rendered the tree a few times a second. The comparison is deliberately shallow: a patch carrying a fresh array or object is always a change, so it can never swallow a real update. See `state/reducerIdentity.test.ts`.
2. **Panels get a narrowed prop slice, not the whole bag.** `NunifOverlay` hands each panel only the keys of its own `*PanelProps` interface, via the selectors in `components/overlay/panelProps.ts`. `React.memo` compares props shallowly, so narrowing is what makes the panels' `memo()` wrappers do any work: `TracerPanel` re-renders when a tracer field changes and not when the compare layout does. The key maps there are `Record<keyof XPanelProps, true>`, so adding a field to a panel's props interface fails the build until it is listed. `components/overlay/panelProps.test.ts` asserts the isolation for every (panel, foreign key) pair.
3. **Every handler in a prop bag is reference-stable.** One unstable callback re-renders the panel holding it on every unrelated dispatch, which silently undoes (2). Concretely: the ref bundles (`hooks/refs/*`) are memoized, because dozens of `useCallback`s list `refs` as a dependency; the overlay's few action wrappers live in `components/useOverlayProps.ts` rather than being built inline in `buildOverlayProps.ts`; and handlers that need the *whole* state to do their job (serialize a preset, build a share URL, start a video or tracer export) call `store.getState()` — a stable reader over `renderStateRef` — instead of closing over `state` and listing it as a dependency. Prefer `getState()` over a `[state]` dependency for anything that ends up in a prop bag.

**Watching for regressions:** `useRenderCount` (`src/debug/renderCounts.ts`) tallies renders on `window.__renderCounts` when a session is started with `?debugRenders=1` (or `localStorage['chromashift:debugRenders'] = '1'`); it is inert otherwise. `__renderCounts.reset()` then `__renderCounts.snapshot()` brackets a window of interest. `e2e/render-churn.spec.ts` uses it to assert that an idle session re-renders *nothing*, that toggling the Perf HUD adds no re-renders outside the HUD's own subscribers, and that a tracer control re-renders `TracerPanel` alone. Note React StrictMode double-invokes render in dev, so dev counts are 2x the commit count — only zero vs. non-zero is meaningful.

**Render-loop telemetry (`engine/telemetryStore.ts`):** angles, CPU/GPU timing, frame-time history, the performance-budget flag, and collision stats are *display telemetry*, not app state — none of it is serialized into presets (see `serializeSettings.ts`'s explicit `ui` allow-list). `useAnimationLoop` used to `dispatch()` this into the reducer 5-20×/sec (unconditionally every 200 ms for angles/CPU/GPU timing, plus frame history and the budget flag whenever the Perf HUD is on, plus a 1 Hz collision-stats poll in `useAppLifecycle.useCollisionStatsPoll`), which re-rendered the *entire* component tree — including `ImageStrip`'s few-thousand-entry corpus list — on every tick, even at complete idle. It is now a small `useSyncExternalStore` store: one independent slice per telemetry kind (`renderTelemetry.setAngles/setRenderCpuTiming/setRenderGpuTiming/setFrameTimeHistory/setPerformanceBudgetExceeded/setCollisionStats`), written by `useAnimationLoop` from the render service's `telemetry` events and by the collision-stats poller — no dispatch, no tree re-render. Only the few leaf components that actually display a value subscribe, via `useLiveLayerAngle(layer)` / `useRenderCpuTiming()` / `useRenderGpuTiming()` / `useFrameTimeHistory()` / `usePerformanceBudgetExceeded()` / `useCollisionStats()`; each re-renders only itself when its own slice changes (`ChromeShell`'s `TelemetryBadge`, `DiagnosticsPanel`'s `PerfHudTelemetry` + `CollisionStatsReadout`, `LayerPanel`'s `LiveAngleKnob`). `state.layers.angles` remains in the reducer as the serialized *preset baseline* angle (used by `stationaryPreview.ts`, video export, and preset export) — it is updated only by a manual knob drag, a preset load, or reset, never by the animation loop's per-frame rotation. The leaf overlay panels (`components/overlay/*Panel.tsx`) and `ImageStrip`/`PreviewStrip`/`MainViewport`/`ChromeShell` are `React.memo`-wrapped, and the "Subscription model" rules above are what make those wrappers effective: each panel receives a narrowed prop slice and every handler in it is reference-stable, so a dispatch re-renders only the panels whose own fields moved. `buildRendererState` writes into a caller-owned `RendererState` per renderer slot (`'main'`, `'compareB'`, keyed internally by `slot` — pass no `slot` for one-off callers like tests, WebXR, or offline video export) instead of allocating a fresh object graph every frame; see `buildRendererState.test.ts`'s "per-slot object reuse" tests for the reference-stability contract.

### Renderer Selection / WebGL2 Diagnostic Backend

> **Automatic `WebGPU → WebGL` fallback is off.** A failed adapter/device init
> **hard-fails** with a blocking probe screen; `window.usingWebGL` stays false
> on that path. WebGL2 starts only when the user (or E2E) asks for it —
> `?renderer=webgl`, `?webgl`, `?webgl2=1`, the NUNIF **Renderer** control, or a stored
> `chromashift.renderer = webgl` preference. Explicit WebGL bootstrap does
> **not** request a WebGPU adapter/device first. See
> **[docs/webgl-fallback.md](docs/webgl-fallback.md)**.

`WEBGL_BACKEND_ENABLED` in `src/engine/rendererMode.ts` is the selection kill
switch (`true` = explicit WebGL allowed). It does not enable automatic fallback.
`RendererOrchestrator.bootstrap()` never catches a WebGPU failure to retry on
WebGL.

```bash
npm run dev
http://localhost:5173/?renderer=webgpu   # default
http://localhost:5173/?renderer=webgl    # diagnostic / XR / Playwright
```

**Boot probe**: `probeWebGPU()` (`src/engine/webgpu/webgpuProbe.ts`) pre-flights the
WebGPU path only: secure context → `navigator.gpu` → `requestAdapter`, publishing
`window.webgpuProbe` `{ ok, browser, stage, reason, adapter, features, limits }`.
It stops before `requestDevice()` and shares the page-lifetime adapter cache
with bootstrap. One `GPUDevice` per page: `requestDevice` walks at most two
strategies (`default-limits` → `no-optional-features`, which keeps the
compatibility-mode limits and drops only the optional features), then stops; a lost
device releases the page's adapter too, so **Retry GPU** requests a fresh one
(an adapter that has made a device cannot make another). `E_OUTOFMEMORY` sets a fatal circuit breaker — no further
`requestDevice` until reload. Resize reconfigures the existing device; it
must not boot again. See [docs/gpu-bootstrap.md](docs/gpu-bootstrap.md) and
issues #157 / #158. The GPU error overlay may offer **Open WebGL
diagnostic session**, which navigates to `?renderer=webgl` rather than switching
in place.

The NUNIF panel exposes a **Renderer** control that persists `chromashift.renderer`
in localStorage and reloads with the selected `?renderer=` parameter. Tooltip:
diagnostic / XR, not fallback. Runtime breadcrumbs: `window.rendererType`,
`window.usingWebGPU`, `window.usingWebGL`, and `window.rendererFallbackReason`.

WebGL mode consumes the same `RendererState` as WebGPU: image selection, layer angles, flips, average luminance, colour mode, Sobel/soft band toggles, layer opacity, blend modes, output mode, diagnostics, and tracer settings. It is an approximate reference renderer, not a replacement for the full WGSL path. Keep WebGPU as the source of truth for production behaviour.

WebGL-only debug helpers are in the Renderer panel:
- `Composite parity` — normal diagnostic compositing.
- `Luminance mask` — grayscale BT.709 luminance after shared rotation.
- `Rotation UV grid` — transformed UVs and a grid to debug layer rotation/flips.
- `Layer mask isolation` — shows active per-layer mask output before final compositing.

The WGSL and GLSL sources for the band layers, the coincidence/decay (persistence) pass and the compositor are **emitted** from the node templates in `src/engine/graph/templates/` rather than hand-written — one template plus a band table (`graph/layerSpecs.ts`) instead of three copies per backend. `src/engine/graph/shaderParity.test.ts` pins the emitted output against `graph/__golden__/`, the pre-refactor sources, so a template change that alters the rendered result fails loudly on both backends.

On WebGPU the graph is also **executed** — it is the renderer: `WebGpuGraphExecutor` walks `compiled.passes` and binds the allocator's pool for every frame, view, export, stationary preview and compare slot. The hand-written five-pass encoder (`PersistencePass`, `CompositorPass`, `BindGroupCache`) is gone; `?graph=` only selects a shape (`?graph=0`, its one-release escape hatch, now draws the default graph). The default graph is that topology, and it still draws the hand encoder's frames, which are pinned in `e2e/__golden__/` (the compute-fed stamp's ±1 was accepted — see PASS_GRAPH.md § *Pixel parity* and § *The compute-fed stamp*); `?graph=blur` and `?graph=warp` are different shapes that draw with no renderer edit, and the JSON starters `?graph=smear` (a `history` trail pushed along the motion field by `displace`) and `?graph=feedback` (a same-frame colour displace) use node kinds the hand encoder had no equivalent for; `?graph=recurse` is the closed loop — a `warp` reading a `history` with `loop: true` through its previous-slot edge, mixed back into the ring (WebGPU only: WebGL refuses the loop history by name and draws the default graph; see PASS_GRAPH.md § *Closing the loop*); `?graph=trails3` adds a third tracer timescale, which its two-tracer compositor could not draw; and `?graph=particles` is the first graph with **buffer resources and compute stages** — `emit` and `advect` run as compute passes in the frame's own encoder over a fixed-capacity particle ring, `splat` draws it indirect, and a trail `decay` accumulates it (WebGPU only: WebGL refuses the compute nodes by name and draws the default graph; see PASS_GRAPH.md § *Buffers and compute stages*). The renderer adopts a graph *source* and builds the variant each frame needs — the temporal term (`motionMode`) is a `motion` node present only while a mode is on, and on an HDR canvas the `output` presents `hdr-extended` — with each variant compiled, and its pipelines validated, once. A variant draws only once the device has validated its pipelines — until then the last validated variant keeps the canvas — so an emitted shader the device rejects is an `invalid-pipeline` refusal, and that variant draws the default graph, not a black canvas. Every orchestrator slot (the main canvas, `compare-b`, the quad cells) owns an executor of its own, sharing the device's compiled programs (`graph/exec/programCache.ts`), so a compare layout compiles nothing the main canvas has not; `window.passGraphSlotsExecuting` reports each slot. The WebGL diagnostic / XR backend draws the same graphs: `WebGLGraphExecutor` walks the same encode plan over an FBO pool (`TexturePool`, shared with WebGPU) with programs cached per GL context, every shape — `warp`, `blur`, `history`, `displace`, a third tracer — has a GLSL template, and its default-graph frame is pinned in `e2e/__golden__/webgl-default-composite.png` (captured from the hand-written WebGL passes it replaced). The headset draws the session's graph through it too. See [docs/PASS_GRAPH.md](docs/PASS_GRAPH.md) § *The WebGL executor*.

For shader-based effect work, prototype/inspect in `src/engine/webgl/` when browser automation needs visible pixels, then port the final logic into the node templates (`src/engine/graph/templates/`). Band thresholds must come from the canonical `BAND` table in `src/engine/math/bandClassification.ts` (via `BAND_WGSL` / `BAND_GLSL` in `bandLiterals.ts`) — never hardcode them in WGSL or GLSL; `src/engine/shaders/bandTable.test.ts` guards TS/WGSL/GLSL/C++ against divergence. The tracer-decay constants follow the same rule: the `DECAY` table in `src/engine/math/decay.ts` (from `shared/decay.json`) via `DECAY_WGSL` / `DECAY_GLSL` in `decayLiterals.ts`, guarded by `src/engine/shaders/decayTable.test.ts` — see [docs/wasm-engine.md](docs/wasm-engine.md#shared-decay-table-shareddecayjson). Keep thresholds, uniforms, and state fields aligned between both renderers when the effect is meant to be shared.

Bind-group layouts follow it too: the graph executor and the inspect views (`WebGPUPipelines.ts`) build each layout **from** the WGSL it serves (`layoutFromReflection` in `src/engine/shaders/bindingReflection.ts` — every `@group(0) @binding(n)` declaration becomes the entry its type requires, with the declaring stage's visibility), so never hand-write a layout next to an emitted shader. Reflection cannot infer intent — a `texture_2d<f32>` bound to an `r32float` plane must be `unfilterable-float` — so pass an override for that binding; the gpu-chores kernels keep hand layouts for exactly that reason. `src/engine/shaders/shaderBindings.test.ts` drives every pipeline builder in the app against a recording device and checks each layout against the full `wgsl_reflect` parser (binding, type, sample type, storage format and access, stage visibility), and holds the runtime reflector to the same parser. `npm run shaders:validate` (`scripts/validate-shaders.mjs`, the `shaders` CI job) dumps that corpus to `test-results/shaders/` and runs `naga` over every WGSL module and `glslangValidator` over the WebGL GLSL; install them with `cargo install naga-cli --locked` and `apt-get install glslang-tools`. On WebGL, `webgl/programUtils.ts` caches every uniform location (a missing one too) and, in development, throws on a uniform name neither source declares — a typo used to be a silent no-op.

Uniforms follow the same single-source rule. A uniform block is declared as a typed layout next to its emitter (`graph/templates/uniformLayout.ts`) and its WGSL `struct` is emitted from that layout, so never write a block by index — pack it by field name (`packUniforms`). The values come from `graph/exec/uniforms.ts`, which every encode path on both backends calls, and an absent optional `RendererState` field means `RENDERER_STATE_DEFAULTS` in `state/defaults.ts`, read through `rendererStateValue()`. Never spell a fallback at the read (`state.stampBoost ?? 1.8`): `graph/exec/uniforms.test.ts` scans `src/engine` for one. See [docs/PASS_GRAPH.md](docs/PASS_GRAPH.md#one-state--uniform-mapping).

### Rendering Pipeline (Detailed)

1. `fetchCorpusManifest('./images.json')` (`src/engine/library/corpusManifest.ts`) loads the image list on startup, revalidating it against an IndexedDB copy (see "Corpus manifest" below).
2. `TextureManager.loadTexture(url)` converts each image to a `GPUTexture` (`rgba8unorm-srgb`) via `copyExternalImageToTexture`; `WebGLTextureManager.loadTexture(url)` uploads the same decoded image to a WebGL texture.
3. `WebGPURenderer` creates:
   a `WebGpuGraphExecutor`, which builds — from the compiled graph, cached per device on its
   structural hash — one band-layer pipeline per colour layer (each can use 4× MSAA), exactly
   `layers.count` of them (1–10); one fused coincidence+decay pipeline per tracer timescale,
   reading the layer textures and its previous frame (bind-group layouts derived from the
   emitted shader, so the binding `prevTex` lives at moves with the count — see
   `docs/PASS_GRAPH.md`, "Layer counts"); and a compositor pipeline that blends tracers + live
   layers and writes to the swap-chain. The WebGL backend's `WebGLGraphExecutor` draws the
   same compiled graph, so it too draws exactly `layers.count` bands.
4. Each frame, `renderer.render(state)` receives the shared `RendererState`. WebGPU encodes all passes into a single command buffer; WebGL draws the same graph's GLSL passes into FBOs for debugging/reference/XR output.

### Named Colour Profiles

The colour separation is a selectable **profile**, not a single hard-coded look — see
[docs/COLOR_PROFILES.md](docs/COLOR_PROFILES.md). Built-ins live in
`shared/colorProfiles.json` (`cr0p-classic`, `cr0p-soft-gradient`, `diagnostic-grey`);
user profiles are imported as JSON into localStorage (`chromashift.colorProfiles`).
State: `layers.colorProfileId` + optional embedded `layers.colorProfile`; UI: the
**Colour profile** control in the Layers panel.

Rendering is **hybrid**: `cr0p-classic` keeps the existing branchy WGSL/GLSL band
branches, so the default look is unchanged; every other profile is baked into a
256×max(`layers.count`, 3) RGBA8 LUT (column = preprocessed luminance, row = layer, profile
layer `r % M` for an M-layer profile) sampled with
`textureLoad(profileLut, …)` (WebGPU binding 5) / `texelFetch(u_profileLut, …)` (WebGL).
`buildRendererState` resolves the profile and memoizes the LUT per profile + average
luminance, so renderers re-upload only when it actually changes. While a non-classic
profile is active the `r8uint` classification mask is bypassed — it encodes classic band
indices only. Band bounds for `cr0p-classic` must stay in sync with `shared/band.json`
(guarded by `src/engine/color/colorProfile.test.ts`).

### Presets & Shareable URLs

Render settings serialize to a versioned JSON document (`src/state/serializeSettings.ts`, `version: 9`). `src/state/presetUrl.ts` encodes it as a base64url `?preset=` parameter applied inside the store's lazy initializer — before the first frame. The Presets panel (`PresetsPanel.tsx` + `usePresets.ts`) offers a built-in gallery (`presetGallery.ts`), named localStorage presets (`presetLibrary.ts`), share-URL copy, and JSON file export/import. Every untrusted document is decoded through `state/settingsSchema.ts` (`ChromashiftSettingsInput` is inferred from it): bad fields are clamped or dropped with one warning listing their paths, and only an unusable envelope (bad JSON, unsupported version) falls back to defaults with `ui.presetLoadError` set. Schema v3 adds `layers.colorProfileId` (+ an embedded table in file exports only — share URLs carry the id alone); v4 adds `viewport.colorSpace` (`srgb` / `display-p3`); v7 adds `layers.count`; v8 adds `viewport.canvasHdr` (opt-in `hdr-extended` canvas presentation, see `docs/gpu-bootstrap.md`); v9 adds `timeline` (below). v1/v2 documents migrate to the classic profile and sRGB canvas. See `docs/PRESETS.md`.

### Keyframe timeline (`engine/timeline/`, schema v9, #224)

A preset is a pose; `settings.timeline` (`null` or `{ durationMs, loop, tracks: [{ target, keys: [{ t, value, interp: 'hold' | 'linear' }] }] }`) is a performance over it. `TimelineTarget` is a closed subset of `ParamPath` — per-layer spin rate and opacity, tracer durations/intensities, the three motion values, stamp boost; no structural field (layer count, modes, profile, canvas HDR, graph), and `timeline.test.ts` pins the set against the schema version. `sampleTimeline(doc, ms)` is pure and returns a path-keyed patch. A bad timeline fails the whole preset load (`ui.presetLoadError`) instead of being clamped. State: `ChromashiftState.timeline` (`document`, `transport: 'stopped' | 'playing' | 'paused'`, `positionMs`, `epoch`); a loaded timeline is always stopped. **Only transport changes dispatch**: `useAnimationLoop` posts the timeline in `RenderLoopInput.timeline` (null while stopped); the render service advances its own playhead one frame interval per drawn frame in `animation-angles`, re-seats it only when `epoch` changes, lays the patch over its frame (`applyTimelinePatchToRendererState`, held field-for-field to `buildRendererState` by a test) and over the angle clock's rates (`timelineExtensions`), and publishes the position as telemetry (`useTimelinePosition`) — only `TimelineSeek` subscribes. Video export samples frame `n` at `n / fps` through `applyTimelinePatchToState` (`withParam`). Share URLs drop a timeline past `TIMELINE_URL_BUDGET_CHARS`. See `docs/PRESETS.md`. Kiosk attract drift is still its own modulator (`kioskMode.ts`); moving it onto a built-in timeline is follow-up work.

### Parameter registry (`state/params.ts`)

Every numeric session setting has a dotted path that is the same in the preset schema and in `ChromashiftState` (`tracers.aboveIntensity`, `layers.extensions.7`). `ParamPath` — the automatable subset — and `NumericSettingPath` — all of them — are **types generated from `settingLeavesSchema`** in `settingsSchema.ts`; a leaf is a parameter unless its `num()` says `automatable: false` (layer count, modes, resolution scales, inspector view, …, each with a reason). There is no hand-kept list: `params.test.ts` pins the two lists, so a new numeric leaf fails that test until it is classified.

- `paramSpec(path)` / `listParams(layerCount)` — range, default, curve, label and unit; per-layer parameters are listed once per layer of the session.
- `getParam` / `withParam` — pure read / write with structural sharing; `withParam` coerces exactly as a preset load would and never grows a per-layer array past `layers.count`. The reducer's `param/set` action is `withParam`.
- `sliderProps(path)` — `min`/`max`/`step` for a panel slider; the panels spread it instead of repeating literals.
- MIDI bindings target any `ParamPath` (`paramFromUnit` maps CC 0–127 along the curve); the Reactive panel lists every parameter for MIDI learn. The kiosk attract drift (`engine/kioskMode.ts` `attractValues`) writes through `setParam` too.

### Kiosk / gallery installation

`?kiosk=1` enables installation mode (see `docs/KIOSK.md`): hides NUNIF chrome, forces autoplay + attract parameter drift, large bottom remote, fullscreen + wake lock (`useKioskMode.ts`), and **Esc** to restore panels. Breadcrumb: `window.kioskMode`. WebXR Phase-0 spike (`docs/WebXR.md`): `window.xrAvailable`, immersive VR via WebGL bridge — mutually exclusive with kiosk.

### Compare / multi-view

Dual 2-up, swipe split, and quad analytical grid are shipped on WebGPU (see [docs/COMPARE_VIEWS.md](docs/COMPARE_VIEWS.md)). Shared types/helpers: `src/engine/compareViews.ts` (`CompareLayoutMode`, `QUAD_VIEW_CELLS`, `effectiveLayerScaleForMultiView`, `multiViewPerformanceNote`). The WebGL diagnostic backend supports single-view only.

### Local Image Library (drag-and-drop)

Dropping image files (or whole folders) anywhere on `#chromashift-container` persists them to IndexedDB (`src/engine/library/LocalLibrary.ts`, db `chromashift-library`) — labels, dimensions, and a small WebP thumbnail alongside the original bytes — so the personal library survives page reloads without any server upload. `src/engine/library/fileDrop.ts` flattens a drop's `DataTransfer` (including nested folders, via `webkitGetAsEntry`) into a plain `File[]`; `useMediaHandlers.handleDropFiles` writes them to IndexedDB and appends `ImageEntry`s carrying a `localId` and a `blob:` URL — the corpus, image strip, and texture pipeline don't otherwise distinguish local from remote entries.

`CorpusBrowser` shows a LOCAL/REMOTE badge per entry (using `thumbUrl`, not the full-res `url`, to avoid decoding full images just for a 144px thumbnail) and a "Clear Library" button that wipes IndexedDB and drops every `localId`-tagged entry from the corpus. Local and remote entries are the same `ImageEntry` shape all the way through the browser — virtualization, search, and the badge all read the one list.

### Corpus browser (`components/CorpusBrowser.tsx`)

`public/images.json` ships ~3.1k entries, so the panel is windowed rather than flat (issue #168 — it used to mount 3137 DOM subtrees and fire 3137 image requests the moment it opened):

- **Virtualized.** `@tanstack/react-virtual`'s `useVirtualizer({ horizontal: true })` renders the visible window plus `OVERSCAN` cards on each side. The virtualizer lives in the `VirtualCardRow` leaf because `useVirtualizer` is a library the React Compiler cannot memoize around (`react-hooks/incompatible-library`); keeping it there would leave the header and search index compilable. The compiler itself is **not** enabled — only the `react-hooks` v7 lint rules are — so today the memoization is the manual discipline under "Subscription model". Enabling it needs `render-churn.spec.ts` stable first, and an audit of components that read mutable `window` breadcrumbs during render (`CanvasHdrNote`, the HDR toggle in `ViewportPanel`), which the compiler would be free to memoize. It receives the scroll element *through state* (a callback ref), not a ref object: a child's mount effect runs before an ancestor's ref is attached, so a ref object is still `null` when the virtualizer first looks for something to observe.
- **Mounted only while open.** `ImageStrip` renders `CorpusBrowser` only when the strip is open, so a closed browser costs no observers and no index — and `ImageStrip` itself keeps rendering as rarely as `e2e/render-churn.spec.ts` demands.
- **Thumbnails are guarded, not just lazy.** Every `<img>` carries `loading="lazy" decoding="async"`, but the actual `src` is withheld until an `IntersectionObserver` says the card has stayed on screen for `THUMB_SETTLE_MS`. Flinging the strip therefore does not queue a request per card swept past.
- **Searchable.** `engine/library/corpusIndex.ts` precomputes a display label and a lowercased `label + url` haystack per entry once per corpus identity (`buildCorpusIndex`, memoized on the array); `filterCorpusIndex` then does one pass of AND-ed substring terms. It returns *corpus* indices, so a click in a filtered view still selects the right entry.
- **`localCount` is derived in the reducer.** `media.localCount` is recomputed by `chromashiftReducer` whenever `media.imageList` is replaced (`countLocalEntries`), so the browser never scans thousands of entries per render.

`e2e/corpus-browser.spec.ts` pins all of this against a stubbed 3137-entry corpus (`stubLargeCorpus` in `e2e/helpers/mockCorpus.ts`).

### Corpus manifest (`engine/library/corpusManifest.ts`)

The manifest is ~360 kB fetched before the first frame. `fetchCorpusManifest` keeps the parsed entries in IndexedDB (db `chromashift-corpus`) alongside the response's `ETag`/`Last-Modified`, and revalidates on the next visit with `If-None-Match` / `If-Modified-Since` and `cache: 'no-cache'`. A 304 — or a 200 whose ETag matches what was stored, which is what the browser returns when it satisfies the revalidation from its own HTTP cache — reuses the cached entries and skips the parse. Every cache path is best-effort: no IndexedDB, no validators, a storage error, or a dead network all degrade to a plain fetch (or to serving the last good copy), never to a failed boot. `TextureManager.fetchImageList` remains on the renderer contract for direct callers, but the boot path goes through the cached loader.

Because local entries are ordinary `blob:` URLs, `TextureManager`/`WebGLTextureManager` need no special-casing to decode them (no CORS, unlike some remote hosts). `evictExcept(keepUrls)` runs after each texture swap in `useImagePlayback` (and `handleLoadSpecificImage`): local `blob:` textures outside the keep set are destroyed immediately so switching away frees GPU memory and switching back re-decodes from the resident IndexedDB blob on demand. Remote `http(s)` and other cached keys follow LRU eviction against an estimated mip-chain byte budget (256 MB default) and a hard entry cap (12 default); the keep set is the current source URL plus the reference image URL. Compare layouts share one decoded texture per URL via the orchestrator's single texture manager. Breadcrumbs: `window.textureCacheSize` and `window.textureCacheBytes`.

### Live Source (camera / screen share / video file)

A webcam feed, shared screen, or looping local video file can drive the main composite in
place of a still image — same rotating layers, tracers, and audio-reactive/MIDI modulation.
`LiveSourceManager` (`src/engine/live/LiveSource.ts`) owns one `HTMLVideoElement` fed by a
`MediaStream` or file; `TextureManager`/`WebGLTextureManager.updateVideoTexture()` re-upload
the current frame into a texture reused across calls (recreated only on resolution change, no
mip chain) so memory stays stable over long sessions. `useLiveSource` (`src/hooks/useLiveSource.ts`)
registers a `sources`-phase task on the frame clock (see "Frame clock" below) for per-frame
upload; the render service measures the frames' luminance once a second itself and reports it
as telemetry (`useLiveLuminance`), never through the reducer. The hook publishes `window.liveSourceActive` /
`window.liveSourceKind` / `window.liveSourceFps` breadcrumbs. `media.liveSource` is
runtime-only state — never serialized into presets, so a shared preset URL never silently
requests camera/screen access. See [LIVE_SOURCE.md](docs/LIVE_SOURCE.md).

### Upscaler (lazy-loaded)

`Upscaler` (`src/engine/upscale/Upscaler.ts`) wraps two Web Workers, both created lazily via `new Worker(new URL('./*.worker.ts', import.meta.url), { type: 'module' })` inside the "Upscale Source" / "Upscale Output" click handlers (`src/hooks/useMediaHandlers.ts`). Vite emits each worker as its own chunk, so neither TF.js nor onnxruntime-web is fetched on initial page load — only after the user actually invokes an upscale. `npm run build` runs `check:dist`, which asserts `dist/` contains no `ort-wasm*.wasm` and that `dist/assets/index-*.js` has no `tfjs`/`ort-wasm` references.

- **`upscaler.worker.ts`** — TF.js Real-ESRGAN / Real-CUGAN. Model weights are **not** bundled. `VITE_UPSCALER_BASE` (`https://js.1ink.us`, committed in `.env.production`; `check:dist` fails the build if it did not reach the bundle) points at the `realesrgan/` and `realcugan/` model trees; unset, upscaling throws.
- **`nunif.worker.ts`** — onnxruntime-web swin_unet (waifu2x). Model ONNX files default to `NUNIF_DEFAULT_BASE` in `Upscaler.ts`; override with `VITE_NUNIF_BASE` to self-host `models/swin_unet/` and `models/utils/`. The ORT wasm runtime is **not** bundled in `dist/` — Vite resolves `onnxruntime-web-use-extern-wasm` (see `vite.config.ts`) and the worker loads `ort-wasm-simd-threaded.{mjs,wasm}` at runtime from jsDelivr at the **installed package's exact version** (`__ORT_WEB_VERSION__`, defined in `vite.config.ts`, resolved by `upscale/ortRuntime.ts`) — the glue must be the release the bundled JS shipped with, or ORT dies with `_OrtGetInputOutputMetadata is not a function` (a hand-mirrored 2024 copy did exactly that, #269). `VITE_NUNIF_ORT_WASM_BASE` overrides it for a self-hosted mirror you keep at the same version. A failed job is shown in the Upscale panel (`ui.upscaleError`, `data-testid="upscale-error"`), not just `console.error`.

Both workers speak `UpscaleWorkerProtocol` (`src/engine/workers/upscaleProtocol.ts`) over the shared worker channel (see *Worker RPC* below), so a job always settles: a worker that crashes mid-job (an OOM on a large tile, a chunk that failed to load) rejects the job and clears `isBusy()`, and the next click spawns a fresh worker. `upscaler.worker.ts` picks its TF.js backend once per worker and keeps one model resident, disposing it when the model changes. Both workers cache downloaded models (`upscaler.worker.ts` in IndexedDB, browser HTTP cache for `nunif.worker.ts`) and post a `"Downloading model…"` progress message only on an actual first-time fetch, not on cache hits.

### Worker RPC (`engine/workers/rpc.ts`)

All five workers — `analysis.worker`, `motion.worker`, `upscaler.worker`, `nunif.worker`, `render.worker` — sit behind one typed channel rather than hand-rolled `postMessage` protocols. Each worker exports a protocol type (`{ method: (req) => res }`, e.g. `MotionProtocol`) and registers handlers with `exposeWorkerRpc(self, handlers)`; its host calls `createWorkerRpc<Protocol>(factory, { label })` and `rpc.call(method, req, { transfer, onProgress, timeoutMs })`. The channel owns id correlation, typed progress, transfer lists in both directions (`ctx.transfer(…)` in a handler), and settlement: a handler that throws rejects that call alone; a worker-level `error` rejects every call in flight and drops the worker, so the next call spawns a fresh one; a `messageerror` rejects every call in flight; `terminate()` rejects what is pending. The worker is constructed on the first call, so creating a host never fetches its chunk. The hosts keep their own policy on top — `analysisWorkerHost` / `motionWorkerHost` still fall back to the in-process lane permanently after the first failure, which is what the `wasm-worker` → `wasm-inline` breadcrumbs report. Beyond calls, a channel carries **notifies** (`rpc.notify`: fire-and-forget, ordered with the calls around it — the render loop's `set-loop` and `resize`), **events** from the worker (`exposeWorkerRpc` returns an emitter; the host subscribes with `rpc.on` — breadcrumbs, telemetry, errors) and `rpc.onCrash`. Tests drive hosts through `workers/testing.ts` (`ScriptedWorker` to script replies and crashes, `LoopbackWorker` to run real handlers over a `MessageChannel`).

### Render transport (`engine/render/`)

The WebGPU renderer runs in a module worker on a transferred `OffscreenCanvas` (#253), so a long task on the page drops no frames. `RenderService` is the renderer — probe, device gate, orchestrator and slots, source decode and upload, image analysis, the live loop and its angle clock, readbacks, export — and runs either in `render.worker.ts` on the worker's own `FrameClock` (its `requestAnimationFrame`, or a `setTimeout` pacer) or in-process on the page's clock, behind the same `RenderProtocol`: **one class, two transports**. Hooks never hold a renderer; they call `refs.renderHostRef.current` (`RenderHost`), which picks the transport once per page before the first boot and is the page's whole view of the renderer.

- **Transport choice** (`render/transport.ts`): `?renderer=webgl` (and WebXR) → main; **`?renderer=main`** → WebGPU on the page (the forced flag); otherwise the worker when the **`render-worker`** capability holds (`graph/capabilities.ts`: the page half — `Worker`, `OffscreenCanvas`, `transferControlToOffscreen`, `navigator.gpu` — checked on the page, the worker half by a `probe` call into a render worker: `navigator.gpu`, an `OffscreenCanvas` `webgpu` context and an adapter there). Never assumed by browser: anything short of a yes is the main transport. Breadcrumbs: `window.renderTransport` (`worker` / `main`), `window.renderTransportReason`, `window.gpuDevicesAcquired` (devices the page has had, counted where the device lives); the Diagnostics panel shows the transport and its reason.
- **What the page sends**: `set-loop` with the store's frame description (`buildRenderLoopInput`, coalesced per task); canvas sizes (`sizeCanvas` + `flushResize`, since a transferred element no longer says); source loads (the service fetches and decodes); live frames as transferred `VideoFrame`s; reactive modulation from the page's `sources` phase (`reactive-forward`).
- **What comes back**: forwarded breadcrumbs (`diagnostics.ts` `forwardDiagnostics` — the page's `window.*` keys are the same on both transports), `telemetry` (angles and timings into `renderTelemetry`), `runtime-error`, `perf-degrade`, `motion-demand`; readbacks by transfer.
- **Video export** goes through `ExportRenderer` (`types/RendererContracts.ts`, `RenderHost.exportRenderer()`): each frame is a readback on either transport, and on the worker an `export-frame` steps the worker's clock offline, so the file is the same.
- **`window.__renderDebug`** (armed by `?renderDebug=1` or `localStorage['chromashift:renderDebug'] = '1'`): `readPresentedFrame(slot)`, `loseDevice()`, `frameTimeline()` — how specs read canvas pixels, lose the device and time frames without patching page prototypes, which cannot reach a worker.

See [docs/gpu-bootstrap.md § Render transport](docs/gpu-bootstrap.md#render-transport).

### Viewport Modes

`src/engine/viewModes.ts` defines `MAIN_VIEW_MODES` (composite, full-res tracer, source/reference/previous image, individual layers, coincidence heatmap, compare split-views, stamp diagnostics). The Viewport panel (`ViewportPanel.tsx`) additionally offers two mutually-exclusive display transforms layered on top of the composite view:

- **Quarter Zoom** (`viewportQuarterZoom`) — crops and scales the main canvas to just its bottom-left quarter, for inspecting fine detail at effectively higher resolution.
- **Half Overlay** (`viewportHalfOverlay`) — overlays the canvas's top and bottom halves on top of each other.

Both are disabled while viewing the full-res tracer or any non-composite view mode.

On WebGPU every view mode but the composite is drawn by `TracerInspectPass` from whichever encoder drew the frame — by default from the graph's named outputs, at the frame's layer count (docs/PASS_GRAPH.md § *Named outputs*). The live frame draws `mainViewMode`; an export draws the processed composite (`composite`), the full-res tracer (`tracers`) or the session's view with its tracers zeroed (`layers`).

### Preview strip & view hierarchy

The floating **Original / Separated / Tracer** thumbnails (`PreviewStrip.tsx`) are
**stationary reference frames** at panel preset angles (`layers.angles`). Only the
**main viewport canvas** (`mainCanvasRef`) animates layer rotation.

| Preview | Objective | Implementation |
|---------|-----------|----------------|
| **Original** | Raw decoded source | 2D `drawImage` (`previewOriginalRef`) |
| **Separated** | Colour-band mapping, no tracers | `StationaryPreviewRenderer` (a pass-graph executor of its own, at the session's layer count) / `useStationaryPreviews` |
| **Tracer** | Coincidence map at preset angles | Isolated persistence warmup + tracers pass (`previewTracerRef`) |
| **Main canvas** | Live rotating composite + tracers | `mainCanvasRef` swapchain render |

Full spec: **[docs/PREVIEW_VIEWS.md](docs/PREVIEW_VIEWS.md)**. Compare layouts:
**[docs/COMPARE_VIEWS.md](docs/COMPARE_VIEWS.md)**.

The tiles sit in a row of their own (under the stage in portrait or a narrow window, in a rail
beside it in landscape) — never over the canvas (#270, *Page layout*). Their canvases are
`STATIONARY_PREVIEW_SIZE` (256) square and drawn 1:1; CSS scales them to the tile. The WebGL
backend refreshes Separated and Tracer only while paused, so while it plays those tiles carry an
"Updates while paused" chip.

### Page layout, responsive chrome & load states (#270)

`#chromashift-container` is one CSS grid, not a canvas with chrome floating over it:
columns `panel | stage | preview rail`, rows `banner · top bar · stage · previews · bottom bar`
(`AppUI.tsx`). Empty `auto` tracks collapse, so kiosk mode (no chrome) leaves the stage the whole
window. The WebGL canvas and the WebGPU swapchain are sized to the **stage** cell
(`useCanvasResize`), not the window. Regions carry `data-region` (`panel`, `banner`, `topbar`,
`stage`, `previews`, `bottombar`) — the layout audit keys on them.

- **Breakpoints** are Tailwind's `sm` (40rem) plus two custom variants in `index.css`: `rail`
  (`landscape and width >= 40rem` — the previews move to a side rail) and `short` (`height < 32rem`
  — a landscape phone: compact banner). `--preview-tile` derives the rail tile size from the height.
- **Control panel** (`overlay/NunifOverlay.tsx`): a grid item at `sm`+, a full-height drawer below
  it (`max-sm:fixed`, and the chrome behind it is `max-sm:invisible`, so it cannot be tabbed to).
  It starts collapsed on `(width < 40rem), (height < 32rem)` (`chromeLayout.ts`), so a phone opens
  on the whole canvas. `ControlsToggle` is a native `<button>` (mouse, touch, Enter/Space) with
  `aria-expanded`/`aria-controls`; it lives in the panel header when open and the top bar when
  collapsed, and focus follows it across that move.
- **Target size and names**: every control is at least 24×24 CSS px (WCAG 2.2 AA 2.5.8) — a
  `@layer base` floor at the end of `index.css`, sliders with a 1.5rem hit area over a thin track —
  and has an accessible name (`sliderProps()` returns `aria-label`; icon buttons carry `aria-label`).
- **Telemetry is opt-in**: the CPU-ms / collision badge mounts only with Diagnostics → HUD on.
- **Load states** (`engine/loadStatus.ts`): an external store (like `telemetryStore`) the loading
  hooks write and the leaf `LoadStatusNotice` reads — renderer starting, image list loading or failed,
  current image slow (> 700 ms) or failed. A failure is a `role="alert"` card with **Retry** (a handler
  the hook registers with `registerLoadRetry`, so no callback goes through props) and, for an image,
  **Try another image**. Messages come from `engine/loadFailure.ts` (HTTP status, host, "not
  reachable", "not valid", never a raw `blob:` URL). Non-blocking notices (a refused pipeline, a bad
  `?img=`, a dropped non-image, files that could not be stored) go in the `Notices` banner row with
  Dismiss; the field behind them is `media.specificError`. A click on **Upscale Source** before
  the renderer is ready, and a file picked before it, answer "The renderer is not ready yet" rather
  than doing nothing. An upscale job that throws keeps its message in the Upscale panel
  (`upscaleError`, `role="alert"`) through `describeUpscaleFailure` — an unconfigured model base, a
  model host's HTTP status, a worker that did not start or a network failure each get a sentence a
  visitor can act on; an unrecognised error keeps its own text.
- **Fatal GPU errors** (no adapter, device or context lost, failed boot — `isFatalGpuError`) are the
  `GpuErrorOverlay` modal (`role="alertdialog"`, focus moved into it) and `AppUI` makes the rest of
  the page `inert` behind it; a refused pipeline is only a notice.
- **Keyboard**: DOM order is tab order, so `AppUI` renders the panel, the banner row, the stage,
  the bars and the previews in reading order. The global Space = pause shortcut skips a focused
  button, link or summary (`hooks/keyboardTargets.ts`) — it used to `preventDefault()` there and
  so blocked Space on every button.
- **Canvas resolution**: the backing store is the canvas's CSS size × `devicePixelRatio`
  (`useCanvasResize`), verified at DPR 1 and 2 by `e2e/canvas-dpr.spec.ts`. There is no cap, on
  purpose: the canvas is square-fitted to the stage and no taller than 0.95 × the window, so the
  largest side is `0.95 × innerHeight × DPR` — it takes a window taller than ~8600 device pixels
  to pass an 8192 `maxTextureDimension2D`.
- **Metadata**: `index.html` carries a description, Open Graph and Twitter tags; the preview is
  `public/social-preview.png` (1200×630, a capture of the app's output), at the production URL —
  `src/indexHtmlMeta.test.ts` guards the set. The Playfair Display webfont still loads from the
  Google Fonts CDN (`display=swap`, serif fallback, so text shows at once); self-hosting it
  (`@fontsource/playfair-display`) would remove that third-party request.
- **Frame goldens** (`e2e/__golden__`) pin the renderer at a canvas size, and the canvas follows
  the chrome, so the specs that read them call `hideChromeForFrameGoldens` (collapses the chrome's
  grid tracks; the stage is the window, the size the goldens were captured at). The layout has its
  own audit; the goldens stay about the renderer.
- **Evidence**: `e2e/layout-audit.spec.ts` (six viewports × the panel open and closed × every renderer
  session: no hidden or overlapping control, no clipped text, no horizontal scroll, ≥ 24 px, named)
  using `e2e/helpers/layoutAudit.ts`; `e2e/load-states.spec.ts` (each state of the issue's list, with
  `STATES_OUT=<dir>` writing screenshots). `LAYOUT_AUDIT_OUT=<dir>` does the same for the audit.

### Video Export

`src/engine/videoExport/` renders offline frames (independent of the live canvas/animation loop) to produce a WebM or MP4 export at a configurable duration, FPS, resolution scale, and pass mode (composite/tracers/layers). Prefers WebCodecs + mediabunny when available; falls back to MediaRecorder. Driven by `useVideoExport.ts` + `ExportPanel.tsx`. See `docs/VIDEO_EXPORT.md`.

### GPU Image Analysis (Compute)

Optional WebGPU compute shaders accelerate load-time analysis for large (4K–8K) images. The kernels and device plumbing live behind the **`gpu-chores`** facade (`src/engine/compute/chores/`); Chromashift is its reference consumer, and sibling apps (`clip_stacker`, `image_video_effects`, `flac_player`, `mod-player`, `web_sequencer`) depend on the same shapes. `GpuImageAnalysis.ts` is now a thin adapter over the facade's WebGPU lane:

1. **Histogram pass** — BT.709 luminance per pixel → 256-bin atomic histogram on GPU; average luminance derived from the histogram (256-entry readback only).
2. **Classification pass** — writes an `r8uint` band-index mask texture (thresholds in `chores/kernels.ts`, matching `chromashift_engine.cpp` / `bandClassification.ts`).
3. **Layer binding** — mask is fed into existing layer pipelines via `setClassificationMaskTexture()` when `colorMode === 0` (Original CR0P fixed).

**One backend per device.** All three ops share a single `WebGpuChoreBackend` per `GPUDevice`, handed out as ref-counted leases by `src/engine/compute/GpuChoreSession.ts`. `GpuImageAnalysis` and `MotionFieldPass` each *borrow* it rather than constructing one, so the compute pipelines, staging buffers, and bind-group caches exist once per device; `RendererOrchestrator` holds a session-lifetime lease, and the backend is destroyed only when the last holder releases. See `docs/gpu-bootstrap.md` § *gpu-chores*.

The facade dispatches three ops: `image-analysis` (above), `coincidence` (the tracer overlap stamp — GPU-only, the CPU lanes decline it outright; kept for the sibling apps, since Chromashift's own frame no longer runs it — docs/PASS_GRAPH.md § *The compute-fed stamp*), and `motion-field` (the temporal tracer term — see **Persistence / Tracer System** below, and `docs/LIVE_SOURCE.md`). `motion-field` is the one op with a real implementation on *both* lane families: the `webgpu` lane keeps the field a `GPUTexture`, and the `wasm`/`ts` lanes return a small `Float32Array` so the WebGL diagnostic backend and headless CI exercise the same maths (`chores/motionKernel.ts` is the portable reference the WGSL kernel and the C++ `computeMotionFlow` both mirror). It is also the one op with a second, opt-in stage: `motionMode: 'direction'` sets `flow` on the job and the lane solves coarse-to-fine Lucas–Kanade on top of the frame difference. The CPU lanes run that solve in `motion.worker.ts` rather than on the animation thread — lane selection and the breadcrumbs stay on the main thread, only the arithmetic moves.

**Selection order** — encoded once in `CHORE_BACKEND_ORDER` and walked by `runJob({ op: 'image-analysis', prefer: 'auto' })`; `useClassificationMask.ts` calls the facade rather than branching itself:

1. **WebGPU compute** — primary. Requires `renderer.backend === 'webgpu'`, a GPU-resident source texture, and `texture-formats-tier1` on the device: the mask is an `r8uint` *storage* texture, which core WebGPU does not allow. Without the feature the lane declines rather than returning an invalid texture — invalid objects are not exceptions, and binding one drops every frame.
2. **WASM** `computeClassificationMask` — default fallback (CI / headless / flaky Edge or Chrome). Declines unless Engine mode = WASM *and* the module is loaded.
3. **TypeScript** `classifyImageMaskWith` — terminal fallback.

**WebGL2 is deliberately not a lane.** Histogram atomics have no workable GL2 story, and running a compute device *and* a GL context for one analysis is the failure mode the kit exists to prevent. On a WebGL backend no `webgpu` lane is registered at all, so the fallthrough to WASM/TS is structural rather than a runtime check.

A pinned `prefer` (`'webgpu' | 'wasm' | 'ts'`) never slides to another lane — parity tests depend on that. Failures are never silent: `runJob` returns `{ ok: false, reason, attempts }` recording why every candidate declined or threw.

**Device policy**: the WebGPU lane **adopts** the renderer-owned `GPUDevice` from `RendererOrchestrator`. It must never call `requestAdapter`/`requestDevice`. `useClassificationMask` registers the orchestrator's existing lane instance (`GpuImageAnalysis.backend`) rather than constructing a second one, so pipelines and staging buffers stay shared. Each analysis returns a **new** mask texture that the caller owns: `RenderService` destroys the mask it replaces only after every slot has swapped to the new one, and destroys a stale analysis's mask (the image changed, a newer analysis started, the renderer was torn down) without binding it. The lane is split into `webgpuAnalysis.ts`, `webgpuCoincidence.ts` and `webgpuMotion.ts` behind the `WebGpuChoreBackend` facade.

**Breadcrumbs are per-op.** `window.gpuChoreBackend` / `window.gpuChoreReason` record the lane that served the last load-time analysis; `window.motionFieldBackend` / `window.motionFieldReason` do the same for `motion-field`, which runs on the render loop's cadence and would otherwise stamp over the analysis crumb dozens of times a second. `window.motionFieldEnergy` carries the field's mean magnitude — the only number that crosses back to the CPU on the WebGPU lane. `window.motionFieldHasFlow` says whether the field's `gb` channels carry a solved velocity (Stage 2) or the zero vector (Stage 1), and `window.motionFieldFlow` carries the mean velocity over moving cells on the CPU lanes.

**CPU contract**: 256-bin histogram readback only. The mask stays a `GPUTexture` on the GPU lane; never add a full-image readback. The CPU lanes return a `Uint8Array` that the caller uploads into an `r8uint` texture.

**CPU lanes run off the main thread.** The `wasm`/`ts` lanes' work — reading an image's pixels back via `<canvas>.getImageData()` and then classifying every pixel — used to run inline on whatever thread called `runJob()`, which for an 8K source (`8192×8192×4` ≈ 268 MB) meant a synchronous multi-hundred-millisecond stall on the thread driving `requestAnimationFrame`. This mattered precisely in the cases the CPU lanes exist to cover: `?renderer=webgl`, Firefox/Safari (no WebGPU), `?no_gpu_compute`, or a driver where the WebGPU lane declined — i.e. the fallback path janked exactly when it was the one actually running.

`useClassificationMask.ts` now backs the `CpuChoreHost` (`src/engine/compute/chores/types.ts`) with `analysisWorkerHost.ts`, which lazily spawns `src/engine/compute/analysis.worker.ts` — a module worker that owns its **own** loaded instance of the WASM engine (`loadEngine.ts`'s module-scoped state is per-realm, so the worker gets an independently-loaded copy rather than sharing the main thread's) and calls the exact same dispatch functions (`computeImageAverageLuminanceWith`, `classifyImageMaskWith`) against a transferred `ImageBitmap` + `OffscreenCanvas` instead of an `HTMLImageElement` + DOM `<canvas>` (see `PixelSource` in `wasm/imageBytes.ts`) — same math, same inputs, byte-identical mask. The worker loads lazily on the first CPU-lane job, so a healthy WebGPU session never pays for it, and `check:dist` asserts it lands in its own chunk rather than the main bundle. If the worker itself can't be used (construction throws, `createImageBitmap` throws, or it reports an error), the host falls back permanently to an in-process implementation — same thread, same math — so a job is never silently dropped; Vitest and the WASM/TS parity tests use that in-process host (`createChromashiftCpuHost` in `chromashiftHost.ts`) directly.

**Feature detection**: `detectGpuComputeSupport(device)` gates on adapter `maxTextureDimension2D`.

**Kill switch**: `?no_gpu_compute` closes the WebGPU lane and reports itself as the reason (rather than masquerading as a capability problem). WebGL mode skips compute entirely.

**Breadcrumbs** (Chrome-vs-Edge diagnosis): `window.gpuComputeAvailable`, `window.gpuComputeReason`, `window.gpuComputeDiagnostics` (adapter vendor/architecture/device/description, `features`, and compute `limits`), plus `window.gpuChoreBackend` / `window.gpuChoreReason` recording which lane served the last job and why the others did not. For a CPU lane, `gpuChoreBackend` is more specific than the `webgpu`/`wasm`/`ts` enum used for lane-selection logic — it reads `wasm-worker`/`ts-worker` when the analysis worker served the job, or `wasm-inline`/`ts-inline` when it ran in-process (tests, or the worker's own fallback path).

**Parity tests**: `src/engine/compute/chores/runtime.test.ts` covers the fallback order, pinned-lane behaviour, the no-silent-skip contract, and the `wasm-worker`/`ts-inline` breadcrumb labels; `src/engine/compute/chores/support.test.ts` covers detection, the kill switch, and breadcrumbs. `src/engine/compute/chores/analysisWorkerHost.test.ts` exercises the worker-backed host's request/response correlation, concurrent-request id matching, and its fallback-to-inline paths against an injected fake `Worker` (real `Worker`/`OffscreenCanvas` behavior for the worker itself is exercised by two Playwright specs instead, since Vitest's `node` environment has neither: `e2e/analysis-worker-longtask.spec.ts` for the off-main-thread claim, and `e2e/analysis-worker-mask-parity.spec.ts` for byte-identity between the worker and in-process masks). `src/engine/wasm/imageBytes.test.ts` covers the shared-canvas reuse and its per-`document` cache invalidation. `src/engine/compute/goldenMask.test.ts` checks the TS fallback against an f32-accurate port of C++ `computeClassificationMask` on a golden image (exact match, several avgLum values), asserts the WGSL `classify_band()` chain is generated from `BAND_THRESHOLDS`, and bounds the histogram-derived average within one bucket of the exact BT.709 average. `BAND_THRESHOLDS` in `src/engine/math/bandClassification.ts` is the single source of truth for band thresholds — the WGSL threshold chain is generated from it.

### WebGPU MSAA

When `enableMSAA` is true (`sampleCount = 4`):

- Layer pipelines render into a shared `msaaTexture` (4×) and **resolve** into `layerTextures` (always `sampleCount: 1`) so persistence and compositor passes can sample them as ordinary 1× textures.
- The compositor pass writes directly to the swap-chain at 1× (no MSAA resolve on the canvas).
- `setAntialiasing()` recreates pipelines and destroys `msaaTexture`; `ensureLayerTextures()` recreates it when the canvas size changes.

MSAA pipelines must match the render-pass attachment `sampleCount`. A 4× pipeline cannot target a 1× texture without a `resolveTarget`.

### GPU Performance Instrumentation (WebGPU only)

Per-pass GPU timing uses the optional `timestamp-query` feature. At bootstrap, Chromashift requests every adapter-supported entry in `CHROMASHIFT_OPTIONAL_FEATURES` (`gpuOptions.ts`): `timestamp-query`, `rg11b10ufloat-renderable` and `texture-formats-tier1`. Missing features skip the corresponding path (CPU-only HUD, rgba8 internal targets, CPU classification mask). Breadcrumbs: `window.gpuTimestampAvailable`, `window.gpuTimestampReason`.

`GpuTimestampProfiler` (`src/engine/webgpu/GpuTimestampProfiler.ts`) wraps the live render path in `WebGPURenderer`:

1. **Layers** — three colour-band passes (MSAA resolve when enabled).
2. **Motion** — the quarter-resolution motion field, when `tracers.motionMode` is not `off`. The marker is written every frame regardless, so the row reads `0.00 ms` when the pass did not run rather than shifting every row below it.
3. **Motion flow** — the two Lucas–Kanade dispatches, `motionMode: 'direction'` only. Split from **Motion** so switching into `direction` reads as new work rather than as the frame-difference pass regressing.
4. **Persistence** — dual tracer ping-pong + diagnostic texture.
5. **Compositor** — final blend or alternate main-view pass (tracer inspect, layer isolation, etc.).
6. **Readback** — collision-stats blit/copy when queued.

Timestamps resolve into a `QUERY_RESOLVE | COPY_SRC` buffer, then `copyBufferToBuffer` into a `MAP_READ | COPY_DST` readback (`MAP_READ` may only pair with `COPY_DST`). Results appear one frame later. If query/buffer allocation fails or the timestamp period is 0, GPU timing is skipped and the HUD uses CPU `performance.now()` — renderer init must not fail. The Diagnostics panel **Perf HUD** toggle (`output.performanceHudEnabled`) gates all query writes and resolves — when off, there is zero timestamp cost. The HUD shows CPU ms, per-pass GPU ms, an approximate bandwidth model, a 120-frame sparkline, budget warnings (`1000 / fps` ms), and optional auto-degrade (disable MSAA, tracer scale ×0.75, live preview readback off).

WebGL2 reports CPU timing only (`GPU timing N/A` in the HUD). See `docs/webgl-fallback.md`.

### Colour Bands (WGSL Fragment Shaders)

Luminance is calculated via ITU-R BT.709: `0.2126R + 0.7152G + 0.0722B`, scaled 0–255.

Each fragment shader first preprocesses the luminance with values derived from `avgLuminance`:

```
diff      = (avgLuminance / 255) * 32
lightDark = 128 + abs(avgLuminance - 128) / 2
rgb       = lum + lightDark / 2
grey      = avgLuminance
```

Then each shader checks `rgb` against the original cr0p thresholds and outputs fixed RGB colours (not smooth gradients).

| Band | Threshold | Layer | Colour (RGB 0–1) |
|---|---|---|---|
| Grey highlight | `rgb > 229` | 0 | `(grey+(rgb-229))/255` |
| Orange | `209 < rgb ≤ 229` | 0 | `(255, 128-diff, 0)` |
| Red | `193 < rgb ≤ 209` | 0 | `(255-diff, 0, 0)` |
| Border red | `190 < rgb ≤ 193` | 0 | `(255, 0, 0)` |
| Violet | `177 < rgb ≤ 190` | 1 | `(128-diff, 0, 255)` |
| Blue | `161 < rgb ≤ 177` | 1 | `(0, 0, 255-diff)` |
| Border blue | `158 < rgb ≤ 161` | 1 | `(0, 0, 255)` |
| Green | `145 < rgb ≤ 158` | 2 | `(0, 255-diff, 0)` |
| Yellow | `128 < rgb ≤ 145` | 2 | `(255, 255-diff, 0)` |
| Border yellow | `125 < rgb ≤ 128` | 2 | `(255, 255, 0)` |
| Dark / grey | `rgb ≤ 126` | All | `(grey-(rgb-128))/255` |

The `avgLuminance` uniform is computed automatically when an image loads — preferring the GPU histogram when compute is available, otherwise `computeAverageLuminanceWith()` (WASM or TypeScript). Users can still override it with the UI slider.

### Persistence / Tracer System

- **Dual tracers**: There are two independent ping-pong buffers — "Above" and "Below".
  - `tracerAboveDuration` / `tracerAboveIntensity` — short-lived, vivid overlay (default 500 ms, 85 %).
  - `tracerBelowDuration` / `tracerBelowIntensity` — longer-lived base glow (default 2000 ms, 30 %).
- **Decay**: `durationToDecay(ms, fps)` computes a per-frame multiplier so the tracer fades to
  ~10 % brightness over the configured duration (`residualBrightness` in `shared/decay.json`).
  Pixels where **2 or more** layers overlap fade *faster*: the persistence passes raise that
  multiplier to `overlapDecayExponent` (1.5) rather than `idleDecayExponent` (1.0) — one
  threshold at 2+, so a partial and a full overlap decay at the same rate (the full-overlap
  test only affects the diagnostic output). Reference implementation: `effectiveDecay()` in
  `src/engine/math/decay.ts`.
- **Modes**: `tracerMode` can be `0` (combined colours) or `1` (grey highlight).
- **Blend modes**: Both the live layers and the tracers support independent blend modes — Alpha, Add, Subtract, Multiply, Screen.
- **Temporal term (motion)**: everything above is purely *spatial and instantaneous* — the pass
  samples the layer textures at one UV and knows nothing about what changed since the last
  frame. `tracers.motionMode` adds that missing axis, driven by the `motion-field` chore:
  - `off` (default) — no temporal term at all.
  - `boost` — motion multiplies a fresh stamp by `1 + motionGain × magnitude`.
  - `gate` — a stamp survives *only* where the frame changed, which isolates a live subject
    from its background with no segmentation model.
  - `direction` — flow angle drives hue. The velocity comes from coarse-to-fine Lucas–Kanade
    (Stage 2, solved only in this mode); below `MOTION_FLOW_MIN_SPEED` the hue is pinned to
    angle 0, so still regions keep the Stage 1 magnitude tint. See
    [LIVE_SOURCE.md](docs/LIVE_SOURCE.md#optical-flow-stage-2).

  In every non-`off` mode `motionDecayBias` also *slows* decay locally
  (`decayMod × (1 − bias × magnitude)`), so a moving region holds its trail while a static one
  fades normally — that difference is what reads as a comet tail rather than a global fade.
  `motionThreshold` is the noise floor, applied when the field is produced, so sensor grain in a
  dark webcam frame does not light up the whole field.

  **`off` is the pre-motion pipeline, not an equivalent of it.** The motion term is emitted as a
  *separate shader variant* (`emitCoincidenceDecayWgsl(n, { motion: true })`, and its GLSL twin);
  with `off` the renderers bind the original program, the original bind-group layout, and no
  motion texture at all, on both backends. `graph/__golden__/` pins the non-motion emission and
  `shaders/motionPersistence.test.ts` pins the other half — that the variant is opt-in and
  leaves the default emission byte-identical. In the pass graph the term is a `motion` node
  (`[stamp, motion-field source] → decay`), fused into the accumulators; the renderer builds the
  graph per frame with the node only while a mode is selected and a field exists, so `off`
  compiles the golden graph (docs/PASS_GRAPH.md § *The temporal term*).

### State & Animation Loop (`App.tsx`)

**Frame clock (`engine/frame/FrameClock.ts`).** There is exactly one `requestAnimationFrame` loop per thread: the page's, and on the worker transport the render worker's, which runs the render service's tasks (see *Render transport*). Every per-frame subsystem registers a task on the app's `FrameClock` (`refs.frameClockRef`), which runs the phases in a fixed order each tick: **input** (`useReactiveInput`'s `audio-input`: sample the analyser and derive `reactiveModRef`) → **sources** (`useLiveSource`'s `live-source-upload`) → **modulate** (the render service's `animation-angles`: the fps throttle and the angle clock) → **render** (`main-render` for the canvas and compare slot B; `xr-render` while immersive) → **telemetry** (`render-telemetry`, `audio-meters`; each throttles itself). On the worker transport `animation-angles` / `main-render` / `render-telemetry` tick on the worker's clock, and the page's carries `useAnimationLoop`'s `reactive-forward` (**sources**) to hand them the reactive modulation. Anything a later phase reads is written in an earlier phase — never rely on registration order within a phase. A subsystem that is off **unregisters** (reactive input with audio off, no live source, export in progress) instead of spinning as a no-op; with nothing registered the clock requests no frames. While an XR session presents, `WebXrPresenter.enter(clock)` swaps the clock onto the session's frame loop (`xrSessionScheduler`), so every output shares the headset's tick. Video export puts the clock in **offline** mode (`enterOffline`) and `step`s it once per exported frame with `dt = 1000 / fps`, its own `render` task awaited in place of the canvas — the same phases, in the same order, as live. `e2e/frame-clock.spec.ts` asserts one rAF callback per frame (idle and with reactive input on), on WebGL and on both WebGPU transports.

- Default layer spin rates: `[130, 230, 330]` (normalized degrees; wall-clock °/s = value × 30). FPS only changes sampling density — not angular speed.
- Default FPS: 30.
- Auto-play: every `imageChangeInterval` seconds the current image index changes to a random entry from `images.json`.
- Canvas sizing: the main canvas is kept square and sized to `min(95vh, container width, container height)` with `devicePixelRatio` scaling.

## Image Source

Edit `public/images.json` to change the image list:

```json
[
  { "url": "https://example.com/image.jpg", "label": "My Scene" }
]
```

`fetchCorpusManifest` fetches this file at startup and caches the parsed entries in IndexedDB against its ETag; `TextureManager` then caches decoded textures by URL. Bump the file (any content change moves its ETag) and clients pick it up on their next load.

## Code Style & Conventions

- **Linting**: ESLint v9 flat config (`eslint.config.js`). Extends `@eslint/js/recommended`, `typescript-eslint/recommended`, `react-hooks/flat/recommended`, and `react-refresh/vite`, plus four type-aware rules (`parserOptions.projectService`, so every linted file must belong to one of the tsconfig projects): `no-floating-promises`, `no-misused-promises`, `await-thenable`, and `switch-exhaustiveness-check`. GPU lifecycle is promise-shaped (`requestDevice`, `mapAsync`, `onSubmittedWorkDone`, `device.lost`), and a dropped promise is a dropped error — mark a deliberate fire-and-forget with `void`. An async handler a component calls from a DOM event is typed `() => Promise<void>` in its props and voided at the DOM edge (`onClick={() => void onExportVideo()}`), not wrapped in `buildOverlayProps.ts` (that would break reference stability), and must catch and report its own errors.
- **Dead code**: `knip` (`knip.json`, CI `web` job) fails on unused files, exports, dependencies and duplicate exports. Tests count as users. Entries beyond what its Vite/Vitest/Playwright plugins find: `scripts/*.mjs` and `src/engine/compute/chores/index.ts` (the `gpu-chores` public surface sibling apps import, so its exports are not checked). Exported types used in their own file are allowed; values are not — drop the `export` instead. An intentional second name for one value (the `*_WGSL` / `*_GLSL` literal aliases) is tagged `@alias`.
- **TypeScript**: Strict mode is enabled, plus `noImplicitOverride` and `noUncheckedIndexedAccess` in `tsconfig.app.json`. For an index the compiler cannot prove in range, prefer restructuring (iterate entries, a tuple type) or a real guard; use `!` only when the index is in range by construction, and keep guards out of hot per-pixel loops. Four project references are used:
  - `tsconfig.app.json` — compiles `src/` except `src/headless/`, includes `vite/client` and `@webgpu/types`.
  - `tsconfig.headless.json` — compiles `src/headless/` (and what it imports) with `@types/node` added: the Node-only renderer and CLI, so browser code never sees Node globals.
  - `tsconfig.node.json` — compiles `vite.config.ts` and `vitest.config.ts`, includes `@types/node`.
  - `tsconfig.e2e.json` — type-checks `e2e/` and `playwright.config.ts` (Playwright itself only strips types), so a spec reading a renamed breadcrumb fails `tsc -b`.
- **Breadcrumbs**: every `window.*` breadcrumb is declared once, in `ChromashiftDiagnostics` (`src/engine/diagnostics.ts`), and the `Window` type is augmented from it. Publish with `publishDiagnostic(key, value)` / `publishDiagnostics({…})` (no-ops without a `window`, so no guard is needed); never cast `window` to add a field. A new breadcrumb must also be listed in `DIAGNOSTIC_KEYS` (the build fails until it is), and `diagnostics.test.ts` fails on a cast, a direct `window.<key> =` assignment or a `declare global` `Window` block anywhere else in `src/`. Specs read them as plain `window.x` inside `page.evaluate` (typed) or through `e2e/helpers/diagnostics.ts` (`readDiagnostic`, `waitForDiagnostic`). Test-only globals a spec installs itself (`__longTasks`, `__e2eStall`) are declared in that spec.
- **Styling**: Tailwind CSS utility classes are used inline in JSX. Custom gold/glass theme variables and animations live in `src/index.css`.
- **File naming**: PascalCase for components and engine classes (`App.tsx`, `WebGPURenderer.ts`), camelCase for utilities and hooks.
- **Imports**: `type` imports are used where appropriate (`verbatimModuleSyntax` is enabled).

## Testing Strategy

Chromashift has three test tiers. CI runs them on every push/PR: `.github/workflows/ci.yml` for the web side, `.github/workflows/wasm.yml` for the C++ engine (path-filtered to its inputs).

| Tier | Command | Scope |
|------|---------|-------|
| **Vitest** | `npm test` | Unit tests in `src/**/*.test.ts` — math (`decay`, `rotation`, `bandClassification`), state (`serializeSettings`, `settingsSchema`, a `fast-check` property test over `deserializeSettings`, `presetUrl`), engine (`blendModes`, `adapter` / `canvasConfig` / `gpuErrors` / `gpuOptions` (GPU bootstrap), `render/` (`transport`, `RenderHost` over a scripted worker, `RenderService` on fake deps), `goldenMask`, `kioskMode`, `compareViews`, `GpuTimestampProfiler`, `colorProfile`, `colorProfileLibrary`, `buildRendererState`, video export, reactive modulation) |
| **Vitest (DOM)** | `npm test` | `src/**/*.dom.test.tsx` only, on happy-dom through React Testing Library (vitest project `dom`; everything else stays on the `node` project, so an engine test cannot lean on a DOM by accident). `src/test/renderAppHook.tsx` renders a hook under the real ref bundle and store, so a test drives it with real actions and reads real state back. Per-frame hooks are stepped deterministically with the frame clock's offline mode (`frameClockRef.current.enterOffline()` + `step(dt)`). Covered: `useAnimationLoop` (through an in-process `RenderHost`, the main transport, booted on a fake orchestrator), `useReactiveInput` (mic and MIDI classes faked), `useKioskMode`, `usePresets`. `npm run test:coverage` adds a v8 coverage report |
| **Playwright** | `npm run test:e2e` | E2E specs under `e2e/`. **`chromium` project** (`npm run test:e2e:webgl`): WebGL smoke (`smoke.spec.ts`), preset URL hydration (`preset-url.spec.ts`), kiosk (`kiosk.spec.ts`), viewport transforms (`viewport-transforms.spec.ts`), colour profiles (`color-profiles.spec.ts`), corpus browser windowing/search/manifest caching (`corpus-browser.spec.ts`), the layout audit at six viewports (`layout-audit.spec.ts`; also run in `chromium-webgpu`), the load / error states (`load-states.spec.ts`), the panel's collapse and telemetry opt-in (`chrome-controls.spec.ts`), canvas resolution at DPR 1 and 2 (`canvas-dpr.spec.ts`; also in `chromium-webgpu`), WebGPU hard-fail policy (`webgpu-hard-fail.spec.ts`), the WASM engine loading on the page and in both workers (`wasm-engine.spec.ts`, `window.wasmEngineState` / `wasmEngineWorkers`). **`chromium-webgpu` project** (`npm run test:e2e:webgpu`, `--enable-unsafe-webgpu`): WebGPU smoke (`webgpu-smoke.spec.ts`), compare dual/swipe/quad (`compare-*.spec.ts`), v2 compare preset URL (`preset-compare.spec.ts`), export readback on a forced `bgra8unorm` canvas (`webgpu-bgra-export.spec.ts`; run with `--workers=1`), **Retry GPU** after a simulated loss on both render transports (`webgpu-device-loss.spec.ts`), the render transport — its choice, the Diagnostics readout, a stalled main thread dropping no worker frames (`render-transport.spec.ts`) — and the same video file from both transports (`video-export-transport.spec.ts`); `frame-clock.spec.ts` and `render-churn.spec.ts` run here on both WebGPU transports and in `chromium` on WebGL. **`firefox` / `webkit` projects** (`npm run test:e2e:browsers`): `webgpu-smoke.spec.ts` + `graph-executor.spec.ts` on each browser's own WebGPU. Tests skip when the build has no `navigator.gpu` or Firefox explicitly blocklists WebGPU; SwiftShader frame goldens become a content check. Opt-in screenshot specs: `opacity-test.spec.ts`, `renderer-parity.spec.ts` (`RECORD_SCREENSHOTS=1`). Install browsers once: `npx playwright install --with-deps chromium` |
| **Release smoke** | `npm run release:smoke -- [<base-url>]` | `e2e/release/` under `playwright.release.config.ts` (projects `release-webgpu`, `release-webgl`, opt-in `release-upscale`): every core flow against `vite preview` or **any deployed URL** (no server for a remote one), behind a gate that fails on any console error, page error, failed request, HTTP >= 400, redirect or wrong Content-Type, with per-scenario allowlist entries that need a reason; asserts the live `version.json` is the expected clean SHA. `npm run release:report` turns a run into the State of the App report. See [docs/RELEASE_SMOKE.md](docs/RELEASE_SMOKE.md) |
| **Vitest (GPU)** | `npm run test:gpu` | `src/**/*.gpu.test.ts` (vitest project `gpu`, opt-in via `CHROMASHIFT_GPU_TESTS=1`, so `npm test` needs no Vulkan): the real renderer in Node on Dawn's `webgpu` package. The **canonical pixel goldens** (`src/headless/__golden__/`: the default graph at 1/3/7/10 layers and every starter / shape preset, pixelmatch at the E2E tolerance) and the browser's `e2e/__golden__` frames reproduced byte-for-byte, both on Playwright Chromium's SwiftShader Vulkan; a boot-and-draw check on the system driver (lavapipe on CI). See `docs/HEADLESS.md` |
| **C++ host** | `npm run test:cpp` | `cpp/tests/test_engine.cpp` via `g++` — band ladder vs the original linear scan, bulk-kernel/single-pixel parity, luminance, decay and motion-flow math against the engine's scalar path; no Emscripten required |
| **C++ SIMD128** | `npm run test:cpp:simd` | The same suite built with `em++ -msimd128` and run under Node — the code the browser runs — then `cpp/tests/simd_parity.cpp`: the SIMD engine and a `CS_FORCE_SCALAR` copy linked into one module and compared **bit for bit** on every kernel, at odd sizes and on NaN/denormal/extreme inputs. Needs emsdk |
| **C++ sanitizers** | `npm run test:cpp:asan`, `npm run test:cpp:simd:asan` | The suite under ASan + UBSan, scalar (host g++) and SIMD128 (`em++ -fsanitize`, under Node — the host build never compiles a `CS_HAS_SIMD` block). Built with `-fno-sanitize-recover=all`, so the first finding fails the run (UBSan's default is to print and exit 0). `make -C cpp test-sanitizer-selftest` and the self-test inside `test-simd-asan` prove each sanitizer aborts on a deliberate signed overflow / heap overflow / out-of-bounds `v128` load. CI: `wasm.yml`'s `sanitizers` job, on engine changes and nightly |
| **WASM perf gate** | `npm run bench:wasm -- --assert` | Runs every bulk kernel of the committed `public/chromashift_engine.wasm` over a deterministic 3841×2161 golden image (odd on purpose, so the scalar tails run) and fails below the throughput floors in `public/wasm-benchmark-core.mjs` — catches a silent loss of the SIMD128 path — and checks both mask kernels against the scalar `classifyPixel` export. Same image and floors as `/wasm-benchmark.html` |

### CI job matrix

| Job | What it runs |
|-----|----------------|
| `guard` | Blocks `dist/` and accidental secrets in PR diffs |
| `web` | `npm run lint`, `npm run knip`, `npx tsc -b`, `npm run build`. Every job runs on `ubuntu-24.04` (not `ubuntu-latest`: the image moving to 26.04 broke Playwright's browser install, #268) with Node from `.nvmrc` |
| `unit` | `npm run test:coverage` (Vitest + v8 coverage): the totals go to the job summary (`scripts/coverage-summary.mjs`) and the HTML report is the `coverage-html` artifact. Reported, not gated — no threshold yet |
| `shaders` | `node scripts/validate-shaders.mjs --require-glslang`: dumps every WGSL/GLSL variant (`shaderBindings.test.ts`), then `naga` + `glslangValidator` (naga-cli pinned and cached) |
| `e2e` | `npx playwright test --project=chromium` (WebGL smoke, preset URL, kiosk) |
| `e2e-preview` | `npm run build`, then `PW_SERVER=preview npx playwright test --project=chromium-preview`: the WebGL smoke and the WASM engine spec against `vite preview`, so the minified bundles, the closure-compiled glue, the ES-module worker chunks and `base: './'` are loaded by a browser (the other E2E jobs use the dev server) |
| `release-smoke` | `npm run build`, then `npm run release:smoke -- --stub-corpus --report` against `vite preview` (remote corpus images answered locally): every core flow in WebGPU (SwiftShader) and WebGL behind the console/network gate. The Deploy workflow runs the same suite (plus the upscalers, on staging) against the URL it just deployed |
| `e2e-webgpu` | `npx playwright test --project=chromium-webgpu` (`--enable-unsafe-webgpu` + SwiftShader Vulkan) |
| `headless` | Mesa lavapipe + ffmpeg + Playwright Chromium (for its SwiftShader ICD), `npm run test:gpu`, then the CLI smoke: a 90-frame `examples/cr0p.json` `.mp4` (frame count checked with ffprobe) and a still, uploaded as the `headless-out` artifact |
| `e2e-webgpu-browsers` | **Non-blocking** (`continue-on-error`, until green twice): `npx playwright test --project=firefox` on `windows-latest`, `--project=webkit` on `macos-latest`, each where the browser ships WebGPU |

`ci.yml` has no C++ job. The engine is built and tested by **`wasm.yml`** alone, on any change to `cpp/**`, `shared/*.json`, `scripts/codegen-*.mjs`, the bench, or the committed artifacts:

| Job (`wasm.yml`) | What it runs |
|-----|----------------|
| `host-tests` | `npm run test:cpp:werror` (g++, no emsdk) |
| `sanitizers` | `make -C cpp test-sanitizer-selftest`, `npm run test:cpp:asan`, then (with the pinned emsdk) `npm run test:cpp:simd:asan`. Also runs nightly (`schedule`), as does the whole workflow |
| `wasm` | installs the emsdk pinned in `cpp/emsdk.version` + `make -C cpp check` (pin) + `make -C cpp verify-exports` + `npm run test:cpp:simd` (`-Werror`) + `make -C cpp compile-commands` and `npm run check:compile-commands -- --require-wasm` (every `cpp/**/*.cpp` is a database entry; engine entries are wasm32 + `-msimd128` + `-ffp-contract=off`) + `npm run build:wasm:force` + `npm run bench:wasm -- --assert` + fails if `public/chromashift_engine.{js,wasm}` or `cpp/*_table.h` differ from the clean rebuild |

WebGPU E2E runs in the `chromium-webgpu` Playwright project with
`--enable-unsafe-webgpu` plus the SwiftShader Vulkan flags (see
`playwright.config.ts`): without them headless Chromium cannot allocate the canvas
swap chain on a GPU-less runner and destroys the device, so every frame is black.
`playwright.config.ts` takes the app's port from `PW_PORT` (default 5173) and starts the server with `--strictPort`, so a port another app holds is an error, not the app under test; reusing an already-running server is opt-in (`PW_REUSE_SERVER=1`). `PW_SERVER=preview` serves `dist/` with `vite preview` (after `npm run build`) and runs only the `chromium-preview` project.

Compare WebGPU frames with `e2e/helpers/gpuCanvasReadback.ts`, which reads the
presented canvas texture back through `window.__renderDebug.readPresentedFrame` —
on either render transport — not with a page screenshot. For local WebGPU validation,
use Chrome with `?renderer=webgpu`. The WebGL project is the named diagnostic
lane (`?renderer=webgl`) when WebGPU is unavailable in a headless environment.

## Deployment Process

A Python script (`deploy.py` at repo root) handles deployment:

```bash
npm run build
pip install -r requirements-deploy.txt
export DEPLOY_USER=… DEPLOY_KEY=~/.ssh/id_ed25519   # or DEPLOY_PASS for password fallback
python deploy.py                       # staging (default): clean remote + upload
python deploy.py --target production   # the live path (release stage 5, #272)
python deploy.py --dry-run             # preview deletions/uploads only
python deploy.py --no-clean            # skip remote wipe
```

- It uses **Paramiko/SFTP** to recursively upload the `dist/` directory.
- Target server: `1ink.us` (port 22) — override with `DEPLOY_HOST` / `DEPLOY_PORT`.
- Targets: `staging` → `test.1ink.us/chromashift-staging` (<https://test.1ink.us/chromashift-staging/>, the release gate),
  `production` → `test.1ink.us/chromashift`. `DEPLOY_REMOTE_DIR` replaces the directory.
- **Auth**: only from the environment / CI secrets, never a tracked file. `DEPLOY_USER` is required; then SSH key via
  `DEPLOY_KEY` or `SSH_AUTH_SOCK` (preferred), `DEPLOY_PASS` password fallback.
- **Safety**: missing credentials are refused; `--dry-run` lists changes without mutating remote;
  default cleans remote before upload (`--no-clean` to skip). The wipe has downtime and keeps no previous copy (#272).
- **Build stamp**: `dist/version.json` (`{ sha, dirty, builtAt }`, `vite.config.ts`) and `window.chromashiftBuild` say which commit a page is.
- **`public/.htaccess`** ships in `dist/` (the deploy wipes the directory): `DirectoryIndex index.html`, `Options -Indexes`,
  the `.wasm`/`.js` MIME types and the COOP/COEP/CORP headers `vite preview` also sends.
- **CI**: manual [Deploy workflow](.github/workflows/deploy.yml) (`workflow_dispatch`, `target` input, default `staging`) with
  `DEPLOY_USER` + `DEPLOY_KEY` repository secrets. It refuses to upload unless `dist/version.json` is the run's commit with
  `dirty: false`, and afterwards checks the live root URL, the live `version.json` and the `.wasm` MIME type.
- **Not in `dist/`**: `e2e-fixture.png`, `wasm-benchmark.html`, `wasm-benchmark-core.mjs` live in `public/` for the dev server,
  E2E specs and `bench:wasm`; `vite.config.ts` drops them from the build and `check:dist` enforces it.

## Browser Requirements

Chromashift layers four independent capability checks:

| Capability | Role | Requirement | If unavailable |
|---|---|---|---|
| **WebGPU** | Primary renderer (the pass graph, GPU compute analysis) | Chrome 113+ / Edge 113+ / Safari 26+ / Firefox 141+ on Windows; core, or **compatibility mode** on a GL ES / D3D11-class GPU (the last adapter attempt; `webgpuProbe.featureLevel`) | Blocking probe screen; optional **new** `?renderer=webgl` diagnostic session |
| **WebGL2** | Diagnostic / XR / Playwright screenshots, shader-porting | Any browser with WebGL2 (Firefox, Safari included) | XR and WebGL E2E cannot run |
| **WASM SIMD128** | Accelerated CPU luminance/classification — hand-written `wasm_simd128.h` kernels in `cpp/chromashift_engine.cpp` and `cpp/motion_flow.cpp` (4 px per `v128_t`, bit-identical to the scalar bodies), 2.6–7× over the scalar build on 4K | Chrome/Edge 91+, Firefox 89+, Safari 16.4+; requires `npm run build:wasm` (Emscripten). SIMD128 is a hard requirement of the binary — `loadEngine.ts` probes for it before loading | Silently uses the TypeScript engine (`WasmEngine.ts`) — same public API either way |
| **ORT (onnxruntime-web)** | Optional waifu2x upscaling (`nunif.worker.ts`) | Any WebGPU/WebGL2 browser; loaded lazily only when "Upscale" is clicked | Real-ESRGAN/Real-CUGAN via TF.js (`upscaler.worker.ts`) covers the other upscale path |

Safari and Firefox draw the same frame on WebGPU as Chrome (#228). A `bgra8unorm` preferred format, a missing `timestamp-query` and lower limits are each handled, and nothing compatibility mode withholds is used by the graph. If a graph ever needs something, it is refused by capability name (`unsupported-capability`), never drawn black; see `docs/gpu-bootstrap.md` § *Compatibility mode* for the audit. Playwright's `firefox` / `webkit` projects cover them, non-blocking. `?renderer=webgl` stays a diagnostic / XR backend, not a browser workaround.

Outside a browser, the headless renderer (`bin/chromashift`, `npm run test:gpu`) needs Node 22 and a
Vulkan driver: a GPU, or Mesa's lavapipe on a GPU-less box (`mesa-vulkan-drivers`). `ffmpeg` is optional.
See `docs/HEADLESS.md`.

See `docs/gpu-bootstrap.md` (WebGPU/WebGL matrix), `docs/wasm-engine.md` (SIMD build/browser
support), and the Upscaler section above (ORT vs TF.js) for the full detail behind this table.

## Cursor Cloud specific instructions

Frontend-only project — no backend/database/services to run. Standard commands are in
"Common Commands" above (`npm run dev`, `npm run build`, `npm run lint`, `npm test`).

- **No WebGPU in the cloud VM.** The headless Chrome available here does not expose
  WebGPU, so `http://localhost:5173/` shows the **blocking** "WebGPU is required and
  failed to initialize" screen with the probe stage and adapter detail. This is expected —
  WebGPU behaviour cannot be validated here. Automatic WebGL fallback stays off (see
  `docs/webgl-fallback.md`). Use `http://localhost:5173/?renderer=webgl` for a diagnostic
  session. Read `window.webgpuProbe` in the console to confirm the failure stage.
  Playwright's `chromium` project is first-class (`npm run test:e2e:webgl`) and must
  **not** skip. The `chromium-webgpu` project does render here, on SwiftShader, with
  the launch flags in `playwright.config.ts`.
- **Playwright browsers must be installed once per fresh VM** before `npm run test:e2e`:
  `npx playwright install --with-deps chromium`. This is intentionally not in the update
  script (heavy, network-dependent). The `opacity-test.spec.ts` spec is skipped by default.
- **Remote images:** `public/images.json` points at `https://cr0p.1ink.us/...`; loading the
  displayed corpus requires outbound network access to that host. Drag-and-drop local images
  work offline.
- **WASM engine is optional:** `npm run build:wasm` needs Emscripten (not installed by
  default). Without it the TypeScript engine is used automatically — no action needed for
  normal dev/test/build.
