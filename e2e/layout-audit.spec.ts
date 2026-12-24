import { expect, test, type Page } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { stubLargeCorpus } from './helpers/mockCorpus';
import { makeGradientPng } from './helpers/gradientPng';
import { RENDERER_SESSIONS, skipUnlessSessionProject } from './helpers/renderer';
import { AUDIT_VIEWPORTS, auditLayout, auditProblems, type LayoutAudit } from './helpers/layoutAudit';

/**
 * #270: the layout holds at every supported viewport, in the panel's default
 * state and in the other one. A failure lists each element that broke a rule.
 *
 * `LAYOUT_AUDIT_OUT=<dir>` also writes each run's screenshot and JSON there, for
 * the State of the App report.
 */
const OUT_DIR = process.env.LAYOUT_AUDIT_OUT;

/** The corpus browser's windowed row scrolls sideways on purpose. */
const ALLOW_HSCROLL = ['[data-testid="corpus-scroller"]'];

async function openApp(page: Page, query: string): Promise<void> {
  await stubLargeCorpus(page, 3137);
  // A gradient, not the flat fixture: the renderer separates luminance bands, so
  // a flat image leaves the Separated and Tracer tiles correctly empty.
  await page.route('**/corpus/*.png', (route) =>
    route.fulfill({ status: 200, contentType: 'image/png', body: makeGradientPng(3) }),
  );
  await page.goto(`/?${query}`);
  // The chrome is laid out as soon as React has rendered; the renderer's own
  // readiness is awaited by the caller.
  await page.locator('#chromashift-container').waitFor();
}

/**
 * Layout is settled when web fonts have loaded (a swap changes text metrics, so
 * the bars' heights) and the canvas has been resized to the stage's final size.
 * The canvas is fitted by a ResizeObserver, one frame behind the layout, so
 * measure after a couple of frames rather than the instant the renderer is up.
 */
async function settleLayout(page: Page): Promise<void> {
  await page.evaluate(async () => {
    await document.fonts.ready;
    for (let i = 0; i < 3; i += 1) await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  });
}

async function record(page: Page, label: string, audit: LayoutAudit): Promise<void> {
  const problems = auditProblems(audit);
  await test.info().attach(`${label}.json`, {
    body: JSON.stringify({ audit, problems }, null, 2),
    contentType: 'application/json',
  });
  // A refused pipeline is a notice in the banner row, so the page is audited with
  // it showing; say so in the report rather than leave it a surprise.
  if ((await page.locator('[data-testid="gpu-error"][data-kind="pipeline"]').count()) > 0) {
    test.info().annotations.push({
      type: 'gpu-pipeline-notice',
      description: 'A refused-pipeline notice (non-blocking) was showing during this audit.',
    });
  }
  if (OUT_DIR) {
    mkdirSync(OUT_DIR, { recursive: true });
    writeFileSync(join(OUT_DIR, `${label}.json`), JSON.stringify({ audit, problems }, null, 2));
    await page.screenshot({ path: join(OUT_DIR, `${label}.png`) });
  }
}

for (const session of RENDERER_SESSIONS) {
  test.describe(`layout audit — ${session.name}`, () => {
    test.beforeEach(() => skipUnlessSessionProject(session));

    for (const vp of AUDIT_VIEWPORTS) {
      test(`${vp.name}: default panel state`, async ({ page }) => {
        await page.setViewportSize({ width: vp.width, height: vp.height });
        await openApp(page, session.query);
        await session.ready(page);
        await settleLayout(page);

        const audit = await auditLayout(page, { allowHorizontalScroll: ALLOW_HSCROLL });
        await record(page, `${session.project}-${session.transport}-${vp.name}-default`, audit);
        expect(auditProblems(audit), `${vp.name} default`).toEqual([]);
      });

      test(`${vp.name}: control panel toggled`, async ({ page }) => {
        await page.setViewportSize({ width: vp.width, height: vp.height });
        await openApp(page, session.query);
        await session.ready(page);

        await page.getByRole('button', { name: /^(Show|Hide) controls$/ }).click();
        await settleLayout(page);
        const audit = await auditLayout(page, { allowHorizontalScroll: ALLOW_HSCROLL });
        await record(page, `${session.project}-${session.transport}-${vp.name}-toggled`, audit);
        expect(auditProblems(audit), `${vp.name} toggled`).toEqual([]);
      });
    }
  });
}
