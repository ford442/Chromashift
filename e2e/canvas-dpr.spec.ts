import { expect, test } from '@playwright/test';
import { setE2eViewport, stubMinimalCorpus } from './helpers/mockCorpus';
import { RENDERER_SESSIONS, skipUnlessSessionProject } from './helpers/renderer';

/**
 * #270: the main canvas's backing store is its CSS size times the device pixel
 * ratio — sharp at DPR 2, not a 1x canvas stretched — and is not capped.
 *
 * There is no cap on purpose: a cap would blur a retina screen, and the size is
 * already bounded, because the canvas is square-fitted to the stage and no taller
 * than 0.95 × the window (`useCanvasResize`). The largest side is therefore
 * `0.95 × innerHeight × DPR`; it would take a window taller than ~8600 device
 * pixels to pass the 8192 `maxTextureDimension2D` a typical adapter reports.
 *
 * Only the sessions whose canvas stays on the page (the main transport) are
 * checked: a canvas handed to the render worker no longer reports its own size,
 * and both transports compute the size in the same function.
 */
const SESSIONS = RENDERER_SESSIONS.filter((session) => session.transport === 'main');

for (const dpr of [1, 2]) {
  for (const session of SESSIONS) {
    test.describe(`canvas resolution at DPR ${dpr} — ${session.name}`, () => {
      test.use({ deviceScaleFactor: dpr });
      test.beforeEach(() => skipUnlessSessionProject(session));

      test('the backing store is the CSS size times the device pixel ratio', async ({ page }) => {
        await setE2eViewport(page);
        await stubMinimalCorpus(page);
        await page.goto(`/?${session.query}`);
        await session.ready(page);
        // The canvas is fitted by a ResizeObserver, a frame behind the layout.
        await page.evaluate(async () => {
          await document.fonts.ready;
          for (let i = 0; i < 3; i += 1) await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
        });

        const measured = await page.evaluate(() => {
          const canvas = document.querySelector<HTMLCanvasElement>('[data-region="stage"] canvas');
          if (!canvas) return null;
          return {
            dpr: window.devicePixelRatio,
            cssWidth: canvas.clientWidth,
            cssHeight: canvas.clientHeight,
            width: canvas.width,
            height: canvas.height,
            innerHeight: window.innerHeight,
          };
        });
        expect(measured).not.toBeNull();
        const m = measured!;
        expect(m.dpr).toBe(dpr);
        expect(m.cssWidth).toBeGreaterThan(200);
        expect(m.width).toBe(m.cssWidth * dpr);
        expect(m.height).toBe(m.cssHeight * dpr);
        // Bounded by the window, so the cap documented above holds.
        expect(m.height).toBeLessThanOrEqual(Math.floor(m.innerHeight * 0.95) * dpr);
      });
    });
  }
}
