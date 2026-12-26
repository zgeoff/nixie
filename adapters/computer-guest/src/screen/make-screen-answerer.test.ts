import { expect, test } from 'bun:test';
import { systemClock } from '@zgeoff/std';
import type { WindowDriverOptions } from '../test-utils/make-window-driver.ts';
import { makeWindowDriver } from '../test-utils/make-window-driver.ts';
import type { ScreenAsk } from './make-screen-answerer.ts';
import { makeScreenAnswerer } from './make-screen-answerer.ts';

function setupTest(options: Partial<WindowDriverOptions> = {}) {
  const driver = makeWindowDriver({
    windows: [
      { id: '0x1', kind: 'other', x: 0, y: 0, width: 600, height: 800 },
      { id: '0x2', kind: 'terminal', x: 640, y: 0, width: 600, height: 800 },
    ],
    activeID: '0x1',
    ...options,
  });

  const answer = makeScreenAnswerer({
    driver,
    findBrowser: () => null,
    clock: systemClock,
    settleMs: 1,
  });

  return {
    driver,
    answer: (ask: ScreenAsk, signal = new AbortController().signal) => answer(ask, signal),
  };
}

test.each<[ScreenAsk, string]>([
  [
    {
      kind: 'screen-click',
      x: 20,
      y: 30,
      button: 'right',
      expect: { kind: 'other', window: '0x1' },
    },
    'click right 20 30',
  ],
  [
    { kind: 'screen-scroll', x: 20, y: 30, by: -3, expect: { kind: 'other', window: '0x1' } },
    'scroll 20 30 -3',
  ],
  [
    {
      kind: 'screen-type',
      typed: { kind: 'text', text: '-rf' },
      expect: { kind: 'other', window: '0x1' },
    },
    'type -rf',
  ],
  [
    {
      kind: 'screen-type',
      typed: { kind: 'keys', keys: 'Shift+Ctrl+L' },
      expect: { kind: 'other', window: '0x1' },
    },
    'press ctrl+shift+l',
  ],
])('it does the act %o on the window in front, and gives the picture after', async (ask, input) => {
  const ctx = setupTest();

  const reply = await ctx.answer(ask);

  expect(reply).toMatchObject({ kind: 'screen', picture: { base64: expect.any(String) } });
  expect(ctx.driver.inputs).toStrictEqual([input]);
});

test('it does nothing on the terminal beside the window in front', async () => {
  const ctx = setupTest();

  const reply = await ctx.answer({
    kind: 'screen-click',
    x: 700,
    y: 30,
    button: 'left',
    expect: { kind: 'other', window: '0x1' },
  });

  expect(reply).toMatchObject({ kind: 'stopped', reason: 'terminal', mayHaveActed: false });
  expect(ctx.driver.inputs).toStrictEqual([]);
});

test('it reports a click done with no picture when the desktop cannot be captured after it', async () => {
  const ctx = setupTest({ isBlind: true });

  const reply = await ctx.answer({
    kind: 'screen-click',
    x: 20,
    y: 30,
    button: 'left',
    expect: { kind: 'other', window: '0x1' },
  });

  expect(reply).toStrictEqual({ kind: 'screen', picture: null, shown: [] });
  expect(ctx.driver.inputs).toHaveLength(1);
});

test('it does nothing once nobody waits for the reply', async () => {
  const ctx = setupTest();

  const reply = await ctx.answer(
    {
      kind: 'screen-type',
      typed: { kind: 'text', text: 'late' },
      expect: { kind: 'other', window: '0x1' },
    },
    AbortSignal.abort(),
  );

  expect(reply).toMatchObject({ kind: 'stopped', reason: 'failed', mayHaveActed: false });
  expect(ctx.driver.inputs).toStrictEqual([]);
});
