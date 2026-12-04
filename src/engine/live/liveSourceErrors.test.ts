import { describe, expect, it } from 'vitest';
import { describeLiveSourceError } from './liveSourceErrors';

const dom = (name: string, message = 'raw browser text') => new DOMException(message, name);

describe('describeLiveSourceError', () => {
  it('tells a camera refusal how to recover, not the browser\'s raw text', () => {
    const text = describeLiveSourceError(dom('NotAllowedError', 'Permission denied'), 'camera');
    expect(text).toMatch(/camera access was blocked/i);
    expect(text).toMatch(/try again/i);
    expect(text).not.toMatch(/Permission denied/);
  });

  it('reports a missing or busy camera distinctly', () => {
    expect(describeLiveSourceError(dom('NotFoundError'), 'camera')).toMatch(/no camera was found/i);
    expect(describeLiveSourceError(dom('NotReadableError'), 'camera')).toMatch(/another app/i);
  });

  it('treats a dismissed screen picker as the cancel it is', () => {
    expect(describeLiveSourceError(dom('NotAllowedError', 'Permission denied'), 'screen')).toMatch(
      /cancelled or blocked/i,
    );
  });

  it('names an unplayable video file', () => {
    expect(describeLiveSourceError(new Error('decode'), 'video-file')).toMatch(/could not be played as a video/i);
  });

  it("passes the manager's own sentences through", () => {
    expect(describeLiveSourceError(new Error('Camera capture is not supported in this browser.'), 'camera')).toBe(
      'Camera capture is not supported in this browser.',
    );
  });

  it('always says something for an error it does not know', () => {
    expect(describeLiveSourceError('weird', 'camera')).toMatch(/camera could not be started/i);
    expect(describeLiveSourceError(dom('UnknownError'), 'screen')).toMatch(/screen sharing could not be started/i);
  });
});
