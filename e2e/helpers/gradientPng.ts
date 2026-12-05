import { PNG } from 'pngjs';

/**
 * A test image that lights up the renderer, different per `seed`. The renderer
 * isolates luminance bands relative to the image's own average, so a flat or
 * narrow-range image composites to black *correctly*; this one sweeps the whole
 * luminance range in both axes (so every band has pixels at any average) and the
 * seed shifts the blue channel, so switching images visibly changes the frame.
 */
export function makeGradientPng(seed: number, width = 320, height = 240): Buffer {
  const png = new PNG({ width, height });
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const i = (y * width + x) * 4;
      png.data[i] = Math.round((x * 255) / (width - 1));
      png.data[i + 1] = Math.round((y * 255) / (height - 1));
      png.data[i + 2] = (Math.round(((x + y) * 255) / (width + height - 2)) + seed * 37) & 0xff;
      png.data[i + 3] = 255;
    }
  }
  return PNG.sync.write(png);
}
