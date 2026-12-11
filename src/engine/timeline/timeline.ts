/**
 * Keyframe timelines (schema v9, issue #224 — replaces #153).
 *
 * A preset is a pose; a timeline is a performance over one: a set of tracks,
 * each moving one existing *value* parameter through keys over `durationMs`.
 * {@link sampleTimeline} is pure and returns a partial patch keyed by the same
 * dotted paths as the parameter registry (`tracers.aboveIntensity`,
 * `layers.extensions.2`). Consumers apply that patch on top of a pose:
 *
 * - the render service writes it into the frame it already owns each tick
 *   ({@link applyTimelinePatchToRendererState}, {@link timelineExtensions}),
 *   never into React state;
 * - video export applies it to the store snapshot before building each frame
 *   (`applyTimelinePatchToState`).
 *
 * The target set is closed. Structural fields — layer count, modes, blend and
 * colour-profile ids, canvas presentation, graph topology — change compiled
 * pipelines and are poses, not tracks; they have no member here, and
 * `timeline.test.ts` fails if one is added without a schema bump.
 *
 * This file has no dependency on the settings schema, so the render worker can
 * import it; the value ranges come in through {@link parseTimeline}'s `rangeOf`.
 */

import { MAX_LAYER_COUNT } from '../graph/layerSpecs';
import type { RendererState } from '../types/RendererState';

/**
 * Every target a v9 timeline may name, as parameter-path templates (`*` is a
 * layer index). Changing this list changes the preset format: bump
 * `SETTINGS_SCHEMA_VERSION` and {@link TIMELINE_TARGETS_SCHEMA_VERSION} with it.
 */
export const TIMELINE_TARGET_TEMPLATES = [
  'layers.extensions.*',
  'layers.opacities.*',
  'tracers.aboveDuration',
  'tracers.aboveIntensity',
  'tracers.belowDuration',
  'tracers.belowIntensity',
  'tracers.motionGain',
  'tracers.motionDecayBias',
  'tracers.motionThreshold',
  'output.stampBoost',
] as const;

/** The preset schema version that introduced {@link TIMELINE_TARGET_TEMPLATES} as it stands. */
export const TIMELINE_TARGETS_SCHEMA_VERSION = 9;

type ExpandTemplate<T extends string> = T extends `${infer Prefix}.*` ? `${Prefix}.${number}` : T;

/** A parameter a timeline track drives — a closed subset of `ParamPath`. */
export type TimelineTarget = ExpandTemplate<(typeof TIMELINE_TARGET_TEMPLATES)[number]>;

/** How a key's value reaches the next key: held flat, or interpolated straight to it. */
export type TimelineInterp = 'hold' | 'linear';

export interface TimelineKey {
  /** Seconds from the start, `0 … durationMs / 1000`. */
  t: number;
  value: number;
  /** The segment from this key to the next. Meaningless on the last key. */
  interp: TimelineInterp;
}

export interface TimelineTrack {
  target: TimelineTarget;
  /** At least one key, sorted by `t` (equal times make an instant jump). */
  keys: TimelineKey[];
}

export interface TimelineDocument {
  durationMs: number;
  loop: boolean;
  tracks: TimelineTrack[];
}

/** What a timeline sets at one instant: target → value, only for the targets it has tracks for. */
export type TimelinePatch = Partial<Record<TimelineTarget, number>>;

/** Ten minutes: longer than any attract loop, short enough that a typo in ms is caught. */
const MAX_TIMELINE_DURATION_MS = 10 * 60 * 1000;
/** One track per target leaves room for every per-layer target at the maximum layer count. */
const MAX_TIMELINE_TRACKS = 64;
const MAX_TIMELINE_KEYS = 512;

const TIMELINE_INTERPS: readonly TimelineInterp[] = ['hold', 'linear'];

/** A key at the very end may be written as `durationMs / 1000` after float formatting. */
const TIME_EPSILON = 1e-9;

/** True when `value` names a member of {@link TimelineTarget} (any layer index below the maximum). */
export function isTimelineTarget(value: unknown): value is TimelineTarget {
  if (typeof value !== 'string') return false;
  const parts = value.split('.');
  const last = parts[parts.length - 1]!;
  if (/^\d+$/.test(last)) {
    const template = [...parts.slice(0, -1), '*'].join('.');
    const index = Number(last);
    return (TIMELINE_TARGET_TEMPLATES as readonly string[]).includes(template) && index < MAX_LAYER_COUNT;
  }
  return !value.endsWith('*') && (TIMELINE_TARGET_TEMPLATES as readonly string[]).includes(value);
}

