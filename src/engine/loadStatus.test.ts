import { afterEach, describe, expect, it, vi } from 'vitest';
import { getLoadStatus, hasLoadRetry, loadStatus, registerLoadRetry, runLoadRetry } from './loadStatus';

afterEach(() => loadStatus.resetForTests());

describe('loadStatus', () => {
  it('starts in the first-load state: the renderer is starting, nothing else is', () => {
    expect(getLoadStatus()).toEqual({ renderer: 'starting', corpus: { phase: 'idle' }, image: { phase: 'idle' } });
  });

  it('follows the image list from loading to failed and back to ready', () => {
    loadStatus.corpusLoading();
    expect(getLoadStatus().corpus.phase).toBe('loading');
    loadStatus.corpusFailed('The image list could not be loaded.');
    expect(getLoadStatus().corpus).toEqual({ phase: 'failed', message: 'The image list could not be loaded.' });
    loadStatus.corpusReady();
    expect(getLoadStatus().corpus.phase).toBe('ready');
  });

  it('records when an image load began, and clears it on success', () => {
    vi.spyOn(Date, 'now').mockReturnValue(1234);
    loadStatus.imageLoading('cat.png');
    expect(getLoadStatus().image).toEqual({ phase: 'loading', label: 'cat.png', since: 1234 });
    loadStatus.imageFailed('cat.png', 'nope');
    expect(getLoadStatus().image).toEqual({ phase: 'failed', label: 'cat.png', message: 'nope' });
    loadStatus.imageReady();
    expect(getLoadStatus().image.phase).toBe('idle');
    vi.restoreAllMocks();
  });

  it('does not notify when the renderer phase or image phase did not change', () => {
    const before = getLoadStatus();
    loadStatus.imageReady();
    loadStatus.rendererStarting();
    expect(getLoadStatus()).toBe(before);
    loadStatus.rendererReady();
    expect(getLoadStatus().renderer).toBe('ready');
  });
});

describe('load retry', () => {
  it('runs whatever the loading hook registered, and only while it is registered', () => {
    const retry = vi.fn();
    expect(hasLoadRetry('image')).toBe(false);
    const unregister = registerLoadRetry('image', retry);
    expect(hasLoadRetry('image')).toBe(true);
    runLoadRetry('image');
    expect(retry).toHaveBeenCalledTimes(1);
    unregister();
    runLoadRetry('image');
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it('keeps a newer registration when an older one unregisters late', () => {
    const first = vi.fn();
    const second = vi.fn();
    const unregisterFirst = registerLoadRetry('corpus', first);
    registerLoadRetry('corpus', second);
    unregisterFirst();
    runLoadRetry('corpus');
    expect(second).toHaveBeenCalledTimes(1);
    expect(first).not.toHaveBeenCalled();
  });
});
