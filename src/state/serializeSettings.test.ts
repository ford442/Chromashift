import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createInitialState } from './defaults';
import { applySettingsToState, chromashiftReducer } from './chromashiftReducer';
import {
  SETTINGS_SCHEMA_VERSION,
  deserializeSettings,
  migrateToLatest,
  serializeSettings,
  settingsToJson,
} from './serializeSettings';
import { fromBase64Url, toBase64Url } from './presetUrl';
import type { ColorProfile } from '../engine/color/colorProfile';

// Several cases load deliberately bad documents; the decoder's warning is expected.
beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('serializeSettings', () => {
  it('round-trips render settings through JSON', () => {
    const state = createInitialState();
    const mutated = chromashiftReducer(state, {
      type: 'layers/patch',
      patch: { opacity: 0.5, angles: [10, 20, 30] },
    });
    const json = settingsToJson(mutated);
    const doc = deserializeSettings(json);
    expect(doc?.settings.layers?.opacity).toBe(0.5);
    expect(doc?.settings.layers?.angles).toEqual([10, 20, 30]);
  });

  it('always emits the current schema version', () => {
    const doc = serializeSettings(createInitialState());
    expect(doc.version).toBe(SETTINGS_SCHEMA_VERSION);
    expect(SETTINGS_SCHEMA_VERSION).toBe(9);
  });

  it('round-trips v2 field groups', () => {
    let state = createInitialState();
    state = chromashiftReducer(state, {
      type: 'reactive/patch',
      patch: { enabled: true, audioEnabled: true, midiEnabled: true, audioSensitivity: 1.5 },
    });
    state = chromashiftReducer(state, {
      type: 'output/patch',
      patch: {
        viewportQuarterZoom: true,
        viewportHalfOverlay: true,
        performanceHudEnabled: true,
        performanceAutoDegrade: true,
      },
    });
    state = chromashiftReducer(state, { type: 'compare/setLayout', layout: 'dual' });
    state = chromashiftReducer(state, {
      type: 'compare/setSlotB',
      label: 'Neon',
      settings: { tracers: { mode: 1 } },
    });
    state = chromashiftReducer(state, {
      type: 'ui/patch',
      patch: {
        kioskEnabled: true,
        kioskUiHidden: false,
        kioskAttractMode: true,
      },
    });

    const doc = deserializeSettings(settingsToJson(state));
    expect(doc?.version).toBe(SETTINGS_SCHEMA_VERSION);
    expect(doc?.settings.reactive?.enabled).toBe(true);
    expect(doc?.settings.reactive?.audioEnabled).toBe(true);
    expect(doc?.settings.reactive?.midiEnabled).toBe(true);
    expect(doc?.settings.reactive?.audioSensitivity).toBe(1.5);
    expect(doc?.settings.viewport?.quarterZoom).toBe(true);
    expect(doc?.settings.viewport?.halfOverlay).toBe(true);
    expect(doc?.settings.output?.performanceHudEnabled).toBe(true);
    expect(doc?.settings.output?.performanceAutoDegrade).toBe(true);
    expect(doc?.settings.kiosk?.kioskEnabled).toBe(true);
    expect(doc?.settings.kiosk?.kioskAttractMode).toBe(true);
    expect(doc?.settings.compare?.layout).toBe('dual');
    expect(doc?.settings.compare?.slotB?.label).toBe('Neon');
    expect(doc?.settings.compare?.slotB?.settings?.tracers?.mode).toBe(1);
    expect(doc?.settings.output).not.toHaveProperty('viewportQuarterZoom');
    expect(doc?.settings.output).not.toHaveProperty('viewportHalfOverlay');

    const restored = applySettingsToState(createInitialState(), doc!.settings);
    expect(restored.reactive.enabled).toBe(true);
    expect(restored.output.viewportQuarterZoom).toBe(true);
    expect(restored.output.performanceHudEnabled).toBe(true);
    expect(restored.ui.compareView.layout).toBe('dual');
    expect(restored.ui.compareView.slotB.settings.tracers?.mode).toBe(1);
  });

  it('round-trips swipe layout and swipePosition', () => {
    let state = createInitialState();
    state = chromashiftReducer(state, { type: 'compare/setLayout', layout: 'swipe' });
    state = chromashiftReducer(state, { type: 'compare/setSwipePosition', swipePosition: 0.3 });

    const doc = deserializeSettings(settingsToJson(state));
    expect(doc?.settings.compare?.layout).toBe('swipe');
    expect(doc?.settings.compare?.swipePosition).toBe(0.3);

    const restored = applySettingsToState(createInitialState(), doc!.settings);
    expect(restored.ui.compareView.layout).toBe('swipe');
    expect(restored.ui.compareView.swipePosition).toBe(0.3);
  });

  it('round-trips quad layout and quadLayerIndex', () => {
    let state = createInitialState();
    state = chromashiftReducer(state, { type: 'compare/setLayout', layout: 'quad' });
    state = chromashiftReducer(state, { type: 'compare/cycleQuadLayer' });

    const doc = deserializeSettings(settingsToJson(state));
    expect(doc?.settings.compare?.layout).toBe('quad');
    expect(doc?.settings.compare?.quadLayerIndex).toBe(1);

    const restored = applySettingsToState(createInitialState(), doc!.settings);
    expect(restored.ui.compareView.layout).toBe('quad');
    expect(restored.ui.compareView.quadLayerIndex).toBe(1);
  });

  it('migrates v1 documents to the current schema', () => {
    const v1 = {
      version: 1,
      settings: {
        layers: { opacity: 0.66 },
        output: { viewportQuarterZoom: true, stampBoost: 2 },
        reactive: { audioSensitivity: 0.8, midiBindings: [] },
      },
    };
    const migrated = migrateToLatest(v1);
    expect(migrated.version).toBe(SETTINGS_SCHEMA_VERSION);
    expect(migrated.settings.layers?.opacity).toBe(0.66);
    expect(migrated.settings.output?.stampBoost).toBe(2);
    expect(migrated.settings.output).not.toHaveProperty('viewportQuarterZoom');
    expect(migrated.settings.viewport?.quarterZoom).toBe(true);
    expect(migrated.settings.reactive?.enabled).toBe(false);
    expect(migrated.settings.reactive?.audioSensitivity).toBe(0.8);
    expect(migrated.settings.compare?.layout).toBe('single');
    expect(migrated.settings.kiosk?.kioskEnabled).toBe(false);

    const doc = deserializeSettings(JSON.stringify(v1));
    expect(doc?.version).toBe(SETTINGS_SCHEMA_VERSION);
    // v1/v2 documents predate profiles — they migrate to the classic look.
    expect(doc?.settings.layers?.colorProfileId).toBe('cr0p-classic');
    expect(doc?.settings.layers?.colorProfile).toBeNull();
  });

  describe('schema v5 tracer motion', () => {
    it('migrates a pre-motion document to motionMode: off', () => {
      const v4 = {
        version: 4,
        settings: {
          tracers: { aboveIntensity: 0.4, mode: 1 },
        },
      };
      const migrated = migrateToLatest(v4);
      expect(migrated.version).toBe(SETTINGS_SCHEMA_VERSION);
      // The pre-motion look is exactly what `off` renders, so an old preset
      // must never come back with the temporal term switched on.
      expect(migrated.settings.tracers?.motionMode).toBe('off');
      expect(migrated.settings.tracers?.aboveIntensity).toBe(0.4);
      expect(migrated.settings.tracers?.motionGain).toBe(1);
      expect(migrated.settings.tracers?.motionDecayBias).toBe(0.5);
      expect(migrated.settings.tracers?.motionThreshold).toBe(0.04);

      const restored = applySettingsToState(createInitialState(), migrated.settings);
      expect(restored.tracers.motionMode).toBe('off');
    });

    it('round-trips an enabled motion term', () => {
      const state = chromashiftReducer(createInitialState(), {
        type: 'tracers/patch',
        patch: {
          motionMode: 'gate',
          motionGain: 2.5,
          motionDecayBias: 0.8,
          motionThreshold: 0.12,
        },
      });
      const doc = deserializeSettings(settingsToJson(state));
      expect(doc?.settings.tracers?.motionMode).toBe('gate');
      expect(doc?.settings.tracers?.motionGain).toBe(2.5);

      const restored = applySettingsToState(createInitialState(), doc!.settings);
      expect(restored.tracers.motionMode).toBe('gate');
      expect(restored.tracers.motionDecayBias).toBe(0.8);
      expect(restored.tracers.motionThreshold).toBe(0.12);
    });

    it('falls back to off for an unknown mode string', () => {
      const doc = deserializeSettings(JSON.stringify({
        version: 5,
        settings: { tracers: { motionMode: 'wormhole' } },
      }));
      expect(doc?.settings.tracers?.motionMode).toBe('off');
    });
  });

  it('rejects invalid JSON payloads', () => {
    expect(deserializeSettings('not json')).toBeNull();
    expect(deserializeSettings('{"version":99}')).toBeNull();
    expect(deserializeSettings('{"version":1}')).toBeNull();
  });

  it('accepts v1 share URLs via deserializeSettings', () => {
    const v1 = {
      version: 1,
      settings: {
        layers: { angles: [12, 34, 56], opacity: 0.66 },
        tracers: { aboveIntensity: 0.42 },
      },
    };
    const param = toBase64Url(JSON.stringify(v1));
    const doc = deserializeSettings(fromBase64Url(param));
    expect(doc?.version).toBe(SETTINGS_SCHEMA_VERSION);
    expect(doc?.settings.layers?.angles).toEqual([12, 34, 56]);
  });

  describe('schema v3 colour profiles', () => {
    const customProfile: ColorProfile = {
      id: 'artist-neon',
      name: 'Artist Neon',
      version: 1,
      preprocess: { diffScale: 0, lightDarkMode: 'raw' as const },
      layers: [
        { name: 'warm', bands: [{ name: 'hot', min: 190, max: 255, rgb: [255, 0, 128] }] },
        { name: 'cool', bands: [{ name: 'cold', min: 158, max: 190, rgb: [0, 255, 255] }] },
        { name: 'leaf', bands: [{ name: 'leaf', min: 125, max: 158, rgb: [128, 255, 0] }] },
      ],
    };

    function stateWithProfile() {
      return chromashiftReducer(createInitialState(), {
        type: 'layers/patch',
        patch: { colorProfileId: 'artist-neon', colorProfile: customProfile },
      });
    }

    it('embeds a custom profile in file exports and round-trips it', () => {
      const doc = deserializeSettings(settingsToJson(stateWithProfile()));
      expect(doc?.settings.layers?.colorProfileId).toBe('artist-neon');
      expect(doc?.settings.layers?.colorProfile?.layers[0]?.bands[0]?.rgb).toEqual([255, 0, 128]);

      const restored = applySettingsToState(createInitialState(), doc!.settings);
      expect(restored.layers.colorProfile?.id).toBe('artist-neon');
    });

    it('keeps the id but drops the table when embedding is off (share URLs)', () => {
      const doc = serializeSettings(stateWithProfile(), { embedColorProfile: false });
      expect(doc.settings.layers?.colorProfileId).toBe('artist-neon');
      expect(doc.settings.layers?.colorProfile).toBeNull();
    });

    it('never embeds a table for the classic profile', () => {
      const doc = serializeSettings(createInitialState());
      expect(doc.settings.layers?.colorProfileId).toBe('cr0p-classic');
      expect(doc.settings.layers?.colorProfile).toBeNull();
    });

    it('discards an invalid or mismatched embedded profile', () => {
      const broken = {
        version: 3,
        settings: { layers: { colorProfileId: 'artist-neon', colorProfile: { id: 'artist-neon', layers: [] } } },
      };
      expect(deserializeSettings(JSON.stringify(broken))?.settings.layers?.colorProfile).toBeNull();

      const mismatched = {
        version: 3,
        settings: { layers: { colorProfileId: 'someone-else', colorProfile: customProfile } },
      };
      const doc = deserializeSettings(JSON.stringify(mismatched));
      expect(doc?.settings.layers?.colorProfileId).toBe('someone-else');
      expect(doc?.settings.layers?.colorProfile).toBeNull();
    });
  });
});