/** The layer index of a per-layer target, or null. */
function layerIndexOf(target: TimelineTarget, prefix: 'layers.extensions.' | 'layers.opacities.'): number | null {
  return target.startsWith(prefix) ? Number(target.slice(prefix.length)) : null;
}

// ── Parsing ────────────────────────────────────────────────────────────────

export type TimelineRangeOf = (target: TimelineTarget) => { min: number; max: number } | null;

type ParseResult = { value: TimelineDocument } | { error: string };

const isRecord = (input: unknown): input is Record<string, unknown> =>
  typeof input === 'object' && input !== null && !Array.isArray(input);

function parseTrack(
  input: unknown,
  at: string,
  durationSec: number,
  rangeOf: TimelineRangeOf,
): { value: TimelineTrack } | { error: string } {
  if (!isRecord(input)) return { error: `${at}: not an object` };
  const { target, keys } = input;
  if (!isTimelineTarget(target)) return { error: `${at}.target: ${JSON.stringify(target)} is not a timeline target` };
  const range = rangeOf(target);
  if (!range) return { error: `${at}.target: ${target} has no range` };
  if (!Array.isArray(keys) || keys.length === 0) return { error: `${at}.keys: needs at least one key` };
  if (keys.length > MAX_TIMELINE_KEYS) return { error: `${at}.keys: more than ${MAX_TIMELINE_KEYS} keys` };

  const parsed: TimelineKey[] = [];
  for (let i = 0; i < keys.length; i += 1) {
    const key: unknown = keys[i];
    const keyAt = `${at}.keys.${i}`;
    if (!isRecord(key)) return { error: `${keyAt}: not an object` };
    const { t, value, interp } = key;
    if (typeof t !== 'number' || !Number.isFinite(t) || t < 0 || t > durationSec + TIME_EPSILON) {
      return { error: `${keyAt}.t: ${String(t)} is outside 0–${durationSec}s` };
    }
    const previous = parsed[i - 1];
    if (previous && t < previous.t) return { error: `${keyAt}.t: keys are not in time order` };
    if (typeof value !== 'number' || !Number.isFinite(value) || value < range.min || value > range.max) {
      return { error: `${keyAt}.value: ${String(value)} is outside ${range.min}–${range.max}` };
    }
    const resolvedInterp = interp ?? 'linear';
    if (!TIMELINE_INTERPS.includes(resolvedInterp as TimelineInterp)) {
      return { error: `${keyAt}.interp: ${JSON.stringify(interp)} is not hold or linear` };
    }
    parsed.push({ t: Math.min(t, durationSec), value, interp: resolvedInterp as TimelineInterp });
  }
  return { value: { target, keys: parsed } };
}

/**
 * Validate an untrusted timeline. Unlike the rest of a preset this is
 * all-or-nothing: a track that names an unknown target or a key outside its
 * range or the document's duration rejects the whole document (the caller then
 * fails the preset load with `ui.presetLoadError`). A half-applied performance
 * is worse than none — clamping one key silently changes every segment it
 * touches.
 */
export function parseTimeline(input: unknown, rangeOf: TimelineRangeOf): ParseResult {
  if (!isRecord(input)) return { error: 'not an object' };
  const { durationMs, loop, tracks } = input;
  if (typeof durationMs !== 'number' || !Number.isFinite(durationMs) || durationMs <= 0 || durationMs > MAX_TIMELINE_DURATION_MS) {
    return { error: `durationMs: ${String(durationMs)} is outside (0, ${MAX_TIMELINE_DURATION_MS}]` };
  }
  if (loop !== undefined && typeof loop !== 'boolean') return { error: 'loop: not a boolean' };
  if (!Array.isArray(tracks)) return { error: 'tracks: not an array' };
  if (tracks.length > MAX_TIMELINE_TRACKS) return { error: `tracks: more than ${MAX_TIMELINE_TRACKS}` };

  const durationSec = durationMs / 1000;
  const seen = new Set<string>();
  const parsed: TimelineTrack[] = [];
  for (let i = 0; i < tracks.length; i += 1) {
    const result = parseTrack(tracks[i], `tracks.${i}`, durationSec, rangeOf);
    if ('error' in result) return result;
    if (seen.has(result.value.target)) return { error: `tracks.${i}.target: ${result.value.target} has two tracks` };
    seen.add(result.value.target);
    parsed.push(result.value);
  }
  return { value: { durationMs, loop: loop ?? false, tracks: parsed } };
}

