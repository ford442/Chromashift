/**
 * The timeline document (schema v9): a performance, where a preset is a pose.
 *
 * A timeline is a list of tracks; each track drives one automatable session
 * parameter ({@link ParamPath}, generated from the settings schema) through a
 * list of keyframes. Sampling it is pure — see `evaluate.ts` — so the live
 * loop, the offline video exporter and kiosk attract all read the same values
 * for the same time.
 *
 * Only continuous value parameters are targets. Structural fields (layer
 * count, render scales, blend and view modes, the colour profile) are
 * `automatable: false` in the schema, so they are not a `ParamPath` and no
 * track can name them: changing them mid-playback would recompile pipelines
 * or reallocate targets every frame.
 */

import type { ParamPath } from '../../state/settingsSchema';

/**
 * How a segment travels from one key to the next. The easing belongs to the
 * key a segment *leaves*: key `i`'s easing shapes the curve from key `i` to
 * key `i + 1`. `step` holds key `i`'s value until key `i + 1`.
 */
export const EASING_IDS = ['linear', 'step', 'easeIn', 'easeOut', 'easeInOut'] as const;
export type EasingId = (typeof EASING_IDS)[number];

export interface TimelineKeyframe {
  /** Milliseconds from the start of the timeline, `0 … durationMs`. */
  timeMs: number;
  value: number;
  easing: EasingId;
}

export interface TimelineTrack {
  path: ParamPath;
  /** Sorted by `timeMs`. Two keys may share a time: the later one is a jump. */
  keys: TimelineKeyframe[];
}

export interface Timeline {
  durationMs: number;
  loop: boolean;
  /** At most one track per path. */
  tracks: TimelineTrack[];
}

/** One sampled instant: each tracked parameter's value. */
export type TimelineSample = Partial<Record<ParamPath, number>>;

export const MIN_TIMELINE_DURATION_MS = 100;
/** Ten minutes: longer than any export the panel offers. */
export const MAX_TIMELINE_DURATION_MS = 600_000;
export const DEFAULT_TIMELINE_DURATION_MS = 10_000;
/** More than the automatable parameters a ten-layer session has. */
export const MAX_TIMELINE_TRACKS = 64;
export const MAX_TIMELINE_KEYS_PER_TRACK = 256;

export function isEasingId(value: unknown): value is EasingId {
  return typeof value === 'string' && (EASING_IDS as readonly string[]).includes(value);
}
