/**
 * Pure edits on a timeline document, for the reducer. Each returns a new
 * document (or the same one when nothing changed) and keeps the invariants the
 * decoder enforces: one track per path, keys sorted and inside the duration,
 * no more than the key and track limits.
 */

import type { ParamPath } from '../../state/settingsSchema';
import {
  DEFAULT_TIMELINE_DURATION_MS,
  MAX_TIMELINE_DURATION_MS,
  MAX_TIMELINE_KEYS_PER_TRACK,
  MAX_TIMELINE_TRACKS,
  MIN_TIMELINE_DURATION_MS,
  type Timeline,
  type TimelineKeyframe,
  type TimelineTrack,
} from './types';

/** Keys closer than this to an existing key replace it rather than stacking beside it. */
const KEY_MERGE_EPSILON_MS = 1;

export function createTimeline(durationMs = DEFAULT_TIMELINE_DURATION_MS): Timeline {
  return { durationMs: clampDuration(durationMs), loop: false, tracks: [] };
}

function clampDuration(durationMs: number): number {
  if (!Number.isFinite(durationMs)) return DEFAULT_TIMELINE_DURATION_MS;
  return Math.round(Math.min(Math.max(durationMs, MIN_TIMELINE_DURATION_MS), MAX_TIMELINE_DURATION_MS));
}

function clampTime(timeline: Timeline, timeMs: number): number {
  if (!Number.isFinite(timeMs)) return 0;
  return Math.min(Math.max(timeMs, 0), timeline.durationMs);
}

function findTrack(timeline: Timeline, path: ParamPath): TimelineTrack | undefined {
  return timeline.tracks.find((track) => track.path === path);
}

function replaceTrack(timeline: Timeline, path: ParamPath, keys: TimelineKeyframe[]): Timeline {
  return {
    ...timeline,
    tracks: timeline.tracks.map((track) => (track.path === path ? { ...track, keys } : track)),
  };
}

/** Add an empty track for `path`; a no-op when it already has one or the track limit is reached. */
export function addTrack(timeline: Timeline, path: ParamPath): Timeline {
  if (findTrack(timeline, path) || timeline.tracks.length >= MAX_TIMELINE_TRACKS) return timeline;
  return { ...timeline, tracks: [...timeline.tracks, { path, keys: [] }] };
}

export function removeTrack(timeline: Timeline, path: ParamPath): Timeline {
  if (!findTrack(timeline, path)) return timeline;
  return { ...timeline, tracks: timeline.tracks.filter((track) => track.path !== path) };
}

/**
 * Write a key on `path`'s track, creating the track if needed. A key within
 * {@link KEY_MERGE_EPSILON_MS} of an existing one replaces it (keeping that
 * key's easing unless `key.easing` is given), so recording over the same spot
 * twice does not pile keys up. A full track is left unchanged.
 */
export function upsertKey(
  timeline: Timeline,
  path: ParamPath,
  key: { timeMs: number; value: number; easing?: TimelineKeyframe['easing'] },
): Timeline {
  if (!Number.isFinite(key.value)) return timeline;
  const withTrack = addTrack(timeline, path);
  const track = findTrack(withTrack, path);
  if (!track) return timeline;
  const timeMs = clampTime(withTrack, key.timeMs);
  const existing = track.keys.findIndex((k) => Math.abs(k.timeMs - timeMs) < KEY_MERGE_EPSILON_MS);
  if (existing >= 0) {
    const prev = track.keys[existing]!;
    const easing = key.easing ?? prev.easing;
    if (prev.value === key.value && prev.easing === easing) return withTrack;
    const keys = [...track.keys];
    keys[existing] = { timeMs: prev.timeMs, value: key.value, easing };
    return replaceTrack(withTrack, path, keys);
  }
  if (track.keys.length >= MAX_TIMELINE_KEYS_PER_TRACK) return withTrack;
  const next: TimelineKeyframe = { timeMs, value: key.value, easing: key.easing ?? 'linear' };
  // After any key at the same time, so a second key at t is the jump target.
  const at = track.keys.findIndex((k) => k.timeMs > timeMs);
  const keys = at < 0 ? [...track.keys, next] : [...track.keys.slice(0, at), next, ...track.keys.slice(at)];
  return replaceTrack(withTrack, path, keys);
}

/**
 * Patch key `index` on `path`'s track. A new time is clamped between its
 * neighbours, so a dragged key never reorders the track and its index stays
 * valid for the caller.
 */
export function updateKey(
  timeline: Timeline,
  path: ParamPath,
  index: number,
  patch: Partial<TimelineKeyframe>,
): Timeline {
  const track = findTrack(timeline, path);
  const key = track?.keys[index];
  if (!track || !key) return timeline;
  let timeMs = key.timeMs;
  if (patch.timeMs !== undefined) {
    const lo = track.keys[index - 1]?.timeMs ?? 0;
    const hi = track.keys[index + 1]?.timeMs ?? timeline.durationMs;
    timeMs = Math.min(Math.max(clampTime(timeline, patch.timeMs), lo), hi);
  }
  const value = patch.value !== undefined && Number.isFinite(patch.value) ? patch.value : key.value;
  const easing = patch.easing ?? key.easing;
  if (timeMs === key.timeMs && value === key.value && easing === key.easing) return timeline;
  const keys = [...track.keys];
  keys[index] = { timeMs, value, easing };
  return replaceTrack(timeline, path, keys);
}

export function removeKey(timeline: Timeline, path: ParamPath, index: number): Timeline {
  const track = findTrack(timeline, path);
  if (!track || index < 0 || index >= track.keys.length) return timeline;
  return replaceTrack(timeline, path, track.keys.filter((_, i) => i !== index));
}

/** Change the length; keys past a shorter duration are removed. */
export function setDuration(timeline: Timeline, durationMs: number): Timeline {
  const next = clampDuration(durationMs);
  if (next === timeline.durationMs) return timeline;
  return {
    ...timeline,
    durationMs: next,
    tracks: timeline.tracks.map((track) => (
      track.keys.every((k) => k.timeMs <= next)
        ? track
        : { ...track, keys: track.keys.filter((k) => k.timeMs <= next) }
    )),
  };
}

export function setLoop(timeline: Timeline, loop: boolean): Timeline {
  return timeline.loop === loop ? timeline : { ...timeline, loop };
}
