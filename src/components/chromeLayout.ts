/**
 * Where the control panel starts (#270).
 *
 * The panel is 24 rem wide. Where that would leave the canvas no room — a phone
 * held upright (narrower than Tailwind's `sm`, 40 rem) or on its side (shorter
 * than 32 rem) — it starts collapsed, so the canvas is the first thing on screen.
 * Everywhere else it starts open and the stage takes the space beside it.
 *
 * The query uses the same 40 rem as the `max-sm:` / `sm:` classes in the layout,
 * so the initial state and the CSS never disagree about what a narrow screen is.
 */
export const CONTROLS_COLLAPSED_QUERY = '(width < 40rem), (height < 32rem)';

export function initialControlsCollapsed(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia(CONTROLS_COLLAPSED_QUERY).matches;
}

/** `id` of the panel the toggle controls. */
export const CONTROLS_PANEL_ID = 'nunif-controls-panel';