describe('schema v4 display colour space', () => {
  it('round-trips display-p3 canvas colour space as viewport.colorSpace', () => {
    let state = createInitialState();
    state = chromashiftReducer(state, {
      type: 'output/patch',
      patch: { displayColorSpace: 'display-p3' },
    });
    const doc = serializeSettings(state);
    expect(doc.version).toBe(SETTINGS_SCHEMA_VERSION);
    expect(doc.settings.viewport?.colorSpace).toBe('display-p3');
    expect((doc.settings.output as { displayColorSpace?: unknown } | undefined)?.displayColorSpace).toBeUndefined();

    const restored = applySettingsToState(createInitialState(), doc.settings);
    expect(restored.output.displayColorSpace).toBe('display-p3');
  });

  it('migrates v3 documents to sRGB canvas colour space', () => {
    const v3 = {
      version: 3,
      settings: { layers: { opacity: 0.4 }, viewport: { quarterZoom: true } },
    };
    const doc = deserializeSettings(JSON.stringify(v3));
    expect(doc?.version).toBe(SETTINGS_SCHEMA_VERSION);
    expect(doc?.settings.viewport?.colorSpace).toBe('srgb');
    expect(doc?.settings.viewport?.quarterZoom).toBe(true);
  });
});

describe('schema v7 — variable layer count', () => {
  it('round-trips a non-default layer count', () => {
    const state = chromashiftReducer(createInitialState(), { type: 'layers/setCount', count: 5 });
    const json = settingsToJson(state);
    const doc = deserializeSettings(json);

    expect(doc?.version).toBe(SETTINGS_SCHEMA_VERSION);
    expect(doc?.settings.layers?.count).toBe(5);
    expect(doc?.settings.layers?.angles).toHaveLength(5);

    const restored = chromashiftReducer(createInitialState(), {
      type: 'settings/apply', settings: doc!.settings,
    });
    expect(restored.layers.count).toBe(5);
    expect(restored.layers.extensions).toEqual(state.layers.extensions);
  });

  it('loads a v5 document as three layers', () => {
    const legacy = {
      version: 5,
      settings: {
        layers: {
          angles: [10, 20, 30],
          extensions: [130, 230, 330],
          opacity: 1,
          opacities: [1, 1, 1],
          scale: 1,
          colorMode: 1,
          sobelEnabled: false,
          softCropEnabled: false,
          colorProfileId: 'cr0p-classic',
          colorProfile: null,
        },
      },
    };
    const doc = deserializeSettings(JSON.stringify(legacy));
    expect(doc?.settings.layers?.count).toBe(3);

    const state = chromashiftReducer(createInitialState(), {
      type: 'settings/apply', settings: doc!.settings,
    });
    expect(state.layers.count).toBe(3);
    expect(state.layers.angles).toEqual([10, 20, 30]);
  });

  it('ignores a count a pre-v7 document should not have carried', () => {
    // A v6 file cannot mean anything by `count` — the field did not exist yet.
    const doc = deserializeSettings(JSON.stringify({
      version: 6,
      settings: { layers: { count: 9, angles: [1, 2, 3] } },
    }));
    expect(doc?.settings.layers?.count).toBe(3);
  });

  it('clamps a hand-edited count instead of failing the load', () => {
    const doc = deserializeSettings(JSON.stringify({
      version: 7,
      settings: { layers: { count: 99, angles: [1, 2, 3] } },
    }));
    expect(doc?.settings.layers?.count).toBe(10);

    const state = chromashiftReducer(createInitialState(), {
      type: 'settings/apply', settings: doc!.settings,
    });
    // The short array is padded out to the count it claims.
    expect(state.layers.angles).toHaveLength(10);
    expect(state.layers.angles.slice(0, 3)).toEqual([1, 2, 3]);
  });

  it('recovers the count from the angle array when a share URL omitted it', () => {
    const state = createInitialState();
    const compact = serializeSettings(state, { compactLayers: true });
    expect(compact.settings.layers).not.toHaveProperty('count');

    const doc = deserializeSettings(JSON.stringify(compact));
    expect(doc?.settings.layers?.count).toBe(3);
  });

  it('keeps the count in a share URL for a non-default session', () => {
    const state = chromashiftReducer(createInitialState(), { type: 'layers/setCount', count: 5 });
    const compact = serializeSettings(state, { compactLayers: true });
    expect(compact.settings.layers?.count).toBe(5);
  });
});

