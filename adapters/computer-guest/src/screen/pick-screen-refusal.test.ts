import { expect, test } from 'bun:test';
import { parseChord } from '@heynixie/computer-wire';
import type { ScreenAim } from './pick-screen-refusal.ts';
import { pickScreenRefusal } from './pick-screen-refusal.ts';
import type { ScreenTarget } from './types.ts';

function setupTest() {
  const browser: ScreenTarget = {
    binding: { windowID: '0x1', kind: 'browser', tab: 't1', url: 'https://pages.example/' },
    pageTop: 85,
  };

  const terminal: ScreenTarget = {
    binding: { windowID: '0x2', kind: 'terminal' },
    pageTop: null,
  };

  const onBrowser: ScreenAim = { front: browser, target: browser, isExpected: true };

  return { browser, terminal, onBrowser };
}

test.each([
  'ctrl+l',
  'alt+d',
  'f6',
  'ctrl+k',
  'ctrl+e',
  'ctrl+t',
  'ctrl+n',
  'ctrl+shift+n',
  'alt+shift+t',
  'shift+ctrl+n',
  'CTRL+L',
])('it refuses the chord %s on a browser window', (keys) => {
  const ctx = setupTest();
  const chord = parseChord(keys) ?? [];

  expect(pickScreenRefusal(ctx.onBrowser, { kind: 'chord', chord })).toBe('address-bar');
});

test.each(['enter', 'shift+tab', 'ctrl+a', 'f5'])(
  'it allows the chord %s on a browser window',
  (keys) => {
    const ctx = setupTest();
    const chord = parseChord(keys) ?? [];

    expect(pickScreenRefusal(ctx.onBrowser, { kind: 'chord', chord })).toBeNull();
  },
);

test.each([
  [40, 'address-bar'],
  [85, null],
  [400, null],
] as const)('it judges a click at row %i of the browser window as %s', (y, refusal) => {
  const ctx = setupTest();

  expect(pickScreenRefusal(ctx.onBrowser, { kind: 'click', y })).toBe(refusal);
});

test.each([{ kind: 'click', y: 10 }, { kind: 'scroll' }, { kind: 'text' }] as const)(
  'it refuses a $kind on the terminal, even when it was expected',
  (check) => {
    const ctx = setupTest();
    const aim = { front: ctx.terminal, target: ctx.terminal, isExpected: true };

    expect(pickScreenRefusal(aim, check)).toBe('terminal');
  },
);

test('it refuses an act whose point is on the terminal beside the window in front', () => {
  const ctx = setupTest();
  const aim = { ...ctx.onBrowser, target: ctx.terminal };

  expect(pickScreenRefusal(aim, { kind: 'click', y: 100 })).toBe('terminal');
});

test('it refuses an act when the window in front is another than expected', () => {
  const ctx = setupTest();
  const aim = { ...ctx.onBrowser, isExpected: false };

  expect(pickScreenRefusal(aim, { kind: 'click', y: 400 })).toBe('moved');
});

test('it refuses an act whose point is on another window than the one in front', () => {
  const ctx = setupTest();
  const target: ScreenTarget = { binding: { windowID: '0x7', kind: 'other' }, pageTop: null };

  expect(pickScreenRefusal({ ...ctx.onBrowser, target }, { kind: 'click', y: 400 })).toBe('moved');
});

test.each([{ kind: 'click', y: 400 }, { kind: 'scroll' }, { kind: 'text' }] as const)(
  'it refuses a $kind on a browser window that shows no known tab',
  (check) => {
    const target: ScreenTarget = { binding: { windowID: '0x9', kind: 'browser' }, pageTop: null };

    expect(pickScreenRefusal({ front: target, target, isExpected: true }, check)).toBe(
      'address-bar',
    );
  },
);
