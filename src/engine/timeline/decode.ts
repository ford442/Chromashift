/**
 * The lenient decoder for an untrusted timeline (preset file, share URL,
 * localStorage), in the same clamp-and-continue style as the rest of the
 * settings schema (`state/schemaFields.ts`): one bad key or track is dropped
 * and reported by path; only an unusable envelope (not an object, no usable
 * duration) drops the timeline itself.
 *
 * The settings schema builds the node with {@link timelineSchema}, passing the
 * lookup that turns a track's path into its numeric leaf. Taking the lookup
 * as an argument keeps this module free of a runtime import of
 * `settingsSchema.ts`, which imports it.
 */

import { DROP, type CustomSchema, type DecodeContext, type Schema } from '../../state/schemaFields';
import type { ParamPath } from '../../state/settingsSchema';
import {
  MAX_TIMELINE_DURATION_MS,
  MAX_TIMELINE_KEYS_PER_TRACK,
  MAX_TIMELINE_TRACKS,
  MIN_TIMELINE_DURATION_MS,
  isEasingId,
  type Timeline,
  type TimelineKeyframe,
  type TimelineTrack,
} from './types';

/** The numeric leaf an automatable path names, or null for any other string. */
export type TimelineTargetLookup = (path: string) => Schema<number> | null;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function issue(ctx: DecodeContext, path: string, message: string): void {
  ctx.issues.push({ path, message });
}

function decodeKey(
  input: unknown,
  path: string,
  durationMs: number,
  leaf: Schema<number>,
  ctx: DecodeContext,
): TimelineKeyframe | null {
  if (!isRecord(input)) {
    issue(ctx, path, 'not a keyframe object, dropped');
    return null;
  }
  const { timeMs, value, easing } = input;
  if (typeof timeMs !== 'number' || !Number.isFinite(timeMs)) {
    issue(ctx, `${path}.timeMs`, 'not a finite number, key dropped');
    return null;
  }
  const decodedValue = leaf.decode(value, `${path}.value`, ctx);
  if (decodedValue === DROP) return null;
  let time = timeMs;
  if (time < 0 || time > durationMs) {
    time = Math.min(Math.max(time, 0), durationMs);
    issue(ctx, `${path}.timeMs`, `clamped ${timeMs} → ${time} (range 0–${durationMs})`);
  }
  let curve: TimelineKeyframe['easing'] = 'linear';
  if (isEasingId(easing)) curve = easing;
  else if (easing !== undefined) issue(ctx, `${path}.easing`, 'unknown easing, using linear');
  return { timeMs: time, value: decodedValue, easing: curve };
}

function decodeTrack(
  input: unknown,
  path: string,
  durationMs: number,
  lookup: TimelineTargetLookup,
  ctx: DecodeContext,
): TimelineTrack | null {
  if (!isRecord(input)) {
    issue(ctx, path, 'not a track object, dropped');
    return null;
  }
  const target = input.path;
  const leaf = typeof target === 'string' ? lookup(target) : null;
  if (!leaf) {
    issue(ctx, `${path}.path`, 'not an automatable parameter, track dropped');
    return null;
  }
  const rawKeys = Array.isArray(input.keys) ? input.keys : [];
  if (!Array.isArray(input.keys)) issue(ctx, `${path}.keys`, 'not an array, track has no keys');
  if (rawKeys.length > MAX_TIMELINE_KEYS_PER_TRACK) {
    issue(ctx, `${path}.keys`, `more than ${MAX_TIMELINE_KEYS_PER_TRACK} keys, the rest dropped`);
  }
  const keys = rawKeys
    .slice(0, MAX_TIMELINE_KEYS_PER_TRACK)
    .map((key, i) => decodeKey(key, `${path}.keys.${i}`, durationMs, leaf, ctx))
    .filter((key): key is TimelineKeyframe => key !== null);
  // Stable: keys that share a time keep their document order (the later is the jump).
  const sorted = keys.every((key, i) => i === 0 || keys[i - 1]!.timeMs <= key.timeMs)
    ? keys
    : [...keys].sort((a, b) => a.timeMs - b.timeMs);
  if (sorted !== keys) issue(ctx, `${path}.keys`, 'out of time order, sorted');
  return { path: target as ParamPath, keys: sorted };
}

/** Decode one timeline document; `DROP` (with an issue) when the envelope is unusable. */
function decodeTimeline(
  input: unknown,
  path: string,
  ctx: DecodeContext,
  lookup: TimelineTargetLookup,
): Timeline | typeof DROP {
  if (!isRecord(input)) {
    issue(ctx, path, 'not a timeline object, dropped');
    return DROP;
  }
  const { durationMs, loop, tracks } = input;
  if (typeof durationMs !== 'number' || !Number.isFinite(durationMs)) {
    issue(ctx, `${path}.durationMs`, 'not a finite number, timeline dropped');
    return DROP;
  }
  const duration = Math.round(Math.min(Math.max(durationMs, MIN_TIMELINE_DURATION_MS), MAX_TIMELINE_DURATION_MS));
  if (duration !== durationMs) {
    issue(ctx, `${path}.durationMs`, `clamped ${durationMs} → ${duration} (range ${MIN_TIMELINE_DURATION_MS}–${MAX_TIMELINE_DURATION_MS})`);
  }
  if (loop !== undefined && typeof loop !== 'boolean') issue(ctx, `${path}.loop`, 'not a boolean, using false');
  const rawTracks = Array.isArray(tracks) ? tracks : [];
  if (tracks !== undefined && !Array.isArray(tracks)) issue(ctx, `${path}.tracks`, 'not an array, no tracks');
  if (rawTracks.length > MAX_TIMELINE_TRACKS) {
    issue(ctx, `${path}.tracks`, `more than ${MAX_TIMELINE_TRACKS} tracks, the rest dropped`);
  }
  const seen = new Set<string>();
  const decoded: TimelineTrack[] = [];
  rawTracks.slice(0, MAX_TIMELINE_TRACKS).forEach((raw, i) => {
    const track = decodeTrack(raw, `${path}.tracks.${i}`, duration, lookup, ctx);
    if (!track) return;
    if (seen.has(track.path)) {
      issue(ctx, `${path}.tracks.${i}.path`, `a second track for ${track.path}, dropped`);
      return;
    }
    seen.add(track.path);
    decoded.push(track);
  });
  return { durationMs: duration, loop: loop === true, tracks: decoded };
}

/** The schema node for `settings.timeline` (wrap it in `nullable`). */
export function timelineSchema(lookup: TimelineTargetLookup): CustomSchema<Timeline> {
  return {
    kind: 'custom',
    decode: (input, path, ctx) => decodeTimeline(input, path, ctx, lookup),
  };
}
