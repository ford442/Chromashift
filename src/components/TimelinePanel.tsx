import { memo, useCallback, useMemo, useRef, useState } from 'react';
import { useRenderCount } from '../debug/renderCounts';
import { EASING_LABELS } from '../engine/timeline/easing';
import { timelineClock, useTimelinePosition } from '../engine/timeline/timelineClock';
import { EASING_IDS, type EasingId, type Timeline, type TimelineTrack } from '../engine/timeline/types';
import { getParam, listParams, paramDisplayLabel, paramSpec, type ParamPath } from '../state/params';
import type { TimelineAction } from '../state/timelineReducer';
import type { ChromashiftState, TimelineSlice } from '../state/types';

/** What the panel can do: stable across renders (see `useAppUiProps`). */
export interface TimelineControls {
  dispatch: (action: TimelineAction) => void;
  /** The store's current state, read on click — never subscribed to. */
  getState: () => ChromashiftState;
  /** Make the video export as long as the timeline (capped at the export's own limit). */
  setExportDurationSec: (seconds: number) => void;
}

interface Props {
  timeline: TimelineSlice;
  layerCount: number;
  controls: TimelineControls;
  /** Below `sm` the open control panel is a drawer over everything; hide behind it, as the bars do. */
  hiddenBehindDrawer?: boolean;
}

const KEY_NUDGE_MS = 100;
const DRAG_SNAP_MS = 10;
/** The export panel's longest duration. */
const MAX_EXPORT_SEC = 60;

function formatTime(ms: number): string {
  const total = Math.max(0, ms) / 1000;
  const minutes = Math.floor(total / 60);
  const seconds = total - minutes * 60;
  return `${minutes}:${seconds.toFixed(2).padStart(5, '0')}`;
}

function trackLabel(path: ParamPath): string {
  return paramDisplayLabel(paramSpec(path));
}

/** Where the playhead is right now, read without subscribing (for click handlers). */
function currentPosition(): number {
  return timelineClock.get();
}

interface Selection {
  path: ParamPath;
  index: number;
}

/** The time readout: subscribes to the playhead on its own, so nothing else re-renders per frame. */
function TimeReadout({ durationMs }: { durationMs: number }) {
  const position = useTimelinePosition();
  return (
    <span className="tabular-nums text-amber-100" aria-live="off">
      {formatTime(position)} / {formatTime(durationMs)}
    </span>
  );
}

function Scrubber({ durationMs, onSeek }: { durationMs: number; onSeek: (ms: number) => void }) {
  const position = useTimelinePosition();
  return (
    <input
      type="range"
      aria-label="Timeline playhead"
      min={0}
      max={durationMs}
      step={10}
      value={Math.min(position, durationMs)}
      onChange={(e) => onSeek(Number(e.target.value))}
      className="flex-1 min-w-24 accent-amber-400"
    />
  );
}

function Playhead({ durationMs }: { durationMs: number }) {
  const position = useTimelinePosition();
  const left = durationMs > 0 ? (Math.min(position, durationMs) / durationMs) * 100 : 0;
  return <div aria-hidden className="absolute top-0 bottom-0 w-px bg-amber-300/80 pointer-events-none" style={{ left: `${left}%` }} />;
}

interface LaneProps {
  track: TimelineTrack;
  durationMs: number;
  selected: number | null;
  onSelect: (selection: Selection) => void;
  dispatch: (action: TimelineAction) => void;
}

