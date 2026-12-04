import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// #270: the page had no description and no social preview, so a shared link
// unfurled as a bare URL. Keep the set complete and its image real.

const root = join(__dirname, '..');
const html = readFileSync(join(root, 'index.html'), 'utf8');

function meta(attr: 'name' | 'property', key: string): string | undefined {
  const tag = new RegExp(`<meta\\s+${attr}="${key}"\\s+content="([^"]*)"`, 's').exec(html);
  return tag?.[1];
}

describe('index.html metadata (#270)', () => {
  it('has a description of a useful length for a search snippet', () => {
    const description = meta('name', 'description');
    expect(description).toBeTruthy();
    expect(description!.length).toBeGreaterThanOrEqual(50);
    expect(description!.length).toBeLessThanOrEqual(200);
  });

  it('has the Open Graph set a link unfurler needs', () => {
    for (const key of ['og:type', 'og:title', 'og:description', 'og:url', 'og:image', 'og:image:alt']) {
      expect(meta('property', key), key).toBeTruthy();
    }
  });

  it('has a Twitter card that reuses the same title and image', () => {
    expect(meta('name', 'twitter:card')).toBe('summary_large_image');
    expect(meta('name', 'twitter:title')).toBe(meta('property', 'og:title'));
    expect(meta('name', 'twitter:image')).toBe(meta('property', 'og:image'));
  });

  it('points its preview image at an absolute URL, for a file that ships in public/', () => {
    const image = meta('property', 'og:image')!;
    expect(image).toMatch(/^https:\/\//);
    const file = image.slice(image.lastIndexOf('/') + 1);
    expect(existsSync(join(root, 'public', file)), `public/${file}`).toBe(true);
    expect(meta('property', 'og:image:width')).toBe('1200');
    expect(meta('property', 'og:image:height')).toBe('630');
  });
});
