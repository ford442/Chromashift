/**
 * The `timeline` slice: document edits and transport. Pure; the edits
 * themselves are `engine/timeline/edit.ts`.
 */

import {
  addTrack,
  createTimeline,
  removeKey,
  removeTrack,
  setDuration,
  setLoop,
  updateKey,
  upsertKey,
} from '../engine/timeline/edit';
import type { EasingId, Timeline, TimelineKeyframe } from '../engine/timeline/types';
import type { ParamPath } from './settingsSchema';
import type { TimelineSlice, TimelineTransport } from './types';

export type TimelineAction =
  /** Start an empty timeline (or replace the one there). */
  | { type: 'timeline/create'; durationMs?: number }
  /** Replace the document — an imported file, or `null` to remove the timeline. */
  | { type: 'timeline/setDocument'; document: Timeline | null }
  | { type: 'timeline/addTrack'; path: ParamPath }
  | { type: 'timeline/removeTrack'; path: ParamPath }
  | { type: 'timeline/upsertKey'; path: ParamPath; timeMs: number; value: number; easing?: EasingId }
  | { type: 'timeline/updateKey'; path: ParamPath; index: number; patch: Partial<TimelineKeyframe> }
  | { type: 'timeline/removeKey'; path: ParamPath; index: number }
  | { type: 'timeline/setDuration'; durationMs: number }
  | { type: 'timeline/setLoop'; loop: boolean }
  /**
   * Play / pause / stop. `positionMs` moves the playhead first (a pause passes
   * where the clock was). Stop returns the playhead to 0 and the session to
   * its own values.
   */
  | { type: 'timeline/transport'; transport: TimelineTransport; positionMs?: number; forceLoop?: boolean }
  /** Move the playhead. A stopped timeline becomes paused there, so a scrub previews. */
  | { type: 'timeline/seek'; positionMs: number }
  | { type: 'timeline/setRecordArmed'; armed: boolean };

export function isTimelineAction(action: { type: string }): action is TimelineAction {
  return action.type.startsWith('timeline/');
}

function clampPosition(slice: TimelineSlice, positionMs: number): number {
  const duration = slice.document?.durationMs ?? 0;
  if (!Number.isFinite(positionMs)) return 0;
  return Math.min(Math.max(positionMs, 0), duration);
}

function withDocument(slice: TimelineSlice, document: Timeline | null): TimelineSlice {
  if (document === slice.document) return slice;
  if (!document) {
    return { ...slice, document: null, transport: 'stopped', positionMs: 0, revision: slice.revision + 1, recordArmed: false };
  }
  const positionMs = Math.min(slice.positionMs, document.durationMs);
  return { ...slice, document, positionMs };
}

function editDocument(slice: TimelineSlice, edit: (document: Timeline) => Timeline): TimelineSlice {
  // Editing with no timeline starts one: adding the first track is how a timeline begins.
  const base = slice.document ?? createTimeline();
  const next = edit(base);
  return next === base && slice.document ? slice : withDocument(slice, next);
}

export function timelineReducer(slice: TimelineSlice, action: TimelineAction): TimelineSlice {
  switch (action.type) {
    case 'timeline/create':
      return withDocument({ ...slice, transport: 'stopped', positionMs: 0, revision: slice.revision + 1 },
        createTimeline(action.durationMs));
    case 'timeline/setDocument':
      // A new document starts stopped, like a loaded preset.
      return action.document === slice.document
        ? slice
        : withDocument({ ...slice, transport: 'stopped', positionMs: 0, revision: slice.revision + 1 }, action.document);
    case 'timeline/addTrack':
      return editDocument(slice, (doc) => addTrack(doc, action.path));
    case 'timeline/removeTrack':
      return slice.document ? withDocument(slice, removeTrack(slice.document, action.path)) : slice;
    case 'timeline/upsertKey':
      return editDocument(slice, (doc) => upsertKey(doc, action.path, action));
    case 'timeline/updateKey':
      return slice.document ? withDocument(slice, updateKey(slice.document, action.path, action.index, action.patch)) : slice;
    case 'timeline/removeKey':
      return slice.document ? withDocument(slice, removeKey(slice.document, action.path, action.index)) : slice;
    case 'timeline/setDuration':
      return slice.document ? withDocument(slice, setDuration(slice.document, action.durationMs)) : slice;
    case 'timeline/setLoop':
      return slice.document ? withDocument(slice, setLoop(slice.document, action.loop)) : slice;
    case 'timeline/transport': {
      if (!slice.document) return slice;
      const transport = action.transport;
      const positionMs = transport === 'stopped' ? 0 : clampPosition(slice, action.positionMs ?? slice.positionMs);
      const forceLoop = transport === 'stopped' ? false : action.forceLoop ?? slice.forceLoop;
      // Play is always a new take — even over a running play — so it re-anchors and releases overrides.
      if (transport !== 'playing' && transport === slice.transport && positionMs === slice.positionMs && forceLoop === slice.forceLoop) {
        return slice;
      }
      const take = transport === 'playing' ? slice.take + 1 : slice.take;
      return { ...slice, transport, positionMs, forceLoop, revision: slice.revision + 1, take };
    }
    case 'timeline/seek': {
      if (!slice.document) return slice;
      const positionMs = clampPosition(slice, action.positionMs);
      const transport = slice.transport === 'stopped' ? 'paused' : slice.transport;
      if (positionMs === slice.positionMs && transport === slice.transport && transport !== 'playing') return slice;
      return { ...slice, transport, positionMs, revision: slice.revision + 1 };
    }
    case 'timeline/setRecordArmed':
      return slice.recordArmed === action.armed ? slice : { ...slice, recordArmed: action.armed };
  }
}

/**
 * What loading settings does to the slice: a document that carries a timeline
 * (or an explicit `null`) replaces it, and the transport always stops — a
 * shared preset must not start performing on load.
 */
export function applyTimelineSettings(slice: TimelineSlice, timeline: Timeline | null | undefined): TimelineSlice {
  const document = timeline === undefined ? slice.document : timeline;
  if (document === slice.document && slice.transport === 'stopped' && slice.positionMs === 0) return slice;
  return {
    ...slice,
    document,
    transport: 'stopped',
    positionMs: 0,
    revision: slice.revision + 1,
    recordArmed: document ? slice.recordArmed : false,
    forceLoop: false,
  };
}