const TrackLane = memo(function TrackLane({ track, durationMs, selected, onSelect, dispatch }: LaneProps) {
  const laneRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{ index: number; pointerId: number } | null>(null);
  const label = trackLabel(track.path);

  const timeAt = useCallback((clientX: number) => {
    const rect = laneRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return 0;
    const u = Math.min(Math.max((clientX - rect.left) / rect.width, 0), 1);
    return Math.round((u * durationMs) / DRAG_SNAP_MS) * DRAG_SNAP_MS;
  }, [durationMs]);

  const moveKey = useCallback((index: number, timeMs: number) => {
    dispatch({ type: 'timeline/updateKey', path: track.path, index, patch: { timeMs } });
  }, [dispatch, track.path]);

  return (
    <div
      ref={laneRef}
      className="relative h-6 flex-1 min-w-0 rounded bg-black/40 border border-amber-500/20"
      onPointerMove={(e) => {
        const drag = dragRef.current;
        if (drag && drag.pointerId === e.pointerId) moveKey(drag.index, timeAt(e.clientX));
      }}
      onPointerUp={(e) => {
        if (dragRef.current?.pointerId === e.pointerId) dragRef.current = null;
      }}
      onPointerCancel={() => { dragRef.current = null; }}
    >
      <Playhead durationMs={durationMs} />
      {track.keys.map((key, index) => {
        const left = durationMs > 0 ? (key.timeMs / durationMs) * 100 : 0;
        const isSelected = selected === index;
        return (
          <button
            // Keys are positional: a drag never reorders them (see `updateKey`).
            key={index}
            type="button"
            aria-label={`${label} key ${index + 1} at ${formatTime(key.timeMs)}, value ${key.value.toFixed(3)}`}
            aria-pressed={isSelected}
            className={`absolute top-1/2 w-3 h-3 -translate-x-1/2 -translate-y-1/2 rotate-45 border touch-none ${
              isSelected ? 'bg-amber-300 border-white' : 'bg-amber-600 border-amber-200/60'
            } ${key.easing === 'step' ? 'rounded-none' : 'rounded-[2px]'}`}
            style={{ left: `${left}%` }}
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture?.(e.pointerId);
              laneRef.current?.setPointerCapture?.(e.pointerId);
              dragRef.current = { index, pointerId: e.pointerId };
              onSelect({ path: track.path, index });
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
                e.preventDefault();
                moveKey(index, key.timeMs + (e.key === 'ArrowLeft' ? -KEY_NUDGE_MS : KEY_NUDGE_MS));
              } else if (e.key === 'Delete' || e.key === 'Backspace') {
                e.preventDefault();
                dispatch({ type: 'timeline/removeKey', path: track.path, index });
              }
            }}
          />
        );
      })}
    </div>
  );
});

function KeyInspector({
  document,
  selection,
  dispatch,
}: {
  document: Timeline;
  selection: Selection;
  dispatch: (action: TimelineAction) => void;
}) {
  const track = document.tracks.find((t) => t.path === selection.path);
  const key = track?.keys[selection.index];
  if (!track || !key) return null;
  const spec = paramSpec(track.path);
  const patch = (p: { timeMs?: number; value?: number; easing?: EasingId }) => {
    dispatch({ type: 'timeline/updateKey', path: selection.path, index: selection.index, patch: p });
  };
  return (
    <div className="flex flex-wrap items-center gap-2 text-[10px] font-mono text-amber-200/80" aria-label="Selected key">
      <span className="text-amber-100">{trackLabel(track.path)} · key {selection.index + 1}</span>
      <label className="flex items-center gap-1">
        Time (s)
        <input
          type="number"
          min={0}
          max={document.durationMs / 1000}
          step={0.01}
          value={(key.timeMs / 1000).toFixed(2)}
          onChange={(e) => patch({ timeMs: Number(e.target.value) * 1000 })}
          className="w-16 bg-zinc-900 border border-amber-500/30 rounded px-1 py-0.5 text-amber-100"
        />
      </label>
      <label className="flex items-center gap-1">
        Value{spec.unit ? ` (${spec.unit})` : ''}
        <input
          type="number"
          min={spec.min}
          max={spec.max}
          step={spec.step ?? 0.01}
          value={key.value}
          onChange={(e) => patch({ value: Number(e.target.value) })}
          className="w-20 bg-zinc-900 border border-amber-500/30 rounded px-1 py-0.5 text-amber-100"
        />
      </label>
      <label className="flex items-center gap-1">
        Easing
        <select
          value={key.easing}
          onChange={(e) => patch({ easing: e.target.value as EasingId })}
          className="bg-zinc-900 border border-amber-500/30 rounded px-1 py-0.5 text-amber-100"
        >
          {EASING_IDS.map((id) => <option key={id} value={id}>{EASING_LABELS[id]}</option>)}
        </select>
      </label>
      <button
        type="button"
        className="px-2 py-0.5 rounded border border-red-400/40 text-red-200 hover:bg-red-900/30"
        onClick={() => dispatch({ type: 'timeline/removeKey', path: selection.path, index: selection.index })}
      >
        Delete key
      </button>
    </div>
  );
}

