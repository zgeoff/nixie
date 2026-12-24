import { expect, test } from 'bun:test';
import type { ActionID } from '@heynixie/kernel';
import { manualClock } from '@heynixie/kernel/test-utils';
import { toTagged } from '@zgeoff/std';
import { createSecretScrub } from '../scrub/create-secret-scrub.ts';
import { buildTypedField } from '../test-utils/build-typed-field.ts';
import { openChromeTab } from '../test-utils/open-chrome-tab.ts';
import { createSecretDoor } from './create-secret-door.ts';

// A checkout in a real Chrome tab, which a card may fill where the approved action says.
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
    'https://pay.test/': '<input data-control="E4">',
    'http://localhost/': '<input data-control="E4">',
  });

  return {
    tab,
    payWithCard: (frames: readonly string[]) =>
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
          fields: [buildTypedField({ control: 'E4', value: '4000001234567899', origins: null })],
          expect: [],
          submit: 'E9',
        },
        tab.fillPage,
      ),
  };
}

test('it types a card into a payment frame that the action names', async () => {
  const ctx = await setupTest();

  await ctx.tab.goTo('https://shop.test/');

  const report = await ctx.payWithCard(['https://pay.test']);
  const values = await ctx.tab.readValues();

  expect({ kind: report.kind, page: report.page, card: values['E4'] }).toStrictEqual({
    kind: 'filled',
    page: { text: expect.stringContaining('Sent') },
    card: '4000001234567899',
  });
});

test.each([
  ['that the action does not name', 'https://shop.test/', ['https://bank.test']],
  ['that sits deeper than the top page', 'https://shop.test/deep', ['https://pay.test']],
  ['over http', 'https://shop.test/plain', ['http://localhost']],
])('it types no card into a frame %s', async (_name, url, frames) => {
  const ctx = await setupTest();

  await ctx.tab.goTo(url);

  const report = await ctx.payWithCard(frames);
  const values = await ctx.tab.readValues();

  expect({ report, card: values['E4'] }).toStrictEqual({
    report: {
      kind: 'stopped',
      hasFilled: false,
      at: { kind: 'site', control: 'E4' },
      page: null,
    },
    card: '',
  });
});
