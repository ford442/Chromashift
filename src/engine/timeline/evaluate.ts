/**
 * Pure timeline sampling: no React, no GPU, no clock. The live loop, the
 * offline exporter and kiosk attract all call {@link applyTimeline} with a
 * time they own — wall clock, frame index × frame period, attract clock — so
 * the same time gives the same frame everywhere.
 */

import { withParam } from '../../state/params';
import type { ParamPath } from '../../state/settingsSchema';
import type { ChromashiftState } from '../../state/types';
import { ease } from './easing';
import type { Timeline, TimelineKeyframe, TimelineSample } from './types';

/**
 * Where `timeMs` falls inside the timeline: wrapped into `[0, durationMs)`
 * when looping, clamped into `[0, durationMs]` otherwise.
 */
export function timelineLocalTime(timeline: Pick<Timeline, 'durationMs' | 'loop'>, timeMs: number): number {
  const duration = timeline.durationMs;
  if (!Number.isFinite(timeMs) || !(duration > 0)) return 0;
  if (timeline.loop) {
    const wrapped = timeMs % duration;
    return wrapped < 0 ? wrapped + duration : wrapped;
  }
  return Math.min(Math.max(timeMs, 0), duration);
}

/** Index of the last key at or before `t`, or -1 when `t` is before the first key. */
function keyIndexAt(keys: readonly TimelineKeyframe[], t: number): number {
  let lo = 0;
  let hi = keys.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (keys[mid]!.timeMs <= t) {
      found = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return found;
}

/**
 * One track's value at local time `t`. Before the first key the first key's
 * value holds; after the last, the last's. Undefined for a track with no keys.
 */
export function sampleKeys(keys: readonly TimelineKeyframe[], t: number): number | undefined {
  if (keys.length === 0) return undefined;
  const i = keyIndexAt(keys, t);
  if (i < 0) return keys[0]!.value;
  const from = keys[i]!;
  const to = keys[i + 1];
  if (!to) return from.value;
  const span = to.timeMs - from.timeMs;
  if (!(span > 0)) return to.value;
  const eased = ease(from.easing, (t - from.timeMs) / span);
  return from.value + (to.value - from.value) * eased;
}

/**
 * Every track's value at `timeMs` (wrapped or clamped by {@link timelineLocalTime}).
 * Values are the raw curve: {@link applyTimeline} coerces them into each
 * parameter's range, rounding integer parameters to whole steps.
 */
export function evaluateTimeline(timeline: Timeline, timeMs: number): TimelineSample {
  const t = timelineLocalTime(timeline, timeMs);
  const sample: TimelineSample = {};
  for (const track of timeline.tracks) {
    const value = sampleKeys(track.keys, t);
    if (value !== undefined) sample[track.path] = value;
  }
  return sample;
}

/**
 * `state` with the timeline's values at `timeMs` written over it, skipping the
 * parameters in `except` (the ones a performer has taken over by hand). Each
 * value goes through `withParam`, so it is clamped, wrapped or rounded the way
 * a preset value would be, and a per-layer track past the session's layer
 * count is ignored rather than growing the session. Returns `state` itself
 * when nothing moved.
 */
export function applyTimeline(
  state: ChromashiftState,
  timeline: Timeline,
  timeMs: number,
  except?: ReadonlySet<ParamPath>,
): ChromashiftState {
  const sample = evaluateTimeline(timeline, timeMs);
  let next = state;
  for (const path of Object.keys(sample) as ParamPath[]) {
    if (except?.has(path)) continue;
    next = withParam(next, path, sample[path]!);
  }
  return next;
}

/** The time of the last key in any track — where a timeline's content ends. */
export function lastKeyTimeMs(timeline: Timeline): number {
  let last = 0;
  for (const track of timeline.tracks) {
    const key = track.keys[track.keys.length - 1];
    if (key && key.timeMs > last) last = key.timeMs;
  }
  return last;
}
