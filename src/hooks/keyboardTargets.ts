/**
 * Space activates a focused button, link or summary; Enter does too. A global
 * single-key shortcut (Space = pause) that calls `preventDefault()` there eats
 * the activation, so a keyboard user could not press any button with Space —
 * the control panel's toggle included (#270). Shortcuts skip these targets.
 */
const SPACE_ACTIVATES =
  'button, a[href], summary, [role="button"], [role="switch"], [role="checkbox"], [role="menuitem"], [role="tab"]';

export function activatesOnSpace(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest(SPACE_ACTIVATES) !== null;
}
