import { act } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderAppHook } from '../test/renderAppHook';
import { useMediaHandlers, useUpscalerHandlers } from './useMediaHandlers';

const render = () =>
  renderAppHook((refs, store) =>
    useMediaHandlers({ refs, store, clearClassificationMask: () => {}, analyzeSource: () => Promise.resolve(128) }),
  );

afterEach(() => {
  vi.restoreAllMocks();
});

describe('useMediaHandlers: what a person is told when a source cannot be used (#270)', () => {
  it('says the renderer is not ready, instead of dropping a file picked while it starts', async () => {
    const { result } = render();
    await act(() => result.current.value.handleLoadSpecificImage('blob:http://localhost/x', 'cat.png'));
    expect(result.current.store.state.media.specificError).toBe('The renderer is not ready yet. Try again in a moment.');
  });

  it('says the renderer is not ready when Upscale Source is pressed before it is', async () => {
    const { result } = renderAppHook((refs, store) => useUpscalerHandlers(refs, store, () => {}));
    await act(() => result.current.value.handleUpscaleSource());
    expect(result.current.store.state.ui.upscaleError).toBe('The renderer is not ready yet. Try again in a moment.');
    expect(result.current.store.state.ui.upscaleBusy).toBe(false);
  });

  it('names the file, not its blob: address, when it cannot be read as an image', async () => {
    const { result } = render();
    act(() => result.current.store.actions.setGpuReady(true));
    vi.spyOn(result.current.refs.renderHostRef.current, 'loadSource').mockRejectedValue(
      new Error('Failed to load image: blob:http://localhost/x'),
    );
    vi.spyOn(console, 'error').mockImplementation(() => {});

    await act(() => result.current.value.handleLoadSpecificImage('blob:http://localhost/x', 'notes.txt'));
    const message = result.current.store.state.media.specificError;
    expect(message).toBe('“notes.txt” could not be read as an image.');
    expect(message).not.toMatch(/blob:/);
  });

  it('reports dropped files that could not be stored, and adds none of them', async () => {
    const { result } = render();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    // happy-dom has no createImageBitmap, so decoding the thumbnail fails — the same
    // outcome as a file that is not an image.
    const files = [new File(['x'], 'a.txt', { type: 'text/plain' }), new File(['x'], 'b.txt', { type: 'text/plain' })];
    await act(() => result.current.value.handleDropFiles(files));
    expect(result.current.store.state.media.specificError).toMatch(/^2 of 2 files could not be added/);
    expect(result.current.store.state.media.imageList).toEqual([]);
  });
});
