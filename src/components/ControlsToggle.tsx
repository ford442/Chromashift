import { memo } from 'react';
import { CONTROLS_PANEL_ID } from './chromeLayout';

interface Props {
  collapsed: boolean;
  onToggle: () => void;
}

/**
 * Collapses and reopens the control panel. A native `<button>`, so mouse, touch
 * and keyboard (Enter / Space) all work with no extra handlers. It lives in the
 * panel's header while the panel is open and in the top bar while it is
 * collapsed — `data-controls-toggle` lets focus follow it across that move.
 */
export const ControlsToggle = memo(function ControlsToggle({ collapsed, onToggle }: Props) {
  const label = collapsed ? 'Show controls' : 'Hide controls';
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={!collapsed}
      aria-controls={CONTROLS_PANEL_ID}
      aria-label={label}
      title={label}
      data-controls-toggle=""
      data-testid="controls-toggle"
      className="min-w-8 min-h-8 px-2 rounded bg-zinc-800 hover:bg-zinc-700 border border-amber-500/30 text-amber-300 text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-400"
    >
      {collapsed ? '☰' : '«'}
    </button>
  );
});
