/**
 * The layout audit (#270): one in-page pass that measures what the release
 * issue asks to be true at every supported viewport — no control hidden behind
 * or overlapping another, no clipped text, no horizontal page scroll, every
 * control at least 24x24 CSS px (WCAG 2.2 AA 2.5.8) and every control named.
 *
 * It measures; the spec decides. `auditLayout` returns plain data so a failing
 * run prints exactly which element broke which rule at which viewport.
 */

import type { Page } from '@playwright/test';

/** The six viewports the release issue names. */
export const AUDIT_VIEWPORTS = [
  { name: '1920x1080', width: 1920, height: 1080 },
  { name: '1440x900', width: 1440, height: 900 },
  { name: '1280x720', width: 1280, height: 720 },
  { name: '768x1024', width: 768, height: 1024 },
  { name: '390x844', width: 390, height: 844 },
  { name: '844x390', width: 844, height: 390 },
] as const;

/** WCAG 2.2 AA target size (2.5.8), CSS px. */
const MIN_TARGET_PX = 24;

export interface AuditOptions {
  /**
   * Selectors whose subtree scrolls horizontally on purpose (the corpus
   * browser's windowed row). Excluded from the clipped-text rule.
   */
  allowHorizontalScroll?: string[];
}

export interface AuditRegion {
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
  /**
   * `position: fixed`: a drawer, which covers what is behind it on purpose. What
   * it covers must be hidden from pointer and keyboard (the control rule below
   * checks that), but the region itself is not an overlap defect.
   */
  overlay: boolean;
}

export interface LayoutAudit {
  viewport: { width: number; height: number; devicePixelRatio: number };
  /** `documentElement` wider than the window: the page itself scrolls sideways. */
  horizontalPageScroll: { scrollWidth: number; clientWidth: number; overflows: boolean };
  /** Chrome blocks (`[data-region]`) with their rectangles. */
  regions: AuditRegion[];
  /** Two chrome blocks that share pixels, as "a x b (WxH)". */
  overlappingRegions: string[];
  /** The main canvas's viewport rectangle, and the regions that sit on top of it. */
  canvas: (AuditRegion & { coveredBy: string[]; outsideWindow: boolean }) | null;
  controlCount: number;
  /** Controls whose centre is painted by something that is not the control. */
  covered: string[];
  /** Controls partly outside the window that no scroll container can bring back. */
  outsideWindow: string[];
  /** Controls under 24 px wide or high. */
  tooSmall: string[];
  /** Controls with no accessible name. */
  unnamed: string[];
  /** Elements whose content is wider than their box and is clipped or scrolls sideways. */
  clippedText: string[];
}

/**
 * Everything below runs in the page. It is one self-contained function (no
 * closures over the module) because Playwright serialises it.
 */
