/**
 * The sentence shown when a live source (camera, screen share, video file)
 * cannot start (#270). Browsers report the same refusals in different words —
 * `Permission denied`, `Permission dismissed`, `Requested device not found` — and
 * a person who clicked "Camera" needs to know what to do next, not read a
 * `DOMException` name.
 */
import type { LiveSourceKind } from './LiveSource';

/** `error.name` when it is one a `DOMException` or `TypeError` carries, else `''`. */
function nameOf(error: unknown): string {
  return error instanceof Error ? error.name : '';
}

export function describeLiveSourceError(error: unknown, kind: LiveSourceKind): string {
  const name = nameOf(error);
  if (kind === 'camera') {
    if (name === 'NotAllowedError' || name === 'SecurityError') {
      return "Camera access was blocked. Allow the camera for this site in your browser's address bar, then try again.";
    }
    if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'No camera was found on this device.';
    if (name === 'NotReadableError' || name === 'AbortError') {
      return 'The camera could not be started. Another app may be using it.';
    }
  }
  if (kind === 'screen') {
    // Cancelling the browser's picker rejects with NotAllowedError, the same as a block.
    if (name === 'NotAllowedError' || name === 'SecurityError') {
      return 'Screen sharing was cancelled or blocked. Choose a screen or window to share, then try again.';
    }
    if (name === 'NotFoundError') return 'There is no screen or window to share.';
    if (name === 'NotReadableError' || name === 'AbortError') return 'The screen could not be captured.';
  }
  if (kind === 'video-file') {
    return 'That file could not be played as a video. Try an MP4 or WebM file.';
  }
  // The manager's own messages ("… is not supported in this browser.") are already sentences.
  if (error instanceof Error && error.message && !(error instanceof DOMException)) return error.message;
  return kind === 'camera'
    ? 'The camera could not be started.'
    : kind === 'screen'
      ? 'Screen sharing could not be started.'
      : 'That file could not be played as a video.';
}
