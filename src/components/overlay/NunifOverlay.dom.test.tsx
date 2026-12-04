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

const { NunifOverlay } = await import('./NunifOverlay');

const props = new Proxy({} as OverlayProps, {
  get: (_t, k) => (k === 'isAutoPlayActive' ? false : () => {}),
});

describe('NunifOverlay collapse (#270)', () => {
  it('collapses and reopens via a labelled toggle button', () => {
    render(<NunifOverlay {...props} />);
    const hide = screen.getByRole('button', { name: 'Hide controls' });
    expect(hide.getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(hide);
    expect(document.getElementById('nunif-controls-panel')).toBeNull();
    const show = screen.getByRole('button', { name: 'Show controls' });
    expect(show.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(show);
    expect(document.getElementById('nunif-controls-panel')).not.toBeNull();
  });

  it('header icon buttons have accessible names', () => {
    render(<NunifOverlay {...props} />);
    expect(screen.getByRole('button', { name: 'Start autoplay' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Reset settings' })).toBeTruthy();
  });
});
