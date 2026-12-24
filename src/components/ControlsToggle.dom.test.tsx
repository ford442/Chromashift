import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ControlsToggle } from './ControlsToggle';
import { CONTROLS_COLLAPSED_QUERY, initialControlsCollapsed } from './chromeLayout';

describe('ControlsToggle (#270)', () => {
  it('names its action and reports its state', () => {
    const { rerender } = render(<ControlsToggle collapsed={false} onToggle={() => {}} />);
    const open = screen.getByRole('button', { name: 'Hide controls' });
    expect(open.getAttribute('aria-expanded')).toBe('true');
    rerender(<ControlsToggle collapsed onToggle={() => {}} />);
    const closed = screen.getByRole('button', { name: 'Show controls' });
    expect(closed.getAttribute('aria-expanded')).toBe('false');
  });

  it('is a native <button type="button">, so Enter and Space activate it for free', () => {
    // happy-dom does not synthesise a click from a key press, so the keyboard
    // path itself is asserted in e2e/layout-audit.spec.ts against a real browser.
    const onToggle = vi.fn();
    render(<ControlsToggle collapsed={false} onToggle={onToggle} />);
    const button = screen.getByRole('button', { name: 'Hide controls' });
    expect(button.tagName).toBe('BUTTON');
    expect(button.getAttribute('type')).toBe('button');
    expect(button.hasAttribute('tabindex')).toBe(false);
    fireEvent.click(button);
    expect(onToggle).toHaveBeenCalledTimes(1);
  });
});

describe('initialControlsCollapsed (#270)', () => {
  const original = window.matchMedia;
  afterEach(() => {
    window.matchMedia = original;
  });

  function stubMatchMedia(matches: boolean) {
    const calls: string[] = [];
    window.matchMedia = ((query: string) => {
      calls.push(query);
      return { matches } as MediaQueryList;
    }) as typeof window.matchMedia;
    return calls;
  }

  it('starts collapsed where the query matches (a phone, upright or on its side)', () => {
    const calls = stubMatchMedia(true);
    expect(initialControlsCollapsed()).toBe(true);
    expect(calls).toEqual([CONTROLS_COLLAPSED_QUERY]);
  });

  it('starts open where it does not', () => {
    stubMatchMedia(false);
    expect(initialControlsCollapsed()).toBe(false);
  });

  it('agrees with the layout: narrow means below Tailwind\'s `sm`, 40rem', () => {
    expect(CONTROLS_COLLAPSED_QUERY).toContain('(width < 40rem)');
  });
});