function auditInPage(opts: { allowHorizontalScroll: string[]; minTarget: number }): LayoutAudit {
  const MIN = opts.minTarget;
  const round = (n: number) => Math.round(n * 10) / 10;

  const describe = (el: Element): string => {
    const tag = el.tagName.toLowerCase();
    const id = el.id ? `#${el.id}` : '';
    const testId = el.getAttribute('data-testid');
    const type = el instanceof HTMLInputElement ? `[type=${el.type}]` : '';
    const text = ((el as HTMLElement).innerText ?? el.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 40);
    const label = el.getAttribute('aria-label') ?? el.getAttribute('title') ?? '';
    return `${tag}${id}${type}${testId ? `{${testId}}` : ''}${text ? ` "${text}"` : label ? ` (${label.slice(0, 40)})` : ''}`;
  };

  const rectOf = (el: Element) => el.getBoundingClientRect();

  /** Painted at all: laid out, not hidden, not transparent, not under an `inert` or hidden ancestor. */
  const isVisible = (el: Element): boolean => {
    if (!(el instanceof HTMLElement || el instanceof SVGElement)) return false;
    if (el.getClientRects().length === 0) return false;
    const r = rectOf(el);
    if (r.width === 0 || r.height === 0) return false;
    for (let node: Element | null = el; node; node = node.parentElement) {
      const style = getComputedStyle(node);
      if (style.display === 'none' || style.visibility === 'hidden') return false;
      if (node === el && Number(style.opacity) === 0) return false;
      if (node.hasAttribute('inert') || node.getAttribute('aria-hidden') === 'true') return false;
    }
    return true;
  };

  const isScrollContainer = (el: Element): boolean => {
    const s = getComputedStyle(el);
    return /(auto|scroll)/.test(s.overflowX + s.overflowY);
  };

  /** The visible box of `el` once every clipping ancestor has had its say. */
  const clippedBox = (el: Element) => {
    const r = rectOf(el);
    let left = r.left;
    let top = r.top;
    let right = r.right;
    let bottom = r.bottom;
    for (let node = el.parentElement; node; node = node.parentElement) {
      const s = getComputedStyle(node);
      if (s.overflowX !== 'visible' || s.overflowY !== 'visible') {
        const pr = rectOf(node);
        if (s.overflowX !== 'visible') {
          left = Math.max(left, pr.left);
          right = Math.min(right, pr.right);
        }
        if (s.overflowY !== 'visible') {
          top = Math.max(top, pr.top);
          bottom = Math.min(bottom, pr.bottom);
        }
      }
    }
    return { left, top, right, bottom };
  };

  /** Accessible name, close to the accname algorithm for the elements this app uses. */
  const accessibleName = (el: Element): string => {
    const labelledBy = el.getAttribute('aria-labelledby');
    if (labelledBy) {
      const text = labelledBy
        .split(/\s+/)
        .map((id) => document.getElementById(id)?.textContent?.trim() ?? '')
        .join(' ')
        .trim();
      if (text) return text;
    }
    const aria = el.getAttribute('aria-label')?.trim();
    if (aria) return aria;
    if (el instanceof HTMLInputElement || el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement) {
      const labels = el.labels ? Array.from(el.labels) : [];
      const labelText = labels.map((l) => (l.textContent ?? '').replace(/\s+/g, ' ').trim()).join(' ').trim();
      if (labelText) return labelText;
      if (el instanceof HTMLInputElement && ['button', 'submit', 'reset'].includes(el.type) && el.value) return el.value;
    }
    const title = el.getAttribute('title')?.trim();
    const text = ((el as HTMLElement).innerText ?? el.textContent ?? '').replace(/\s+/g, ' ').trim();
    if (text && !(el instanceof HTMLInputElement) && !(el instanceof HTMLSelectElement)) return text;
    return title ?? '';
  };

  // ---- controls ---------------------------------------------------------
  const CONTROL_SELECTOR = [
    'button',
    'a[href]',
    'input:not([type=hidden])',
    'select',
    'textarea',
    '[role=button]',
    '[role=switch]',
    '[role=slider]',
    '[role=tab]',
    '[tabindex]:not([tabindex="-1"])',
    'summary',
  ].join(',');

  // An `<input type=file>` the app hides and clicks from a button is not a visible control.
  const controls = Array.from(document.querySelectorAll(CONTROL_SELECTOR)).filter(isVisible);

  const covered: string[] = [];
  const outsideWindow: string[] = [];
  const tooSmall: string[] = [];
  const unnamed: string[] = [];
  const vw = document.documentElement.clientWidth;
  const vh = document.documentElement.clientHeight;

  for (const el of controls) {
    const r = rectOf(el);
    if (r.width < MIN - 0.5 || r.height < MIN - 0.5) {
      tooSmall.push(`${describe(el)} ${round(r.width)}x${round(r.height)}`);
    }
    if (!accessibleName(el)) unnamed.push(describe(el));

    const box = clippedBox(el);
    const inScrollContainer = (() => {
      for (let node = el.parentElement; node; node = node.parentElement) if (isScrollContainer(node)) return true;
      return false;
    })();

    // Partly outside the window with nothing to scroll it back is a control the user cannot reach.
    if (!inScrollContainer && (r.left < -0.5 || r.top < -0.5 || r.right > vw + 0.5 || r.bottom > vh + 0.5)) {
      outsideWindow.push(`${describe(el)} at ${round(r.left)},${round(r.top)} ${round(r.width)}x${round(r.height)}`);
      continue;
    }

    // Covered: the point at its centre (inside whatever clips it) is painted by another element.
    const cx = (Math.max(r.left, box.left) + Math.min(r.right, box.right)) / 2;
    const cy = (Math.max(r.top, box.top) + Math.min(r.bottom, box.bottom)) / 2;
    if (box.right - box.left < 1 || box.bottom - box.top < 1) continue; // scrolled out of its container
    if (cx < 0 || cy < 0 || cx > vw || cy > vh) continue;
    const top = document.elementFromPoint(cx, cy);
    if (!top) continue;
    const labelFor = top.closest('label');
    const ok = el.contains(top) || top.contains(el) || (labelFor !== null && Array.from((el as HTMLInputElement).labels ?? []).includes(labelFor));
    if (!ok) covered.push(`${describe(el)} is under ${describe(top)}`);
  }

  // ---- regions ----------------------------------------------------------
  const regionEls = Array.from(document.querySelectorAll('[data-region]')).filter(isVisible);
  const regions: AuditRegion[] = regionEls.map((el) => {
    const r = rectOf(el);
    return {
      name: el.getAttribute('data-region') ?? '?',
      x: round(r.left),
      y: round(r.top),
      width: round(r.width),
      height: round(r.height),
      overlay: getComputedStyle(el).position === 'fixed',
    };
  });
  const SHARED_OK = new Set(['stage']); // the stage is the canvas's own cell; others must not sit on it
  const overlappingRegions: string[] = [];
  for (let i = 0; i < regions.length; i += 1) {
    for (let j = i + 1; j < regions.length; j += 1) {
      const a = regions[i];
      const b = regions[j];
      if (!a || !b || SHARED_OK.has(a.name) || SHARED_OK.has(b.name) || a.overlay || b.overlay) continue;
      const w = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
      const h = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
      if (w > 1 && h > 1) overlappingRegions.push(`${a.name} x ${b.name} (${round(w)}x${round(h)})`);
    }
  }

  // ---- the canvas -------------------------------------------------------
  let canvas: LayoutAudit['canvas'] = null;
  const viewportEl = document.querySelector('#chromashift-container canvas')?.parentElement;
  if (viewportEl && isVisible(viewportEl)) {
    const r = rectOf(viewportEl);
    const coveredBy: string[] = [];
    for (const region of regions) {
      if (region.name === 'stage' || region.overlay) continue;
      const w = Math.min(r.right, region.x + region.width) - Math.max(r.left, region.x);
      const h = Math.min(r.bottom, region.y + region.height) - Math.max(r.top, region.y);
      if (w > 1 && h > 1) coveredBy.push(`${region.name} (${round(w)}x${round(h)})`);
    }
    canvas = {
      name: 'canvas',
      overlay: false,
      x: round(r.left),
      y: round(r.top),
      width: round(r.width),
      height: round(r.height),
      coveredBy,
      outsideWindow: r.left < -0.5 || r.top < -0.5 || r.right > vw + 0.5 || r.bottom > vh + 0.5,
    };
  }

  // ---- clipped text -----------------------------------------------------
  const clippedText: string[] = [];
  const allowed = opts.allowHorizontalScroll.flatMap((sel) => Array.from(document.querySelectorAll(sel)));
  for (const el of Array.from(document.querySelectorAll('body *'))) {
    if (!(el instanceof HTMLElement) || !isVisible(el)) continue;
    if (el instanceof HTMLCanvasElement || el instanceof HTMLImageElement) continue;
    if (allowed.some((a) => a === el || a.contains(el))) continue;
    const s = getComputedStyle(el);
    const clips = s.overflowX !== 'visible';
    if (clips && el.scrollWidth > el.clientWidth + 1) {
      clippedText.push(`${describe(el)} content ${el.scrollWidth}px in a ${el.clientWidth}px box`);
    }
    // Own text that spills outside a clipping ancestor, or outside the window.
    const ownText = Array.from(el.childNodes).some((n) => n.nodeType === Node.TEXT_NODE && (n.textContent ?? '').trim());
    if (ownText) {
      const r = rectOf(el);
      const box = clippedBox(el);
      if (box.right - box.left < r.width - 1.5 && box.right - box.left > 0) {
        clippedText.push(`${describe(el)} is cut to ${round(box.right - box.left)} of ${round(r.width)}px`);
      }
    }
  }

  const doc = document.documentElement;
  return {
    viewport: { width: window.innerWidth, height: window.innerHeight, devicePixelRatio: window.devicePixelRatio },
    horizontalPageScroll: {
      scrollWidth: Math.max(doc.scrollWidth, document.body.scrollWidth),
      clientWidth: doc.clientWidth,
      overflows: Math.max(doc.scrollWidth, document.body.scrollWidth) > doc.clientWidth,
    },
    regions,
    overlappingRegions,
    canvas,
    controlCount: controls.length,
    covered,
    outsideWindow,
    tooSmall,
    unnamed,
    clippedText,
  };
}

