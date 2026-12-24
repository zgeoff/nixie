import { expect, test } from 'bun:test';
import { openChromeTab } from './open-chrome-tab.ts';

test('it reads what a control holds in a frame of another site, and in a frame of that one', async () => {
  const tab = await openChromeTab({
    'https://shop.test/':
      '<input data-control="E1" value="ada"><iframe src="https://pay.test/"></iframe>',
    'https://pay.test/':
      '<input data-control="E2" value="4111"><iframe src="https://bank.test/"></iframe>',
    'https://bank.test/': '<input data-control="E3" value="99">',
  });

  await tab.goTo('https://shop.test/');

  const values = await tab.readValues();

  expect(values).toStrictEqual({ E1: 'ada', E2: '4111', E3: '99' });
});