describe('schema v8 — Canvas HDR', () => {
  it('defaults off and serializes as viewport.canvasHdr', () => {
    const doc = serializeSettings(createInitialState());
    expect(doc.settings.viewport?.canvasHdr).toBe(false);
    expect(doc.settings.output).not.toHaveProperty('canvasHdr');
  });

  it('round-trips an enabled flag', () => {
    const state = chromashiftReducer(createInitialState(), {
      type: 'output/patch', patch: { canvasHdr: true },
    });
    const doc = deserializeSettings(settingsToJson(state));
    expect(doc?.settings.viewport?.canvasHdr).toBe(true);
    const restored = applySettingsToState(createInitialState(), doc!.settings);
    expect(restored.output.canvasHdr).toBe(true);
  });

  it.each([1, 2, 3, 4, 5, 6, 7])('migrates a v%i document to SDR', (version) => {
    const doc = deserializeSettings(JSON.stringify({
      version,
      settings: { viewport: { canvasHdr: true } },
    }));
    expect(doc?.version).toBe(SETTINGS_SCHEMA_VERSION);
    expect(doc?.settings.viewport?.canvasHdr).toBe(false);
  });

  it('does not enable HDR for a v8 preset that omits the flag', () => {
    const doc = deserializeSettings(JSON.stringify({ version: 8, settings: {} }));
    expect(doc?.settings.viewport?.canvasHdr).toBe(false);
  });
});