/** A deep copy, so a stored document never shares arrays with state. */
export function cloneTimeline(doc: TimelineDocument): TimelineDocument {
  return {
    durationMs: doc.durationMs,
    loop: doc.loop,
    tracks: doc.tracks.map((track) => ({ target: track.target, keys: track.keys.map((key) => ({ ...key })) })),
  };
}

// ── Sampling ───────────────────────────────────────────────────────────────

/**
 * Where `elapsedMs` of playback lands in the document: wrapped when it loops,
 * held at the end when it does not.
 */
export function timelineLocalMs(doc: TimelineDocument, elapsedMs: number): number {
  if (!Number.isFinite(elapsedMs) || elapsedMs <= 0) return 0;
  if (doc.loop) return elapsedMs % doc.durationMs;
  return Math.min(elapsedMs, doc.durationMs);
}

/** One track's value at `t` seconds. */
function sampleTrack(keys: readonly TimelineKey[], t: number): number {
  const first = keys[0]!;
  if (t <= first.t) return first.value;
  // Last key at or before `t`. A few dozen keys: a linear scan beats the bookkeeping of a search.
  let i = 0;
  while (i + 1 < keys.length && keys[i + 1]!.t <= t) i += 1;
  const key = keys[i]!;
  const next = keys[i + 1];
  if (!next || key.interp === 'hold') return key.value;
  const span = next.t - key.t;
  if (span <= 0) return next.value;
  return key.value + (next.value - key.value) * ((t - key.t) / span);
}

/**
 * The patch the timeline sets `timeMs` into playback (wrapped or held per
 * {@link timelineLocalMs}). Pure: no clock, no renderer, no state.
 */
export function sampleTimeline(doc: TimelineDocument, timeMs: number): TimelinePatch {
  const t = timelineLocalMs(doc, timeMs) / 1000;
  const patch: TimelinePatch = {};
  for (const track of doc.tracks) {
    if (track.keys.length > 0) patch[track.target] = sampleTrack(track.keys, t);
  }
  return patch;
}

// ── Applying a patch ───────────────────────────────────────────────────────

/** Tracer duration (ms) → the frame-relative value the decay uniforms read. Shared with `buildRendererState`. */
export function tracerDurationForFps(durationMs: number, fps: number): number {
  return durationMs * (60 / fps);
}

/**
 * The layers' spin rates with the patch's `layers.extensions.*` laid over
 * `base`. Returns `base` itself when the patch drives none, so the angle clock
 * allocates nothing for a timeline without rate tracks. A target past the
 * session's layer count is ignored, as `withParam` ignores it.
 */
export function timelineExtensions(base: readonly number[], patch: TimelinePatch | null): readonly number[] {
  if (!patch) return base;
  let out: number[] | null = null;
  for (const key of Object.keys(patch) as TimelineTarget[]) {
    const index = layerIndexOf(key, 'layers.extensions.');
    if (index === null || index >= base.length) continue;
    out ??= [...base];
    out[index] = patch[key]!;
  }
  return out ?? base;
}

/**
 * Write a patch into a frame the caller owns (the render service's per-tick
 * `RendererState`). Field for field this is what `buildRendererState` does
 * with the same values in the store — `timeline.test.ts` holds the two to
 * each other for every target. Spin rates are not frame state; they go
 * through {@link timelineExtensions} into the angle clock.
 *
 * `layerOpacities` is replaced, never written through: the frame's array is the
 * store's own.
 */
export function applyTimelinePatchToRendererState(
  target: RendererState,
  patch: TimelinePatch | null,
  fps: number,
): void {
  if (!patch) return;
  let opacities: number[] | null = null;
  for (const key of Object.keys(patch) as TimelineTarget[]) {
    const value = patch[key]!;
    switch (key) {
      case 'tracers.aboveIntensity': target.tracerAboveIntensity = value; break;
      case 'tracers.belowIntensity': target.tracerBelowIntensity = value; break;
      case 'tracers.aboveDuration': target.tracerAboveDuration = tracerDurationForFps(value, fps); break;
      case 'tracers.belowDuration': target.tracerBelowDuration = tracerDurationForFps(value, fps); break;
      case 'tracers.motionGain': target.motionGain = value; break;
      case 'tracers.motionDecayBias': target.motionDecayBias = value; break;
      case 'tracers.motionThreshold': target.motionThreshold = value; break;
      case 'output.stampBoost': target.stampBoost = value; break;
      default: {
        const index = layerIndexOf(key, 'layers.opacities.');
        const current = target.layerOpacities;
        if (index === null || !current || index >= current.length) break;
        opacities ??= [...current];
        opacities[index] = value;
      }
    }
  }
  if (opacities) target.layerOpacities = opacities;
}
