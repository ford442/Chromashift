import { expect, test, type Page } from '@playwright/test';
import { stubMinimalCorpus } from './helpers/mockCorpus';
import { primeOverlaySections } from './helpers/overlaySections';
import { waitForWebGL } from './helpers/renderer';

/**
 * #270: the control panel collapses by mouse, touch and keyboard, and a phone
 * opens on the whole canvas; developer telemetry is opt-in. (The layout audit
 * covers sizes and overlaps; this covers what the controls do.)
 */
const PHONE = { width: 390, height: 844 } as const;

const toggle = (page: Page, name: 'Show controls' | 'Hide controls') =>
  page.getByRole('button', { name, exact: true });

async function openPhone(page: Page): Promise<void> {
  await stubMinimalCorpus(page);
  await page.setViewportSize(PHONE);
  await page.goto('/?renderer=webgl');
  await waitForWebGL(page);
}

test.describe('control panel collapse (#270)', () => {
  test('a phone opens with the panel collapsed and the whole canvas visible', async ({ page }) => {
    await openPhone(page);
    await expect(page.locator('[data-region="panel"]')).toHaveCount(0);
    await expect(toggle(page, 'Show controls')).toBeVisible();
    await expect(toggle(page, 'Show controls')).toHaveAttribute('aria-expanded', 'false');

    const { canvas, stage } = await page.evaluate(() => {
      const rect = (el: Element | null) => {
        const r = el!.getBoundingClientRect();
        return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
      };
      return {
        canvas: rect(document.querySelector('[data-region="stage"] canvas')),
        stage: rect(document.querySelector('[data-region="stage"]')),
      };
    });
    // Inside the window, inside the stage, and nothing drawn over it.
    expect(canvas.left).toBeGreaterThanOrEqual(0);
    expect(canvas.right).toBeLessThanOrEqual(PHONE.width);
    expect(canvas.top).toBeGreaterThanOrEqual(stage.top);
    expect(canvas.bottom).toBeLessThanOrEqual(stage.top + stage.height + 1);
    const covered = await page.evaluate(() => {
      const c = document.querySelector('[data-region="stage"] canvas')!;
      const r = c.getBoundingClientRect();
      const points = [[0.1, 0.1], [0.9, 0.1], [0.5, 0.5], [0.1, 0.9], [0.9, 0.9]];
      return points.filter(([x, y]) => document.elementFromPoint(r.left + r.width * x!, r.top + r.height * y!) !== c).length;
    });
    expect(covered, 'points on the canvas with something else on top').toBe(0);
  });

  test('a mouse click opens and closes the panel', async ({ page }) => {
    await openPhone(page);
    await toggle(page, 'Show controls').click();
    await expect(page.locator('[data-region="panel"]')).toBeVisible();
    await toggle(page, 'Hide controls').click();
    await expect(page.locator('[data-region="panel"]')).toHaveCount(0);
  });

  test('the keyboard reaches the toggle, Enter and Space both work, and focus stays on it', async ({ page }) => {
    await openPhone(page);
    // Tab from the top of the page reaches it: it is the first control in the top bar.
    await page.keyboard.press('Tab');
    await expect(toggle(page, 'Show controls')).toBeFocused();

    await page.keyboard.press('Enter');
    await expect(page.locator('[data-region="panel"]')).toBeVisible();
    // The toggle moved into the panel header; focus followed it.
    await expect(toggle(page, 'Hide controls')).toBeFocused();
    await expect(toggle(page, 'Hide controls')).toHaveAttribute('aria-expanded', 'true');

    await page.keyboard.press('Space');
    await expect(page.locator('[data-region="panel"]')).toHaveCount(0);
    await expect(toggle(page, 'Show controls')).toBeFocused();
  });

  test('Space still pauses from the page, but presses a focused button instead of pausing', async ({ page }) => {
    await stubMinimalCorpus(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/?renderer=webgl');
    await waitForWebGL(page);
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press('Space');
    await expect(page.getByRole('button', { name: '▶ Resume' })).toBeVisible();

    // On a focused button Space is that button's click, not a second shortcut.
    await page.getByRole('button', { name: '▶ Resume' }).focus();
    await page.keyboard.press('Space');
    await expect(page.getByRole('button', { name: '⏸ Pause' })).toBeVisible();
  });

  test.describe('by touch', () => {
    test.use({ hasTouch: true });
    test('a tap opens and closes the panel', async ({ page }) => {
      await openPhone(page);
      await toggle(page, 'Show controls').tap();
      await expect(page.locator('[data-region="panel"]')).toBeVisible();
      await toggle(page, 'Hide controls').tap();
      await expect(page.locator('[data-region="panel"]')).toHaveCount(0);
    });
  });

  test('an open panel on a phone is a drawer: what is behind it is not reachable', async ({ page }) => {
    await openPhone(page);
    await toggle(page, 'Show controls').click();
    await expect(page.locator('[data-region="panel"]')).toBeVisible();
    for (const region of ['topbar', 'bottombar', 'timeline', 'previews']) {
      await expect(page.locator(`[data-region="${region}"]`), region).toHaveCSS('visibility', 'hidden');
    }
  });

  test('a desktop window opens with the panel beside the canvas, not over it', async ({ page }) => {
    await stubMinimalCorpus(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/?renderer=webgl');
    await waitForWebGL(page);
    const panel = page.locator('[data-region="panel"]');
    await expect(panel).toBeVisible();
    const gap = await page.evaluate(() => {
      const panelRight = document.querySelector('[data-region="panel"]')!.getBoundingClientRect().right;
      const canvasLeft = document.querySelector('[data-region="stage"] canvas')!.getBoundingClientRect().left;
      return canvasLeft - panelRight;
    });
    expect(gap).toBeGreaterThanOrEqual(0);
  });
});

test.describe('developer telemetry is opt-in (#270)', () => {
  test('CPU ms and the collision tallies are absent until the Perf HUD is switched on', async ({ page }) => {
    await stubMinimalCorpus(page);
    await primeOverlaySections(page, { diagnostics: true });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/?renderer=webgl');
    await waitForWebGL(page);

    const chrome = page.locator('[data-region="topbar"]');
    await expect(page.getByTestId('telemetry-badge')).toHaveCount(0);
    await expect(chrome).not.toContainText(/CPU \d/);
    await expect(chrome).not.toContainText(/Win \d/);

    await page.getByRole('button', { name: 'HUD Off' }).click();
    await expect(page.getByTestId('telemetry-badge')).toBeVisible();
    await expect(page.getByTestId('telemetry-badge')).toContainText(/CPU/);

    await page.getByRole('button', { name: 'HUD On' }).click();
    await expect(page.getByTestId('telemetry-badge')).toHaveCount(0);
  });
});
