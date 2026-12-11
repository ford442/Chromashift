import { expect, test } from '@playwright/test';
import { waitForWebGPU, webGpuSkipReason } from './helpers/renderer';

test('WebGPU skip policy only permits unavailable APIs and Firefox blocklisting', () => {
  const blocked = {
    browser: 'Firefox 148.0.2',
    stage: 'adapter' as const,
    reason: 'requestAdapter() threw: WebGPU is disabled by blocklist.',
  };
  expect(webGpuSkipReason('firefox', true, blocked)).toContain('blocklist');
  expect(webGpuSkipReason('webkit', false)).toContain('navigator.gpu');
  expect(webGpuSkipReason('chromium-webgpu', false)).toBeUndefined();
  expect(webGpuSkipReason('webkit', true, blocked)).toBeUndefined();
  expect(webGpuSkipReason('firefox', true, { ...blocked, reason: 'No WebGPU adapter found' })).toBeUndefined();
  expect(webGpuSkipReason('firefox', true, { ...blocked, stage: 'device' })).toBeUndefined();
  expect(webGpuSkipReason('firefox', true, { ...blocked, stage: 'ok', reason: null })).toBeUndefined();
});

test.describe('Chromashift WebGPU smoke', () => {
  test('boots with WebGPU renderer and shows canvas', async ({ page }) => {
    test.setTimeout(60_000);

    await page.goto('/?renderer=webgpu');
    await waitForWebGPU(page);

    const breadcrumbs = await page.evaluate(() => ({
      rendererType: window.rendererType,
      usingWebGPU: window.usingWebGPU,
      usingWebGL: window.usingWebGL,
      rendererFallbackReason: window.rendererFallbackReason ?? null,
    }));

    expect(breadcrumbs.rendererType).toBe('webgpu');
    expect(breadcrumbs.usingWebGPU).toBe(true);
    expect(breadcrumbs.usingWebGL).toBe(false);
    expect(breadcrumbs.rendererFallbackReason).toBeNull();

    await expect(page.locator('canvas').first()).toBeVisible();
  });
});
