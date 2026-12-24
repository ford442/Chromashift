import { expect, test, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { setE2eViewport, stubLargeCorpus, stubMinimalCorpus } from './helpers/mockCorpus';
import { primeOverlaySections } from './helpers/overlaySections';
import { waitForWebGL } from './helpers/renderer';

/**
 * #270: every state a visitor can land in that is not "an image, rendering" says
 * so, in words, with a way forward where there is one. One test per state of the
 * issue's list of twelve.
 *
 * `STATES_OUT=<dir>` also writes a screenshot of each, for the State of the App
 * report. These run on the WebGL backend (the `chromium` project): the messages
 * are renderer-independent, and the WebGPU-only states have their own specs.
 */
const OUT_DIR = process.env.STATES_OUT;

async function shot(page: Page, name: string): Promise<void> {
  if (!OUT_DIR) return;
  mkdirSync(OUT_DIR, { recursive: true });
  await page.screenshot({ path: join(OUT_DIR, `${name}.png`) });
}

const status = (page: Page) => page.getByTestId('load-status');

test.beforeEach(async ({ page }) => {
  await setE2eViewport(page);
});

test.describe('load and error states (#270)', () => {
  test('1 · first load: the renderer starting and the image list loading are visible', async ({ page }) => {
    // Hold the manifest so the loading state lasts long enough to see.
    await page.route('**/images.json', async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 2000));
      await route.fulfill({ contentType: 'application/json', body: JSON.stringify([{ url: '/e2e-fixture.png', label: 'E2E Fixture' }]) });
    });
    await page.goto('/?renderer=webgl');
    await expect(status(page)).toBeVisible();
    await expect(status(page)).toHaveAttribute('data-state', /^(starting|corpus-loading)$/);
    await expect(page.getByRole('status').filter({ hasText: /starting the renderer|loading the image list/i })).toBeVisible();
    await shot(page, '01-first-load');
    await waitForWebGL(page);
    await expect(status(page)).toBeHidden({ timeout: 30_000 });
  });

  test('2 · slow image: an indicator appears after a delay, and goes when the image is up', async ({ page }) => {
    await stubMinimalCorpus(page);
    await page.route('**/e2e-fixture.png', async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 2500));
      await route.continue();
    });
    await page.goto('/?renderer=webgl');
    await expect(status(page)).toHaveAttribute('data-state', 'image-slow', { timeout: 15_000 });
    await expect(status(page)).toContainText(/still loading/i);
    await shot(page, '02-slow-image');
    await expect(status(page)).toBeHidden({ timeout: 30_000 });
  });

  test('3 · image list fails: says what the server answered and Retry recovers', async ({ page }) => {
    await page.route('**/images.json', (route) => route.fulfill({ status: 503, body: 'down' }));
    await page.goto('/?renderer=webgl');
    await expect(status(page)).toHaveAttribute('data-state', 'corpus-failed', { timeout: 30_000 });
    await expect(page.getByRole('alert').filter({ hasText: /HTTP 503/ })).toBeVisible();
    await shot(page, '03-image-list-fails');

    await page.unroute('**/images.json');
    await stubMinimalCorpus(page);
    await page.getByRole('button', { name: 'Retry' }).click();
    await expect(status(page)).toBeHidden({ timeout: 30_000 });
  });

  test('4 · image host unreachable: names the host, offers Retry and another image', async ({ page }) => {
    await page.route('**/images.json', (route) =>
      route.fulfill({
        contentType: 'application/json',
        body: JSON.stringify([
          { url: 'https://images.unreachable.test/a.png', label: 'Unreachable' },
          { url: '/e2e-fixture.png', label: 'E2E Fixture' },
        ]),
      }),
    );
    await page.route('https://images.unreachable.test/**', (route) => route.abort('connectionrefused'));
    await page.goto('/?renderer=webgl');
    await expect(status(page)).toHaveAttribute('data-state', 'image-failed', { timeout: 30_000 });
    await expect(page.getByRole('alert').filter({ hasText: 'images.unreachable.test' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Retry' })).toBeVisible();
    await shot(page, '04-image-host-unreachable');

    await page.getByRole('button', { name: 'Try another image' }).click();
    await expect(status(page)).toBeHidden({ timeout: 30_000 });
  });

  test('5 · bad image URL: a ?img= address that is not an address is reported as such', async ({ page }) => {
    await stubMinimalCorpus(page);
    await page.goto('/?renderer=webgl&img=https%3A%2F%2F');
    const notice = page.getByTestId('source-notice');
    await expect(notice).toContainText(/not valid/i, { timeout: 30_000 });
    await shot(page, '05-bad-image-url');
    await notice.getByRole('button', { name: 'Dismiss' }).click();
    await expect(notice).toBeHidden();
  });

  test('5b · an image URL that 404s names the host in the notice', async ({ page }) => {
    await stubMinimalCorpus(page);
    await page.route('https://images.example.test/**', (route) => route.fulfill({ status: 404, body: 'no' }));
    await page.goto('/?renderer=webgl&img=https%3A%2F%2Fimages.example.test%2Fmissing.png');
    await expect(page.getByTestId('source-notice')).toContainText('images.example.test', { timeout: 30_000 });
  });

  test('6 · unsupported local file: a non-image picked or dropped is explained, not ignored', async ({ page }) => {
    await stubMinimalCorpus(page);
    await page.goto('/?renderer=webgl');
    await waitForWebGL(page);
    // A file picked before the renderer is ready is refused with a message of its
    // own (below); this test is about the file, so wait for the first image.
    await expect(status(page)).toBeHidden({ timeout: 30_000 });

    await page
      .locator('input[type="file"][accept="image/*"]')
      .first()
      .setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('hello') });
    const notice = page.getByTestId('source-notice');
    await expect(notice).toContainText('“notes.txt” could not be read as an image.', { timeout: 15_000 });
    // The file name, never a blob: address.
    await expect(notice).not.toContainText('blob:');
    await shot(page, '06-unsupported-file-picked');
    await notice.getByRole('button', { name: 'Dismiss' }).click();

    await page.evaluate(() => {
      const transfer = new DataTransfer();
      transfer.items.add(new File(['hello'], 'readme.pdf', { type: 'application/pdf' }));
      document
        .getElementById('chromashift-container')!
        .dispatchEvent(new DragEvent('drop', { dataTransfer: transfer, bubbles: true, cancelable: true }));
    });
    await expect(notice).toContainText(/not an image/i);
    await shot(page, '06-unsupported-file-dropped');
  });

  test('7 · empty corpus search: says so, and Clear search restores the list', async ({ page }) => {
    await stubLargeCorpus(page, 200);
    await page.route('**/corpus/*.png', (route) => route.fulfill({ status: 404, body: '' }));
    await page.goto('/?renderer=webgl');
    await waitForWebGL(page);
    await page.getByTestId('corpus-browser-toggle').click();
    await page.getByTestId('corpus-search').fill('zzzzzz');
    const empty = page.getByTestId('corpus-empty');
    await expect(empty).toContainText('No images match “zzzzzz”.');
    await shot(page, '07-empty-corpus-search');
    await empty.getByRole('button', { name: 'Clear search' }).click();
    await expect(empty).toBeHidden();
    await expect(page.getByTestId('corpus-search')).toHaveValue('');
  });

  test('8 · camera and screen permission denied: say what to do, not the raw DOMException', async ({ page }) => {
    await stubMinimalCorpus(page);
    await page.addInitScript(() => {
      const denied = () => Promise.reject(new DOMException('Permission denied', 'NotAllowedError'));
      Object.defineProperty(navigator.mediaDevices, 'getUserMedia', { configurable: true, value: denied });
      Object.defineProperty(navigator.mediaDevices, 'getDisplayMedia', { configurable: true, value: denied });
    });
    await page.goto('/?renderer=webgl');
    await waitForWebGL(page);

    await page.getByRole('button', { name: /Camera/ }).click();
    const error = page.getByTestId('live-source-error');
    await expect(error).toContainText(/camera access was blocked/i);
    await expect(error).not.toContainText('Permission denied');
    await shot(page, '08-camera-denied');

    await page.getByRole('button', { name: /Screen/ }).click();
    await expect(error).toContainText(/screen sharing was cancelled or blocked/i);
    await shot(page, '08-screen-denied');
  });

  test('9 · no WebGPU: a modal says so; the panel and bars behind it are inert', async ({ page }) => {
    await stubMinimalCorpus(page);
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'gpu', { configurable: true, get: () => undefined });
    });
    await page.goto('/?renderer=webgpu');
    const dialog = page.getByRole('alertdialog');
    await expect(dialog).toBeVisible({ timeout: 30_000 });
    await expect(dialog).toContainText('WebGPU is required and failed to initialize.');
    await expect(page.getByTestId('gpu-error')).toHaveAttribute('data-kind', 'bootstrap');
    await expect(dialog).toBeFocused();
    // Everything else is inert: not clickable, not focusable, not announced.
    await expect(page.locator('#chromashift-container > div.contents')).toHaveAttribute('inert', '');
    await page.keyboard.press('Tab');
    await expect(page.locator('[data-region="panel"] :focus')).toHaveCount(0);
    // The renderer-starting chip yields to it.
    await expect(status(page)).toBeHidden();
    await shot(page, '09-no-webgpu');
  });

  test('10 · context lost: a modal with Retry and Reload, inert behind', async ({ page }) => {
    await stubMinimalCorpus(page);
    await page.goto('/?renderer=webgl');
    await waitForWebGL(page);
    await page.evaluate(() => {
      const canvas = document.querySelector('canvas')!;
      const gl = canvas.getContext('webgl2')!;
      gl.getExtension('WEBGL_lose_context')!.loseContext();
    });
    const dialog = page.getByRole('alertdialog');
    await expect(dialog).toBeVisible({ timeout: 15_000 });
    await expect(dialog.getByRole('button', { name: 'Retry GPU' })).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Reload page' })).toBeVisible();
    await expect(page.locator('#chromashift-container > div.contents')).toHaveAttribute('inert', '');
    await shot(page, '10-context-lost');
  });

  test('11 · upscale failure: the failure stays on screen in words, and the buttons stay usable to try again', async ({ page }) => {
    test.setTimeout(90_000);
    await stubMinimalCorpus(page);
    await primeOverlaySections(page, { upscale: true });
    // The swin_unet models are fetched from a host of their own: take it away, as
    // an outage or an offline visitor would.
    await page.route('https://test.1ink.us/nunif/**', (route) => route.fulfill({ status: 503, body: 'down' }));
    await page.goto('/?renderer=webgl');
    await waitForWebGL(page);
    await expect(status(page)).toBeHidden({ timeout: 30_000 });

    const error = page.getByTestId('upscale-error');
    // Retried as a unit: the first import of the ONNX worker can make Vite's dev
    // server re-optimise and reload the page, and a click before the renderer is
    // ready is answered with its own notice rather than an upscale.
    await expect(async () => {
      await page.locator('select:has(option[value="swin_unet:art"])').first().selectOption('swin_unet:art');
      await page.getByRole('button', { name: 'Upscale Source' }).click();
      await expect(error).toContainText("Upscale failed: The upscaler's model host answered HTTP 503.", { timeout: 8_000 });
    }).toPass({ timeout: 60_000 });
    await error.scrollIntoViewIfNeeded();
    await shot(page, '11-upscale-failure');
    // Not a dead end: the job is over, so the same buttons run it again.
    await expect(page.getByRole('button', { name: 'Upscale Source' })).toBeEnabled();
  });

  test('12 · video export unsupported: the Export section says why, and the button is disabled', async ({ page }) => {
    await stubMinimalCorpus(page);
    await primeOverlaySections(page, { export: true });
    await page.addInitScript(() => {
      Object.defineProperty(window, 'VideoEncoder', { configurable: true, value: undefined });
      Object.defineProperty(window, 'MediaRecorder', { configurable: true, value: undefined });
    });
    await page.goto('/?renderer=webgl');
    await waitForWebGL(page);
    const message = page.getByTestId('video-export-unsupported');
    await expect(message).toContainText(/video export is not available in this browser/i);
    await expect(page.getByRole('button', { name: 'Export Video' })).toBeDisabled();
    await message.scrollIntoViewIfNeeded();
    await shot(page, '12-video-export-unsupported');
  });
});
