import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// #270: an unlayered `* { margin: 0; padding: 0 }` in index.html beat every
// Tailwind spacing utility (they live in @layer utilities). Fail if any
// unlayered rule sets margin or padding again.

const root = join(__dirname, '..');

function stripLayers(css: string): string {
  // Remove `@layer name { ... }` blocks (balanced braces).
  let out = '';
  let i = 0;
  while (i < css.length) {
    const m = /@layer[^{;]*\{/y;
    m.lastIndex = i;
    if (m.exec(css)) {
      let depth = 1;
      let j = m.lastIndex;
      while (j < css.length && depth > 0) {
        if (css[j] === '{') depth++;
        else if (css[j] === '}') depth--;
        j++;
      }
      i = j;
    } else {
      out += css[i++];
    }
  }
  return out;
}

function offendingRules(css: string): string[] {
  const clean = stripLayers(css.replace(/\/\*[\s\S]*?\*\//g, ''));
  const hits: string[] = [];
  for (const m of clean.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const [, sel = '', body = ''] = m;
    if (/(^|[;\s])(margin|padding)\s*:/.test(body)) hits.push(sel.trim());
  }
  return hits;
}

function cssFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) return cssFiles(p);
    return p.endsWith('.css') ? [p] : [];
  });
}

describe('global CSS does not override Tailwind spacing', () => {
  it('index.html inline styles set no unlayered margin/padding', () => {
    const html = readFileSync(join(root, 'index.html'), 'utf8');
    const css = [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join('\n');
    expect(offendingRules(css)).toEqual([]);
  });

  it('src/**/*.css sets no unlayered margin/padding', () => {
    for (const f of cssFiles(join(root, 'src'))) {
      expect(offendingRules(readFileSync(f, 'utf8')), f).toEqual([]);
    }
  });

  it('detects the original reset', () => {
    expect(offendingRules('* { margin: 0; padding: 0; }')).toEqual(['*']);
    expect(offendingRules('@layer base { * { margin: 0 } }')).toEqual([]);
  });
});
