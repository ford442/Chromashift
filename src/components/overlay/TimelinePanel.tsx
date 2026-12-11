import { memo, useCallback } from 'react';
import { currentTimelinePosition, useTimelinePosition } from '../../engine/telemetryStore';
import { paramDisplayLabel, paramSpec } from '../../state/params';
import type { TimelineSlice } from '../../state/types';
import type { TimelinePanelProps } from './types';
import { useRenderCount } from '../../debug/renderCounts';

const formatSeconds = (ms: number): string => `${(ms / 1000).toFixed(2)}s`;

/** Where the playhead is: the service's published position while playing, the store's otherwise. */
function usePlayheadMs(timeline: TimelineSlice): number {
  const live = useTimelinePosition();
  return timeline.transport === 'playing' && live !== null ? live : timeline.positionMs;
}

/**
 * The seek bar and its readout. The only part of the panel that subscribes to
 * the playing position (5×/s from the telemetry store), so a playing timeline
 * re-renders this and nothing else.
 */
const TimelineSeek = memo(function TimelineSeek({
  timeline,
  onSeek,
}: {
  timeline: TimelineSlice;
  onSeek: (positionMs: number) => void;
}) {
  useRenderCount('TimelineSeek');
  const durationMs = timeline.document?.durationMs ?? 0;
  const playheadMs = usePlayheadMs(timeline);
  return (
    <div className="flex items-center gap-2">
      <input
        type="range"
        min={0}
        max={durationMs}
        step={10}
        value={playheadMs}
        aria-label="Timeline position"
        onChange={(e) => onSeek(Number(e.target.value))}
        className="flex-1 h-1 accent-fuchsia-400"
      />
      <span className="text-[10px] font-mono tabular-nums text-fuchsia-200 whitespace-nowrap" data-testid="timeline-position">
        {formatSeconds(playheadMs)} / {formatSeconds(durationMs)}
      </span>
    </div>
  );
});

function trackLabel(target: string): string {
  try {
    return paramDisplayLabel(paramSpec(target as Parameters<typeof paramSpec>[0]));
  } catch {
    return target;
  }
}

/**
 * Keyframe timeline transport (schema v9): stop / play-pause / loop, a seek,
 * and the track list. The document itself arrives with a preset file or URL;
 * a curve editor is out of scope (#224).
 */
export const TimelinePanel = memo(function TimelinePanel({
  timeline,
  onTimelineTransport,
  onTimelineLoopChange,
}: TimelinePanelProps) {
  useRenderCount('TimelinePanel');
  const document = timeline.document;
  const playing = timeline.transport === 'playing';

  // Seeking while playing keeps playing from there; otherwise it holds the pose there.
  const handleSeek = useCallback(
    (positionMs: number) => onTimelineTransport(playing ? 'playing' : 'paused', positionMs),
    [onTimelineTransport, playing],
  );

  if (!document) {
    return (
      <div className="panel-3d text-[10px] text-zinc-400 font-mono" data-testid="timeline-empty">
        ⏱ No timeline — import a preset file that carries one.
      </div>
    );
  }

  return (
    <div className="panel-3d space-y-2" data-testid="timeline-panel">
      <div className="text-[10px] text-fuchsia-300 font-mono uppercase tracking-wider">⏱ Timeline</div>
      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => onTimelineTransport('stopped')}
          disabled={timeline.transport === 'stopped'}
          className="flex-1 text-xs px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 border border-fuchsia-500/30 disabled:opacity-50"
        >
          Stop
        </button>
        <button
          type="button"
          onClick={() => (playing
            ? onTimelineTransport('paused', currentTimelinePosition() ?? timeline.positionMs)
            : onTimelineTransport('playing'))}
          aria-pressed={playing}
          className={`flex-1 text-xs px-2 py-1 rounded transition-all ${
            playing ? 'bg-fuchsia-600 hover:bg-fuchsia-500 text-white' : 'bg-zinc-800 hover:bg-zinc-700 border border-fuchsia-500/30'
          }`}
        >
          {playing ? 'Pause' : 'Play'}
        </button>
        <label className="flex items-center gap-1 text-xs text-fuchsia-100">
          <input
            type="checkbox"
            checked={document.loop}
            onChange={(e) => onTimelineLoopChange(e.target.checked)}
            className="accent-fuchsia-400"
          />
          Loop
        </label>
      </div>
      <TimelineSeek timeline={timeline} onSeek={handleSeek} />
      <ul className="text-[10px] font-mono text-fuchsia-100/80 space-y-0.5" aria-label="Timeline tracks">
        {document.tracks.map((track) => (
          <li key={track.target} className="flex justify-between gap-2">
            <span className="truncate">{trackLabel(track.target)}</span>
            <span className="tabular-nums text-zinc-400">{track.keys.length} key{track.keys.length === 1 ? '' : 's'}</span>
          </li>
        ))}
      </ul>
    </div>
  );
});
