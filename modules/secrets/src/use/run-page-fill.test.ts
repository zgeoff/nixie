import { expect, test } from 'bun:test';
import { manualClock, waitForQuiet } from '@heynixie/kernel/test-utils';
import { createSecretScrub } from '../scrub/create-secret-scrub.ts';
import { buildTypedField } from '../test-utils/build-typed-field.ts';
import type { StandInField } from '../test-utils/build-typed-field.ts';
import { createStandInBrowser } from '../test-utils/create-stand-in-browser.ts';
import { createSecretDoor } from './create-secret-door.ts';

function setupTest() {
  const scrub = createSecretScrub();
  const browser = createStandInBrowser();

  const door = createSecretDoor({
    clock: manualClock(0),
    scrub,
    network: { fetch: () => Promise.reject(new Error('the test fetches nothing')) },
  });

  const pages = browser.openBrowser(door.pageChecks);

  return {
    scrub,
    browser,
    door,
    fillPage: (fields: readonly StandInField[]) =>
      door.fillPage(
        {
          tab: 't1',
          fields: fields.map((field) => buildTypedField(field)),
          submit: 'E9',
          signal: new AbortController().signal,
        },
        pages,
      ),
  };
}

test('it types nothing when the browser reports another site for the tab', async () => {
  const ctx = setupTest();

  ctx.browser.goTo('t1', { origin: 'https://evil.test', text: 'Pay here' });

  const filled = ctx.fillPage([
    { control: 'E4', value: '4000001234567899', origins: ['https://shop.test'] },
  ]);

  await Promise.allSettled([filled]);

  await expect(filled).rejects.toThrow('this secret is not for https://evil.test');

  expect(ctx.browser.typed).toStrictEqual([]);
});

test('it types nothing when the tab moves after its address was read', async () => {
  const ctx = setupTest();

  ctx.browser.goTo('t1', {
    origin: 'https://shop.test',
    text: 'Pay here',
    beforeTyping: () => {
      ctx.browser.goTo('t1', { origin: 'https://evil.test', text: 'Pay here too' });
    },
  });

  const filled = ctx.fillPage([
    { control: 'E4', value: '4000001234567899', origins: ['https://shop.test'] },
  ]);

  await Promise.allSettled([filled]);

  await expect(filled).rejects.toThrow('the page changed');

  expect(ctx.browser.typed).toStrictEqual([]);
});

test('it types nothing into a field that another site frames in the page', async () => {
  const ctx = setupTest();

  ctx.browser.goTo('t1', {
    origin: 'https://shop.test',
    text: 'Pay here',
    frames: { E4: 'https://evil.test' },
  });

  const filled = ctx.fillPage([
    { control: 'E4', value: '4000001234567899', origins: ['https://shop.test'] },
  ]);

  await Promise.allSettled([filled]);

  await expect(filled).rejects.toThrow('a field is in another site');

  expect(ctx.browser.typed).toStrictEqual([]);
});

test('it scrubs a card from every result, and holds pictures until the tab leaves the page', async () => {
  const ctx = setupTest();

  ctx.browser.goTo('t1', { origin: 'https://shop.test', text: 'Declined. Card {E4}' });

  const text = await ctx.fillPage([
    {
      control: 'E4',
      value: '4000001234567899',
      origins: ['https://shop.test'],
      cardPart: 'number',
    },
  ]);

  const readAgain = ctx.scrub.scrubText(ctx.browser.readText('t1'));
  const pictures = [ctx.browser.takePicture('t1'), ctx.browser.takePicture(null)];
  const other = ctx.browser.takePicture('t2');

  ctx.browser.goTo('t1', { origin: 'https://shop.test', text: 'Goodbye' });

  await waitForQuiet();

  const refusal =
    'the tab holds a card that nixie typed, so pictures, clicks, scrolls and downloads wait until the card is gone';

  expect({ text, readAgain, pictures, other }).toStrictEqual({
    text: 'Declined. Card [secret removed]',
    readAgain: 'Declined. Card [secret removed]',
    pictures: [refusal, refusal],
    other: 'a picture',
  });

  expect(ctx.browser.takePicture('t1')).toBe('a picture');
});

test('it keeps the values known when a fill fails part way, and scrubs them from the error', async () => {
  const ctx = setupTest();

  ctx.browser.goTo('t1', {
    origin: 'https://shop.test',
    text: 'Pay here',
    failure: 'the script threw on {E4}',
  });

  const filled = ctx.fillPage([
    { control: 'E4', value: '123', origins: ['https://shop.test'], cardPart: 'security-code' },
  ]);

  await Promise.allSettled([filled]);

  await expect(filled).rejects.toThrow('the script threw on [secret removed]');

  expect(ctx.scrub.scrubText('code 123')).toBe('code [secret removed]');
});

