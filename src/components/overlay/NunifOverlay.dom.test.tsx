import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { OverlayProps } from './types';

// Panels are not under test here; stub them so a bare props bag suffices.
vi.mock('./PlayPanel', () => ({ PlayPanel: () => null }));
vi.mock('./RendererPanel', () => ({ RendererPanel: () => null }));
vi.mock('./LayerPanel', () => ({ LayerPanel: () => null }));
vi.mock('./TracerPanel', () => ({ TracerPanel: () => null }));
vi.mock('./ReactivePanel', () => ({ ReactivePanel: () => null }));
vi.mock('./UpscalePanel', () => ({ UpscalePanel: () => null }));
vi.mock('./DiagnosticsPanel', () => ({ DiagnosticsPanel: () => null }));
vi.mock('./ExportPanel', () => ({ ExportPanel: () => null }));
vi.mock('./PresetsPanel', () => ({ PresetsPanel: () => null }));
vi.mock('./ViewportPanel', () => ({ ViewportPanel: () => null }));
vi.mock('./TimelinePanel', () => ({ TimelinePanel: () => null }));

const { NunifOverlay } = await import('./NunifOverlay');

const props = new Proxy({} as OverlayProps, {
  get: (_t, k) => (k === 'isAutoPlayActive' ? false : () => {}),
});

describe('NunifOverlay collapse (#270)', () => {
  it('is a controlled panel: open renders it, collapsed renders nothing', () => {
    const { rerender } = render(<NunifOverlay {...props} collapsed={false} onToggleCollapsed={() => {}} />);
    expect(document.getElementById('nunif-controls-panel')).not.toBeNull();
    rerender(<NunifOverlay {...props} collapsed onToggleCollapsed={() => {}} />);
    expect(document.getElementById('nunif-controls-panel')).toBeNull();
  });

  it('its header toggle is a labelled button that asks the owner to collapse', () => {
    const onToggleCollapsed = vi.fn();
    render(<NunifOverlay {...props} collapsed={false} onToggleCollapsed={onToggleCollapsed} />);
    const hide = screen.getByRole('button', { name: 'Hide controls' });
    expect(hide.getAttribute('aria-expanded')).toBe('true');
    expect(hide.getAttribute('aria-controls')).toBe('nunif-controls-panel');
    fireEvent.click(hide);
    expect(onToggleCollapsed).toHaveBeenCalledTimes(1);
  });

  it('is a landmark with a name', () => {
    render(<NunifOverlay {...props} collapsed={false} onToggleCollapsed={() => {}} />);
    expect(screen.getByRole('complementary', { name: 'Controls' })).toBeTruthy();
  });

  it('header icon buttons have accessible names', () => {
    render(<NunifOverlay {...props} collapsed={false} onToggleCollapsed={() => {}} />);
    expect(screen.getByRole('button', { name: 'Start autoplay' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Reset settings' })).toBeTruthy();
  });
});
