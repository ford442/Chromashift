import type { EasingId } from './types';

/**
 * Easing curves over `u ∈ [0, 1]`, each with `f(0) = 0` and `f(1) = 1`.
 * `step` is 0 for the whole segment: the leaving key holds until the next.
 */
const EASINGS: Record<EasingId, (u: number) => number> = {
  linear: (u) => u,
  step: () => 0,
  easeIn: (u) => u * u * u,
  easeOut: (u) => 1 - (1 - u) ** 3,
  easeInOut: (u) => (u < 0.5 ? 4 * u * u * u : 1 - (-2 * u + 2) ** 3 / 2),
};

export const EASING_LABELS: Record<EasingId, string> = {
  linear: 'Linear',
  step: 'Step (hold)',
  easeIn: 'Ease in',
  easeOut: 'Ease out',
  easeInOut: 'Ease in-out',
};

/** `u` is clamped into `[0, 1]` first, so a caller's rounding cannot overshoot a key. */
export function ease(easing: EasingId, u: number): number {
  const t = u <= 0 ? 0 : u >= 1 ? 1 : u;
  return EASINGS[easing](t);
}
