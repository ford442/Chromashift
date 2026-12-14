import { useMemo, useRef } from 'react';
import type { ReactiveModulation } from '../../engine/reactive/types';
import { TimelinePlayer } from '../../engine/timeline/TimelinePlayer';
import type { ReactiveRefs } from './types';

export function useReactiveRefs(): ReactiveRefs {
  const reactiveModRef = useRef<ReactiveModulation | null>(null);
  // One player for the app's lifetime; the animation loop keeps it in step with the store.
  const timelinePlayerRef = useRef<TimelinePlayer | null>(null);
  timelinePlayerRef.current ??= new TimelinePlayer();

  return useMemo(
    () => ({ reactiveModRef, timelinePlayerRef: timelinePlayerRef as ReactiveRefs['timelinePlayerRef'] }),
    [reactiveModRef, timelinePlayerRef],
  );
}
