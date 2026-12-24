import { describe, expect, it } from 'vitest';
import { activatesOnSpace } from './keyboardTargets';

function el(html: string): Element {
  const host = document.createElement('div');
  host.innerHTML = html;
  return host.firstElementChild!;
}

describe('activatesOnSpace (#270)', () => {
  it('is true for the controls Space activates', () => {
    expect(activatesOnSpace(el('<button>go</button>'))).toBe(true);
    expect(activatesOnSpace(el('<a href="#x">go</a>'))).toBe(true);
    expect(activatesOnSpace(el('<details><summary>more</summary></details>').firstElementChild)).toBe(true);
    expect(activatesOnSpace(el('<div role="button" tabindex="0">go</div>'))).toBe(true);
  });

  it('is true for something inside such a control', () => {
    expect(activatesOnSpace(el('<button><span>go</span></button>').firstElementChild)).toBe(true);
  });

  it('is false for the page itself, a canvas, and no target at all', () => {
    expect(activatesOnSpace(document.body)).toBe(false);
    expect(activatesOnSpace(el('<canvas></canvas>'))).toBe(false);
    expect(activatesOnSpace(el('<a>no href</a>'))).toBe(false);
    expect(activatesOnSpace(null)).toBe(false);
  });
});
