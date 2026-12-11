import type { TimelineDocument } from '../../engine/timeline/timeline';
import type { TimelineTransport } from '../types';
import type { ChromashiftDispatch } from './types';

export function createTimelineActions(dispatch: ChromashiftDispatch) {
  return {
    /** Replace or clear the timeline; the transport stops. */
    loadTimeline: (document: TimelineDocument | null) => dispatch({ type: 'timeline/load', document }),
    /** Play / pause / stop / seek — one dispatch per transport change, never per frame. */
    setTimelineTransport: (transport: TimelineTransport, positionMs?: number) =>
      dispatch({ type: 'timeline/transport', transport, positionMs }),
    setTimelineLoop: (loop: boolean) => dispatch({ type: 'timeline/setLoop', loop }),
  };
}
