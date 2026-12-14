import { createInitialState } from './defaults';
import { chromashiftReducer } from './chromashiftReducer';
import { isKioskModeSearch, publishKioskBreadcrumbs } from '../engine/kioskMode';
import {
  deserializeSettings,
  serializeSettings,
  type ChromashiftSettingsDocument,
} from './serializeSettings';
import type { ChromashiftState } from './types';

export const PRESET_URL_PARAM = 'preset';

/** UTF-8 string → base64url (RFC 4648 §5, no padding). */
export function toBase64Url(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** base64url → UTF-8 string. Throws on malformed input. */
export function fromBase64Url(encoded: string): string {
  const base64 = encoded.replace(/-/g, '+').replace(/_/g, '/');
  const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

/**
 * Longest `?preset=` value that may carry a timeline. Browsers and chat apps
 * start truncating URLs somewhere past 8 KB; a preset alone is well under 1 KB,
 * so this leaves room for a modest timeline and refuses a long one.
 */
export const SHARE_URL_TIMELINE_BUDGET = 6000;

function encodeDocument(state: ChromashiftState): string {
  // Share URLs carry the colour-profile id only — the full band table would
  // bloat the query string. Recipients resolve built-ins directly and user
  // profiles from their own library; unknown ids fall back to Classic.
  // `compactLayers` keeps a default three-layer share URL the same length it
  // was before the count became a session parameter.
  return toBase64Url(JSON.stringify(
    serializeSettings(state, { embedColorProfile: false, compactLayers: true }),
  ));
}

export interface EncodedShareParam {
  param: string;
  /**
   * The session has a timeline that did not fit under
   * {@link SHARE_URL_TIMELINE_BUDGET}: the URL carries the preset only, and
   * the timeline travels as an exported file.
   */
  timelineOmitted: boolean;
}

/**
 * Encode the current render settings as a compact ?preset= parameter value,
 * with the timeline when it fits the budget and without it otherwise.
 */
export function encodeShareParam(state: ChromashiftState): EncodedShareParam {
  const full = encodeDocument(state);
  if (!state.timeline.document || full.length <= SHARE_URL_TIMELINE_BUDGET) {
    return { param: full, timelineOmitted: false };
  }
  const presetOnly = encodeDocument({ ...state, timeline: { ...state.timeline, document: null } });
  return { param: presetOnly, timelineOmitted: true };
}

/** {@link encodeShareParam}'s value alone. */
export function encodeSettingsParam(state: ChromashiftState): string {
  return encodeShareParam(state).param;
}

/** Decode a ?preset= parameter value. Returns null when malformed or wrong version. */
export function decodeSettingsParam(param: string): ChromashiftSettingsDocument | null {
  try {
    return deserializeSettings(fromBase64Url(param));
  } catch {
    return null;
  }
}

/** Build a shareable URL carrying the current settings. */
export function buildPresetUrl(state: ChromashiftState, baseUrl: string): string {
  return buildShareUrl(state, baseUrl).url;
}

/** {@link buildPresetUrl}, saying whether the timeline had to be left out. */
export function buildShareUrl(state: ChromashiftState, baseUrl: string): { url: string; timelineOmitted: boolean } {
  const url = new URL(baseUrl);
  const { param, timelineOmitted } = encodeShareParam(state);
  url.searchParams.set(PRESET_URL_PARAM, param);
  return { url: url.toString(), timelineOmitted };
}

export interface UrlPresetResult {
  document: ChromashiftSettingsDocument | null;
  /** Friendly error when a preset param was present but unusable. */
  error: string | null;
}

/** Read and validate the preset parameter from a location search string. */
function readPresetFromSearch(search: string): UrlPresetResult {
  let param: string | null = null;
  try {
    param = new URLSearchParams(search).get(PRESET_URL_PARAM);
  } catch {
    param = null;
  }
  if (!param) return { document: null, error: null };

  const document = decodeSettingsParam(param);
  if (!document) {
    return {
      document: null,
      error: 'The preset in this URL could not be read (corrupted or from an incompatible version). Default settings were loaded instead.',
    };
  }
  return { document, error: null };
}

function applyKioskBootstrap(state: ChromashiftState, search: string): ChromashiftState {
  if (!isKioskModeSearch(search)) return state;
  publishKioskBreadcrumbs(true);
  return {
    ...state,
    engine: {
      ...state.engine,
      paused: false,
    },
    output: {
      ...state.output,
      livePreviewEnabled: false,
      performanceHudEnabled: false,
    },
    ui: {
      ...state.ui,
      kioskEnabled: true,
      kioskUiHidden: true,
      kioskAttractMode: true,
      shortcutsOverlayVisible: false,
      isAutoPlayActive: true,
      imageChangeInterval: 10,
    },
  };
}

/**
 * Build the app's initial state, applying ?preset= and ?kiosk= URL parameters when
 * present. Runs inside useReducer's lazy initializer so settings are live before
 * the first frame renders.
 */
export function createInitialStateFromUrl(search?: string): ChromashiftState {
  const base = createInitialState();
  const effectiveSearch = search ?? (typeof window !== 'undefined' ? window.location.search : '');
  if (!effectiveSearch) return base;

  const { document, error } = readPresetFromSearch(effectiveSearch);
  let state = base;
  if (error) {
    state = { ...base, ui: { ...base.ui, presetLoadError: error } };
  } else if (document) {
    state = chromashiftReducer(base, { type: 'settings/apply', settings: document.settings });
  }

  return applyKioskBootstrap(state, effectiveSearch);
}
