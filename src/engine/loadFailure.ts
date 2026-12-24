/**
 * Turns a failed fetch or decode into one sentence a visitor can act on (#270).
 *
 * The loaders throw plain `Error`s whose text carries the cause —
 * `Failed to load image: <url> (HTTP 404)`, a `TypeError: Failed to fetch` for
 * a network or CORS refusal, `Failed to load image: <url>` for bytes the
 * browser cannot decode — so the cause is read back out of the message. Kept
 * pure (no DOM, no React) so it is unit-testable.
 */

export type LoadFailureCause =
  | { kind: 'http'; status: number }
  | { kind: 'network' }
  | { kind: 'decode' }
  | { kind: 'malformed' }
  | { kind: 'unknown' };

/** What went wrong, from the error a loader threw. */
export function classifyLoadFailure(error: unknown): LoadFailureCause {
  const message = error instanceof Error ? error.message : String(error);
  const http = /\bHTTP (\d{3})\b/.exec(message);
  if (http) return { kind: 'http', status: Number(http[1]) };
  if (error instanceof TypeError || /failed to fetch|networkerror|load failed|network request failed/i.test(message)) {
    return { kind: 'network' };
  }
  if (/manifest/i.test(message)) return { kind: 'malformed' };
  if (/failed to load image|could not be decoded|unable to decode|InvalidStateError/i.test(message)) {
    return { kind: 'decode' };
  }
  return { kind: 'unknown' };
}

/**
 * The host a URL is served from, for naming it in a message. `null` for a
 * local file (`blob:` / `data:`) and for an address that does not parse.
 * Relative URLs resolve against `base`, so the corpus's own `./corpus/x.png`
 * reports this site.
 */
export function hostOf(url: string, base: string = typeof location === 'undefined' ? 'http://localhost/' : location.href): string | null {
  try {
    const parsed = new URL(url, base);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return parsed.host || null;
  } catch {
    return null;
  }
}

/** True when `url` is an address the browser could never fetch. */
export function isInvalidUrl(url: string): boolean {
  try {
    new URL(url, typeof location === 'undefined' ? 'http://localhost/' : location.href);
    return false;
  } catch {
    return true;
  }
}

/** The sentence for the image-list (`images.json`) failing to load. */
export function describeCorpusFailure(error: unknown): string {
  const cause = classifyLoadFailure(error);
  switch (cause.kind) {
    case 'http':
      return `The image list could not be loaded: the server answered HTTP ${cause.status}.`;
    case 'network':
      return 'The image list could not be loaded: this site could not be reached. Check your connection.';
    case 'malformed':
      return 'The image list could not be read: it is not in the expected format.';
    default:
      return 'The image list could not be loaded.';
  }
}

/**
 * The sentence for one image failing to load. `url` is the address that was
 * asked for; `name` is what to call a local file, whose `blob:` address means
 * nothing to a person.
 */
export function describeImageFailure(error: unknown, url: string, name?: string): string {
  if (url.startsWith('blob:') || url.startsWith('data:')) {
    return `${name ? `“${name}”` : 'That file'} could not be read as an image.`;
  }
  if (isInvalidUrl(url)) return 'That image address is not valid.';
  const host = hostOf(url) ?? 'the image host';
  const cause = classifyLoadFailure(error);
  switch (cause.kind) {
    case 'http':
      return cause.status === 404
        ? `${host} has no image at that address (HTTP 404).`
        : `${host} answered HTTP ${cause.status} for that image.`;
    case 'network':
      return `The image could not be fetched: ${host} did not respond, or does not allow this site to use its images.`;
    case 'decode':
      // An `<img>` reports a missing file and a non-image identically.
      return `The image from ${host} could not be loaded: the address may be wrong, or the file is not an image this browser can read.`;
    default:
      return `The image from ${host} could not be loaded.`;
  }
}

/**
 * The sentence after "Upscale failed:" for an upscale job that threw.
 *
 * The upscalers fail in ways a visitor can act on (the model host is down, the
 * worker script did not load) and ways only the operator can (the model base URL
 * was never configured), and the raw messages — `Failed to fetch model
 * swin_unet/…: 503`, `upscaler worker: worker error` — say none of it. Anything
 * not recognised keeps its own text, so a new failure is still visible.
 */
export function describeUpscaleFailure(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  if (/VITE_(?:UPSCALER|NUNIF)_BASE is not set/.test(message)) {
    return 'Upscaling is not available on this site: its model files are not configured.';
  }
  // Before the generic network test: both worker messages begin "Failed to fetch".
  const status = /Failed to fetch model \S+: (\d{3})\b|failed with status code (\d{3})\b/i.exec(message);
  if (status) {
    return `The upscaler's model host answered HTTP ${status[1] ?? status[2]}. Try again later, or choose another model.`;
  }
  if (/ worker: worker error\b|dynamically imported module|importScripts/i.test(message)) {
    return 'The upscaler could not start. Check your connection and try again.';
  }
  const cause = classifyLoadFailure(error);
  if (cause.kind === 'network') {
    return "The upscaler's model files could not be downloaded. Check your connection and try again.";
  }
  if (cause.kind === 'decode') return 'The current image could not be read for upscaling.';
  return message;
}
