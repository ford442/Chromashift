/**
 * The live half of the timeline: where the playhead is now, and which
 * parameters the performer has taken over by hand. It holds no React state and
 * draws nothing — the page's animation loop asks it for the session state with
 * the timeline applied ({@link TimelinePlayer.effectiveState}) and posts that
 * to the renderer, and reactive input modulates around the same state.
 *
 * Merge order is **timeline → reactive → manual**:
 *
 * - the timeline writes its sampled values over the store's state;
 * - audio modulation is computed from that result, so it swings around the
 *   performance, not around the static preset;
 * - a control moved while the timeline is engaged (playing or paused) is
 *   noticed as a change in the store's own value for that parameter
 *   ({@link TimelinePlayer.update}) and *overrides* the track until the next
 *   play. No control has to report its moves: the store is the record of what
 *   the performer did, because the timeline never writes into it.
 */

import { listParams, getParam, type ParamPath } from '../../state/params';
import type { ChromashiftState, TimelineSlice } from '../../state/types';
import { applyTimeline, timelineLocalTime } from './evaluate';
import type { Timeline } from './types';

export interface TimelineUpdate {
  /**
   * Parameters whose own value changed since the last update while the
   * timeline was engaged — the moves to record when armed. Empty otherwise.
   */
  moved: ParamPath[];
}

const NO_MOVES: TimelineUpdate = { moved: [] };

export class TimelinePlayer {
  private document: Timeline | null = null;
  private transport: TimelineSlice['transport'] = 'stopped';
  private forceLoop = false;
  private revision = -1;
  private take = -1;
  private anchorPositionMs = 0;
  private anchorAt = 0;
  private readonly overridden = new Set<ParamPath>();
  private overrideVersion = 0;
  private readonly baseline = new Map<ParamPath, number>();
  private lastBase: ChromashiftState | null = null;
  private lastUpdate: TimelineUpdate = NO_MOVES;
  private cache: {
    base: ChromashiftState;
    positionMs: number;
    document: Timeline;
    overrideVersion: number;
    state: ChromashiftState;
  } | null = null;

  /** Applied: playing or paused with a document. Stopped shows the session's own values. */
  get engaged(): boolean {
    return this.document !== null && this.transport !== 'stopped';
  }

  get playing(): boolean {
    return this.document !== null && this.transport === 'playing';
  }

  get looping(): boolean {
    return this.document !== null && (this.document.loop || this.forceLoop);
  }

  get durationMs(): number {
    return this.document?.durationMs ?? 0;
  }

  /** The parameters currently held by hand (for the panel's override marks). */
  overriddenPaths(): ReadonlySet<ParamPath> {
    return this.overridden;
  }

  /**
   * Bring the player in line with the store. Idempotent: the same `state`
   * twice is one update. A new transport revision re-anchors the clock at
   * `positionMs`; a new take (any play action) or a stop clears every manual
   * override — a seek does not. Then the store's parameter values are compared with the
   * last update's: while engaged, any that moved are overridden and returned.
   */
  update(state: ChromashiftState, now: number): TimelineUpdate {
    if (state === this.lastBase) return this.lastUpdate;
    const slice = state.timeline;
    this.document = slice.document;
    this.forceLoop = slice.forceLoop;
    if (slice.revision !== this.revision) {
      const newTake = slice.transport === 'playing' && slice.take !== this.take;
      if (newTake || slice.transport === 'stopped') this.clearOverrides();
      this.take = slice.take;
      this.revision = slice.revision;
      this.transport = slice.transport;
      this.anchorPositionMs = slice.positionMs;
      this.anchorAt = now;
    }

    const moved: ParamPath[] = [];
    const seen = new Set<ParamPath>();
    for (const { path } of listParams(state.layers.count)) {
      seen.add(path);
      const value = getParam(state, path);
      if (value === undefined) continue;
      const before = this.baseline.get(path);
      this.baseline.set(path, value);
      if (before !== undefined && !Object.is(before, value) && this.lastBase !== null) moved.push(path);
    }
    for (const path of this.baseline.keys()) if (!seen.has(path)) this.baseline.delete(path);

    if (this.engaged && moved.length > 0) {
      for (const path of moved) this.overridden.add(path);
      this.overrideVersion += 1;
    }
    this.lastBase = state;
    this.lastUpdate = this.engaged && moved.length > 0 ? { moved } : NO_MOVES;
    return this.lastUpdate;
  }

  /** The playhead at `now`, before wrapping or clamping. */
  rawPositionMs(now: number): number {
    return this.transport === 'playing' ? this.anchorPositionMs + (now - this.anchorAt) : this.anchorPositionMs;
  }

  /** The playhead at `now` inside the timeline: wrapped when looping, clamped otherwise. */
  positionMs(now: number): number {
    if (!this.document) return 0;
    return timelineLocalTime({ durationMs: this.document.durationMs, loop: this.looping }, this.rawPositionMs(now));
  }

  /** A non-looping play has run off the end. */
  ended(now: number): boolean {
    return this.playing && !this.looping && this.rawPositionMs(now) >= this.durationMs;
  }

  /**
   * `base` with the timeline applied at `now`, minus the overridden
   * parameters; `base` itself when the timeline is not engaged. Cached per
   * (`base`, playhead), so reactive input and the render forwarder can both
   * ask for this frame's state and the timeline is sampled once — and a paused
   * timeline is sampled once per store change, not once per frame.
   */
  effectiveState(base: ChromashiftState, now: number): ChromashiftState {
    const document = this.document;
    if (!document || this.transport === 'stopped') return base;
    const positionMs = this.rawPositionMs(now);
    const cached = this.cache;
    if (
      cached
      && cached.base === base
      && cached.positionMs === positionMs
      && cached.document === document
      && cached.overrideVersion === this.overrideVersion
    ) {
      return cached.state;
    }
    const playDoc = this.looping && !document.loop ? { ...document, loop: true } : document;
    const state = applyTimeline(base, playDoc, positionMs, this.overridden);
    this.cache = { base, positionMs, document, overrideVersion: this.overrideVersion, state };
    return state;
  }

  private clearOverrides(): void {
    if (this.overridden.size === 0) return;
    this.overridden.clear();
    this.overrideVersion += 1;
  }
}