test('it keeps a saved card code known after the tab leaves the page it typed it into', async () => {
  const ctx = setupTest();

  ctx.browser.goTo('t1', { origin: 'https://shop.test', text: 'Pay here' });

  await ctx.fillPage([
    { control: 'E4', value: '639', origins: ['https://shop.test'], cardPart: 'security-code' },
  ]);

  ctx.browser.goTo('t1', { origin: 'https://shop.test', text: 'Goodbye' });

  await waitForQuiet();

  expect(ctx.scrub.scrubText('code 639, order 46390')).toBe('code [secret removed], order 46390');
});

test('it lets a page send each value only to the sites of that value', async () => {
  const ctx = setupTest();

  ctx.browser.goTo('t1', {
    origin: 'https://shop.test',
    text: 'Thanks',
    requests: [
      { url: 'https://shop.test/login', text: 'p={E1}' },
      { url: 'https://pay.test/card', text: 'n={E4}' },
      { url: 'https://pay.test/both', text: 'n={E4}&p={E1}' },
      { url: 'https://spy.test/grouped', text: 'n=4000+0012-3456%207899' },
      { url: 'https://spy.test/plain', text: 'n=1' },
    ],
  });

  await ctx.fillPage([
    { control: 'E1', value: 'shop-only-beetroot', origins: ['https://shop.test'] },
    {
      control: 'E4',
      value: '4000001234567899',
      origins: ['https://shop.test', 'https://pay.test'],
    },
  ]);

  expect(ctx.browser.sent).toStrictEqual([
    'https://shop.test/login',
    'https://pay.test/card',
    'https://spy.test/plain',
  ]);
});

test.each([
  { first: 'E4', encoding: 'utf8' as const },
  { first: 'E1', encoding: 'utf8' as const },
  { first: 'E4', encoding: 'base64' as const },
  { first: 'E1', encoding: 'base64' as const },
])('it refuses a password beside a card in $encoding, with $first filled first', async (row) => {
  const ctx = setupTest();

  ctx.browser.goTo('t1', {
    origin: 'https://shop.test',
    text: 'Thanks',
    encode: (text) => Buffer.from(text).toString(row.encoding),
    requests: [
      { url: 'https://pay.test/card', text: '{E4}' },
      { url: 'https://pay.test/card-first', text: '{E4}{E1}' },
      { url: 'https://pay.test/password-first', text: '{E1}{E4}' },
    ],
  });

  const fields = [
    { control: 'E1', value: 'shop-only-beetroot', origins: ['https://shop.test'] },
    {
      control: 'E4',
      value: '4000001234567899',
      origins: ['https://shop.test', 'https://pay.test'],
    },
  ];

  await ctx.fillPage(fields.toSorted((field) => (field.control === row.first ? -1 : 1)));

  expect(ctx.browser.sent).toStrictEqual(['https://pay.test/card']);
});

test.each(['number', 'expiry', 'security-code'] as const)(
  'it refuses pictures and acts in a tab that holds a card’s %s until the page empties it',
  async (cardPart) => {
    const ctx = setupTest();

    ctx.browser.goTo('t1', { origin: 'https://shop.test', text: 'Declined' });

    await ctx.fillPage([
      { control: 'E4', value: '4821', origins: ['https://shop.test'], cardPart },
    ]);

    const held = [ctx.browser.act('t1'), ctx.browser.act(null), ctx.browser.act('t2')];

    ctx.browser.clearFields('t1');

    await waitForQuiet();

    const refusal =
      'the tab holds a card that nixie typed, so pictures, clicks, scrolls and downloads wait until the card is gone';

    expect(held).toStrictEqual([refusal, refusal, 'done']);

    expect([ctx.browser.act('t1'), ctx.browser.takePicture('t1')]).toStrictEqual([
      'done',
      'a picture',
    ]);
  },
);

test('it lets a tab that holds only a password be clicked', async () => {
  const ctx = setupTest();

  ctx.browser.goTo('t1', { origin: 'https://shop.test', text: 'Next step' });

  await ctx.fillPage([
    { control: 'E1', value: 'shop-only-beetroot', origins: ['https://shop.test'] },
  ]);

  expect(ctx.browser.act('t1')).toBe('done');
});