export function auditLayout(page: Page, options: AuditOptions = {}): Promise<LayoutAudit> {
  return page.evaluate(auditInPage, {
    allowHorizontalScroll: options.allowHorizontalScroll ?? [],
    minTarget: MIN_TARGET_PX,
  });
}

/** One line per problem, for a failure message or the report. */
export function auditProblems(audit: LayoutAudit): string[] {
  const out: string[] = [];
  if (audit.horizontalPageScroll.overflows) {
    out.push(`page scrolls sideways: ${audit.horizontalPageScroll.scrollWidth}px in a ${audit.horizontalPageScroll.clientWidth}px window`);
  }
  for (const o of audit.overlappingRegions) out.push(`regions overlap: ${o}`);
  if (audit.canvas) {
    for (const c of audit.canvas.coveredBy) out.push(`canvas is covered by ${c}`);
    if (audit.canvas.outsideWindow) out.push('canvas extends outside the window');
  }
  for (const c of audit.covered) out.push(`hidden control: ${c}`);
  for (const c of audit.outsideWindow) out.push(`control outside the window: ${c}`);
  for (const c of audit.tooSmall) out.push(`under ${MIN_TARGET_PX}px: ${c}`);
  for (const c of audit.unnamed) out.push(`no accessible name: ${c}`);
  for (const c of audit.clippedText) out.push(`clipped: ${c}`);
  return out;
}