function DurationInput({ durationMs, dispatch }: { durationMs: number; dispatch: (action: TimelineAction) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft === null) return;
    const seconds = Number(draft);
    if (Number.isFinite(seconds)) dispatch({ type: 'timeline/setDuration', durationMs: seconds * 1000 });
    setDraft(null);
  };
  return (
    <label className="flex items-center gap-1">
      Length (s)
      <input
        type="number"
        min={0.1}
        max={600}
        step={0.5}
        value={draft ?? String(durationMs / 1000)}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => { if (e.key === 'Enter') commit(); }}
        className="w-16 bg-zinc-900 border border-amber-500/30 rounded px-1 py-0.5 text-amber-100"
      />
    </label>
  );
}

const buttonClass = 'px-2 py-0.5 rounded border border-amber-500/30 text-amber-100 hover:bg-amber-900/40 disabled:opacity-40';

/**
 * The performance timeline (#224): a transport, a scrubber, and one keyframe
 * lane per automated parameter. Collapsed it is a single transport row under
 * the stage.
 *
 * Re-renders only when the timeline slice changes (edits and transport), never
 * per frame: the playhead, the readout and the scrubber subscribe to
 * `timelineClock` themselves.
 */
export const TimelinePanel = memo(function TimelinePanel({ timeline, layerCount, controls, hiddenBehindDrawer = false }: Props) {
  useRenderCount('TimelinePanel');
  const { dispatch, getState, setExportDurationSec } = controls;
  const { document, transport, recordArmed } = timeline;
  const [expanded, setExpanded] = useState(false);
  const [selection, setSelection] = useState<Selection | null>(null);

  const untracked = useMemo(() => {
    const tracked = new Set(document?.tracks.map((t) => t.path) ?? []);
    return listParams(layerCount).filter((spec) => !tracked.has(spec.path));
  }, [document, layerCount]);

  const seek = useCallback((positionMs: number) => dispatch({ type: 'timeline/seek', positionMs }), [dispatch]);
  const play = () => {
    // From the end of a non-looping timeline, play starts over.
    const atEnd = document !== null && !document.loop && timeline.positionMs >= document.durationMs;
    dispatch({ type: 'timeline/transport', transport: 'playing', positionMs: atEnd ? 0 : timeline.positionMs });
  };
  const pause = () => {
    // Pause where the clock is now, not where the play started.
    dispatch({ type: 'timeline/transport', transport: 'paused', positionMs: currentPosition() });
  };
  const keyAtPlayhead = (path: ParamPath) => {
    const value = getParam(getState(), path) ?? paramSpec(path).default;
    dispatch({ type: 'timeline/upsertKey', path, timeMs: currentPosition(), value });
  };

  // Its own row of the page grid, between the previews and the bottom bar (`AppUI`).
  const region = `z-30 col-start-2 row-start-5 min-w-0 ${hiddenBehindDrawer ? 'max-sm:invisible' : ''}`;

  const toggle = (
    <button
      type="button"
      className={buttonClass}
      aria-expanded={expanded}
      aria-controls="timeline-panel-body"
      onClick={() => setExpanded((open) => !open)}
    >
      Timeline {expanded ? '▾' : '▴'}
    </button>
  );

  if (!document) {
    return (
      <section data-region="timeline" aria-label="Timeline" className={`${region} flex flex-wrap items-center gap-2 px-2 py-1 text-[10px] font-mono text-amber-200/80 border-t border-amber-500/20 bg-black/40`}>
        <span className="uppercase tracking-wider text-amber-300">Timeline</span>
        <button type="button" className={buttonClass} onClick={() => { dispatch({ type: 'timeline/create' }); setExpanded(true); }}>
          New timeline
        </button>
        <span className="text-amber-200/50">Keyframe any slider over time; plays live, in exports and in kiosk attract.</span>
      </section>
    );
  }

  return (
    <section data-region="timeline" aria-label="Timeline" className={`${region} flex flex-col gap-1 px-2 py-1 text-[10px] font-mono text-amber-200/80 border-t border-amber-500/20 bg-black/40 max-h-[40vh]`}>
      <div className="flex flex-wrap items-center gap-2">
        {toggle}
        {transport === 'playing'
          ? <button type="button" className={buttonClass} aria-label="Pause timeline" onClick={pause}>Pause</button>
          : <button type="button" className={buttonClass} aria-label="Play timeline" onClick={play}>Play</button>}
        <button
          type="button"
          className={buttonClass}
          aria-label="Stop timeline"
          disabled={transport === 'stopped'}
          onClick={() => dispatch({ type: 'timeline/transport', transport: 'stopped' })}
        >
          Stop
        </button>
        <button
          type="button"
          className={`${buttonClass} ${recordArmed ? 'bg-red-900/60 border-red-400/60 text-red-100' : ''}`}
          aria-label="Record timeline keys"
          aria-pressed={recordArmed}
          title="While armed, moving a control writes a key at the playhead"
          onClick={() => dispatch({ type: 'timeline/setRecordArmed', armed: !recordArmed })}
        >
          ● Rec
        </button>
        <label className="flex items-center gap-1">
          <input
            type="checkbox"
            checked={document.loop}
            onChange={(e) => dispatch({ type: 'timeline/setLoop', loop: e.target.checked })}
          />
          Loop
        </label>
        <TimeReadout durationMs={document.durationMs} />
        <Scrubber durationMs={document.durationMs} onSeek={seek} />
      </div>

      {expanded && (
        <div id="timeline-panel-body" className="flex flex-col gap-1 overflow-y-auto min-h-0">
          <div className="flex flex-wrap items-center gap-2">
            <DurationInput durationMs={document.durationMs} dispatch={dispatch} />
            <label className="flex items-center gap-1">
              Add track
              <select
                value=""
                onChange={(e) => {
                  if (e.target.value) dispatch({ type: 'timeline/addTrack', path: e.target.value as ParamPath });
                }}
                className="bg-zinc-900 border border-amber-500/30 rounded px-1 py-0.5 text-amber-100 max-w-48"
              >
                <option value="">Parameter…</option>
                {untracked.map((spec) => <option key={spec.path} value={spec.path}>{paramDisplayLabel(spec)}</option>)}
              </select>
            </label>
            <button
              type="button"
              className={buttonClass}
              title={`Set the video export duration to the timeline length (max ${MAX_EXPORT_SEC}s)`}
              onClick={() => setExportDurationSec(Math.min(MAX_EXPORT_SEC, document.durationMs / 1000))}
            >
              Export length = timeline
            </button>
            <button
              type="button"
              className="px-2 py-0.5 rounded border border-red-400/40 text-red-200 hover:bg-red-900/30"
              onClick={() => { setSelection(null); dispatch({ type: 'timeline/setDocument', document: null }); }}
            >
              Remove timeline
            </button>
          </div>

          {document.tracks.length === 0 && (
            <p className="text-amber-200/50">Add a track, then press ◆ to key the current value at the playhead — or arm ● Rec and move the control.</p>
          )}

          {document.tracks.map((track) => (
            <div key={track.path} className="flex items-center gap-2">
              <span className="w-40 shrink-0 truncate text-amber-100" title={track.path}>{trackLabel(track.path)}</span>
              <button
                type="button"
                className={buttonClass}
                aria-label={`Add a ${trackLabel(track.path)} key at the playhead`}
                onClick={() => keyAtPlayhead(track.path)}
              >
                ◆
              </button>
              <TrackLane
                track={track}
                durationMs={document.durationMs}
                selected={selection?.path === track.path ? selection.index : null}
                onSelect={setSelection}
                dispatch={dispatch}
              />
              <button
                type="button"
                className={buttonClass}
                aria-label={`Remove the ${trackLabel(track.path)} track`}
                onClick={() => {
                  if (selection?.path === track.path) setSelection(null);
                  dispatch({ type: 'timeline/removeTrack', path: track.path });
                }}
              >
                ✕
              </button>
            </div>
          ))}

          {selection && <KeyInspector document={document} selection={selection} dispatch={dispatch} />}
        </div>
      )}
    </section>
  );
});
