import { describe, expect, it } from 'vitest';
import {
  classifyLoadFailure,
  describeCorpusFailure,
  describeImageFailure,
  describeUpscaleFailure,
  hostOf,
  isInvalidUrl,
} from './loadFailure';

const BASE = 'https://app.example/chromashift/';

describe('classifyLoadFailure', () => {
  it('reads the HTTP status out of a loader error', () => {
    expect(classifyLoadFailure(new Error('Failed to load image: x (HTTP 404)'))).toEqual({ kind: 'http', status: 404 });
    expect(classifyLoadFailure(new Error('Failed to fetch image list from ./images.json: HTTP 503 Service Unavailable'))).toEqual({
      kind: 'http',
      status: 503,
    });
  });

  it('treats a rejected fetch (network, CORS) as a network failure', () => {
    expect(classifyLoadFailure(new TypeError('Failed to fetch'))).toEqual({ kind: 'network' });
    expect(classifyLoadFailure(new Error('NetworkError when attempting to fetch resource.'))).toEqual({ kind: 'network' });
  });

  it('separates a bad manifest and an undecodable image from the rest', () => {
    expect(classifyLoadFailure(new Error('Corpus manifest is not an array'))).toEqual({ kind: 'malformed' });
    expect(classifyLoadFailure(new Error('Failed to load image: https://x/y.png'))).toEqual({ kind: 'decode' });
    expect(classifyLoadFailure('boom')).toEqual({ kind: 'unknown' });
  });
});

describe('hostOf / isInvalidUrl', () => {
  it('names the host of an http(s) address, resolving a relative one against the page', () => {
    expect(hostOf('https://images.example.org/a.png', BASE)).toBe('images.example.org');
    expect(hostOf('./corpus/a.png', BASE)).toBe('app.example');
  });

  it('has no host for a local file or an unparsable address', () => {
    expect(hostOf('blob:https://app.example/1234', BASE)).toBeNull();
    expect(hostOf('data:image/png;base64,AAAA', BASE)).toBeNull();
    expect(hostOf('https://', BASE)).toBeNull();
  });

  it('flags an address no browser could fetch', () => {
    expect(isInvalidUrl('https://')).toBe(true);
    expect(isInvalidUrl('./corpus/a.png')).toBe(false);
  });
});

describe('describeCorpusFailure', () => {
  it('says what the server answered, or that it could not be reached', () => {
    expect(describeCorpusFailure(new Error('Failed to fetch image list from ./images.json: HTTP 503'))).toMatch(
      /image list could not be loaded.*HTTP 503/,
    );
    expect(describeCorpusFailure(new TypeError('Failed to fetch'))).toMatch(/could not be reached/);
    expect(describeCorpusFailure(new Error('Corpus manifest is not an array'))).toMatch(/not in the expected format/);
    expect(describeCorpusFailure(new Error('?'))).toBe('The image list could not be loaded.');
  });
});

describe('describeImageFailure', () => {
  it('names the host that failed, and what it did', () => {
    const url = 'https://images.example.org/a.png';
    expect(describeImageFailure(new Error('Failed to load image: x (HTTP 404)'), url)).toMatch(
      /images\.example\.org has no image at that address/,
    );
    expect(describeImageFailure(new Error('Failed to load image: x (HTTP 500)'), url)).toMatch(
      /images\.example\.org answered HTTP 500/,
    );
    expect(describeImageFailure(new TypeError('Failed to fetch'), url)).toMatch(/images\.example\.org did not respond/);
    expect(describeImageFailure(new Error('Failed to load image: x'), url)).toMatch(/images\.example\.org could not be loaded/);
  });

  it('never shows a raw blob: address — it names the file instead', () => {
    const text = describeImageFailure(new Error('x'), 'blob:https://app.example/9f1c', 'notes.txt');
    expect(text).toBe('“notes.txt” could not be read as an image.');
    expect(text).not.toMatch(/blob:/);
    expect(describeImageFailure(new Error('x'), 'blob:https://app.example/9f1c')).toBe(
      'That file could not be read as an image.',
    );
  });

  it('says so when the address itself is not valid', () => {
    expect(describeImageFailure(new Error('x'), 'https://')).toBe('That image address is not valid.');
  });
});

describe('describeUpscaleFailure', () => {
  it('says the model files are not configured, in terms a visitor can follow', () => {
    expect(describeUpscaleFailure(new Error('VITE_UPSCALER_BASE is not set. Configure it to the URL hosting realesrgan/ and realcugan/ model files.'))).toBe(
      'Upscaling is not available on this site: its model files are not configured.',
    );
    expect(describeUpscaleFailure(new Error('VITE_NUNIF_BASE is not set.'))).toMatch(/not available on this site/);
  });

  it('reports the status the model host answered, not a network failure', () => {
    // "Failed to fetch model" starts like a network error; the status wins.
    expect(describeUpscaleFailure(new Error('Failed to fetch model https://models.example/nunif/models/swin_unet/art/scale2x.onnx: 503 Service Unavailable'))).toBe(
      "The upscaler's model host answered HTTP 503. Try again later, or choose another model.",
    );
    expect(
      describeUpscaleFailure(new Error('Request to https://m.example/realesrgan/model.json failed with status code 404. Please verify')),
    ).toMatch(/HTTP 404/);
  });

  it('says the upscaler could not start when its worker script never loaded', () => {
    expect(describeUpscaleFailure(new Error('upscaler worker: worker error'))).toMatch(/could not start/);
    expect(describeUpscaleFailure(new TypeError('Failed to fetch dynamically imported module: https://x/upscaler.worker.js'))).toMatch(
      /could not start/,
    );
  });

  it('says the model files could not be downloaded on a network failure', () => {
    expect(describeUpscaleFailure(new TypeError('Failed to fetch'))).toMatch(/model files could not be downloaded/);
  });

  it('says the image could not be read when the source will not decode', () => {
    expect(describeUpscaleFailure(new Error('Failed to load image: https://x/y.png'))).toBe('The current image could not be read for upscaling.');
  });

  it('keeps the text of a failure it does not recognise', () => {
    expect(describeUpscaleFailure(new Error('Expected 4×4 RGBA8 pixels, got 3 bytes'))).toBe('Expected 4×4 RGBA8 pixels, got 3 bytes');
    expect(describeUpscaleFailure('boom')).toBe('boom');
  });
});
