import { expect, test } from 'bun:test';
import type { ActionID } from '@heynixie/kernel';
import { manualClock } from '@heynixie/kernel/test-utils';
import { toTagged } from '@zgeoff/std';
import { createSecretScrub } from '../scrub/create-secret-scrub.ts';
import { buildTypedField } from '../test-utils/build-typed-field.ts';
import type { StandInField } from '../test-utils/build-typed-field.ts';
import { openChromeTab } from '../test-utils/open-chrome-tab.ts';
import { createSecretDoor } from './create-secret-door.ts';

// A checkout in a real Chrome tab, which a value may fill where the approved action says.
async function setupTest() {
  const door = createSecretDoor({
    clock: manualClock(0),
    scrub: createSecretScrub(),
    openSealed: () => Promise.resolve(new Map()),
  });

  const pay = '<button data-control="E9" onclick="document.body.append(\'Sent\')">Pay</button>';

  const tab = await openChromeTab({
    'https://shop.test/': `<p data-control="E8">€41.20</p><iframe src="https://pay.test/"></iframe>${pay}`,
    'https://shop.test/deep': `<iframe src="https://hold.test/"></iframe>${pay}`,
    'https://shop.test/plain': `<iframe src="http://localhost/"></iframe>${pay}`,
    'https://hold.test/': '<iframe src="https://pay.test/"></iframe>',
    'https://pay.test/': '<input data-control="E4"><input data-control="E5">',
    'http://localhost/': '<input data-control="E4">',
  });

  return {
    tab,
    fillFrame: (frames: readonly string[], fields: readonly StandInField[]) =>
      door.fillPage(
        {
          attempt: {
            actionID: toTagged<ActionID>('action-1'),
            destinations: [
              { kind: 'host', id: 'shop.test' },
              ...frames.map((id) => ({ kind: 'payment-frame', id })),
            ],
            signal: new AbortController().signal,
          },
          tab: 't1',
          values: [],
          fields: fields.map((field) => buildTypedField(field)),
          expect: [],
          submit: 'E9',
        },
        tab.fillPage,
      ),
  };
}

test('it types each part of a value into its own field of a payment frame that the action names', async () => {
  const ctx = await setupTest();

  await ctx.tab.goTo('https://shop.test/');

  const pass = {
    ref: 'pass',
    value: '{"serial":"4000001234567899","pin":"4821"}',
    origins: null,
    parts: { serial: { hide: 'as-text' }, pin: { hide: 'as-lone-digits' } },
  } as const;

  const report = await ctx.fillFrame(
    ['https://pay.test'],
    [
      { ...pass, control: 'E4', part: 'serial' },
      { ...pass, control: 'E5', part: 'pin' },
    ],
  );

  const values = await ctx.tab.readValues();

  expect({
    kind: report.kind,
    page: report.page,
    typed: [values['E4'], values['E5']],
  }).toStrictEqual({
    kind: 'filled',
    page: { text: expect.stringContaining('Sent') },
    typed: ['4000001234567899', '4821'],
  });
});

test.each([
  ['that the action does not name', 'https://shop.test/', ['https://bank.test']],
  ['that sits deeper than the top page', 'https://shop.test/deep', ['https://pay.test']],
  ['over http', 'https://shop.test/plain', ['http://localhost']],
])('it types nothing into a frame %s', async (_name, url, frames) => {
  const ctx = await setupTest();

  await ctx.tab.goTo(url);

  const report = await ctx.fillFrame(frames, [
    { control: 'E4', value: '4000001234567899', origins: null },
  ]);

  const values = await ctx.tab.readValues();

  expect({ report, typed: values['E4'] }).toStrictEqual({
    report: {
      kind: 'stopped',
      hasFilled: false,
      at: { kind: 'site', control: 'E4' },
      page: null,
    },
    typed: '',
  });
});
