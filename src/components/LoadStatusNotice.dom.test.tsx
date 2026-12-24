import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LoadStatusNotice, SLOW_IMAGE_MS } from './LoadStatusNotice';
import { loadStatus, registerLoadRetry } from '../engine/loadStatus';

function renderNotice(props: Partial<{ suppress: boolean; canTryAnother: boolean }> = {}) {
  return render(<LoadStatusNotice suppress={false} canTryAnother {...props} />);
}

beforeEach(() => {
  vi.useFakeTimers();
  loadStatus.resetForTests();
});
afterEach(() => {
  vi.useRealTimers();
  loadStatus.resetForTests();
});

describe('LoadStatusNotice (#270)', () => {
  it('shows the first-load state while the renderer starts', () => {
    renderNotice();
    expect(screen.getByRole('status').textContent).toMatch(/starting the renderer/i);
    expect(screen.getByTestId('load-status').getAttribute('data-state')).toBe('starting');
  });

  it('says the image list is loading, then goes quiet once it is', () => {
    renderNotice();
    act(() => {
      loadStatus.rendererReady();
      loadStatus.corpusLoading();
    });
    expect(screen.getByRole('status').textContent).toMatch(/loading the image list/i);
    act(() => loadStatus.corpusReady());
    expect(screen.queryByTestId('load-status')).toBeNull();
  });

  it('shows a failed image list as an alert with a Retry that runs the registered retry', () => {
    const retry = vi.fn();
    const unregister = registerLoadRetry('corpus', retry);
    renderNotice();
    act(() => {
      loadStatus.rendererReady();
      loadStatus.corpusFailed('The image list could not be loaded: the server answered HTTP 503.');
    });
    expect(screen.getByRole('alert').textContent).toMatch(/HTTP 503/);
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(retry).toHaveBeenCalledTimes(1);
    unregister();
  });

  it('stays silent for a quick image and speaks up only for a slow one', () => {
    renderNotice();
    act(() => {
      loadStatus.rendererReady();
      loadStatus.corpusReady();
      loadStatus.imageLoading('cat.png');
    });
    act(() => {
      vi.advanceTimersByTime(SLOW_IMAGE_MS - 1);
    });
    expect(screen.queryByTestId('load-status')).toBeNull();
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(screen.getByRole('status').textContent).toMatch(/still loading cat\.png/i);
    act(() => loadStatus.imageReady());
    expect(screen.queryByTestId('load-status')).toBeNull();
  });

  it('starts the next image quiet again rather than inheriting the last one\'s slowness', () => {
    renderNotice();
    act(() => {
      loadStatus.rendererReady();
      loadStatus.corpusReady();
      loadStatus.imageLoading('a.png');
    });
    act(() => {
      vi.advanceTimersByTime(SLOW_IMAGE_MS + 10);
    });
    expect(screen.queryByTestId('load-status')).not.toBeNull();
    act(() => {
      vi.advanceTimersByTime(5);
      loadStatus.imageLoading('b.png');
    });
    expect(screen.queryByTestId('load-status')).toBeNull();
  });

  it('offers Retry and Try another image for a failed image, and each runs its own handler', () => {
    const retry = vi.fn();
    const other = vi.fn();
    const off = [registerLoadRetry('image', retry), registerLoadRetry('other-image', other)];
    renderNotice();
    act(() => {
      loadStatus.rendererReady();
      loadStatus.corpusReady();
      loadStatus.imageFailed('cat.png', 'images.example.org did not respond.');
    });
    expect(screen.getByRole('alert').textContent).toMatch(/images\.example\.org did not respond/);
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    fireEvent.click(screen.getByRole('button', { name: 'Try another image' }));
    expect(retry).toHaveBeenCalledTimes(1);
    expect(other).toHaveBeenCalledTimes(1);
    off.forEach((fn) => fn());
  });

  it('does not offer another image when there is only one', () => {
    renderNotice({ canTryAnother: false });
    act(() => {
      loadStatus.rendererReady();
      loadStatus.corpusReady();
      loadStatus.imageFailed('cat.png', 'failed');
    });
    expect(screen.queryByRole('button', { name: 'Try another image' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeTruthy();
  });

  it('yields to a GPU error that has its own message', () => {
    renderNotice({ suppress: true });
    expect(screen.queryByTestId('load-status')).toBeNull();
  });
});
