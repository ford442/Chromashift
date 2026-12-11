import { withParam } from '../../state/params';
import type { ChromashiftState } from '../../state/types';
import type { TimelinePatch, TimelineTarget } from './timeline';

/**
 * `state` with a timeline patch written through the parameter registry — the
 * same coercion a slider, a MIDI binding or a preset load applies. For
 * consumers that build frames from the store (video export, headless); the
 * live loop writes into its own frame instead (`applyTimelinePatchToRendererState`).
 */
export function applyTimelinePatchToState(state: ChromashiftState, patch: TimelinePatch): ChromashiftState {
  let next = state;
  for (const target of Object.keys(patch) as TimelineTarget[]) {
    next = withParam(next, target, patch[target]!);
  }
  return next;
}
