import { expect, test } from 'bun:test';
import { manualClock, waitForQuiet } from '@heynixie/kernel/test-utils';
import { createSecretScrub } from '../scrub/create-secret-scrub.ts';
import { buildTypedField } from '../test-utils/build-typed-field.ts';
import type { StandInField } from '../test-utils/build-typed-field.ts';
import { createLockKey } from '../test-utils/create-lock-key.ts';
import { createStandInBrowser } from '../test-utils/create-stand-in-browser.ts';
import { createSecretDoor } from './create-secret-door.ts';
import { lockValue } from './lock-value.ts';

function setupTest() {
  const scrub = createSecretScrub({ minChars: 8 });
  const browser = createStandInBrowser();

  const door = createSecretDoor({
    clock: manualClock(0),
    scrub,
    openBrowser: browser.openBrowser,
    network: {
      fetch: () => Promise.reject(new Error('the test fetches nothing')),
      connect: () => Promise.reject(new Error('the test opens no socket')),
    },
  });

  const owner = { feature: 'till', type: 'card' };
  const uses = door.forFeature(owner);

  return {
    scrub,
    browser,
    door,
    owner,
    fillPage: (fields: readonly StandInField[]) =>
      uses.fillPage({
        tab: 't1',
        fields: fields.map((field) => buildTypedField(field)),
        submit: 'E9',
        actionID: 'a-1',
        signal: new AbortController().signal,
      }),
  };
}

test('it types nothing when the browser reports another site for the tab', async () => {
  const ctx = setupTest();

  ctx.browser.goTo('t1', { origin: 'https://evil.test', text: 'Pay here' });

  const filled = ctx.fillPage([
    { control: 'E4', value: '4000001234567899', origins: ['https://shop.test'] },
  ]);

  await Promise.allSettled([filled]);

  expect(filled).rejects.toThrow('this secret is not for https://evil.test');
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

  expect(filled).rejects.toThrow('the page changed');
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

  expect(filled).rejects.toThrow('a field is in another site');
  expect(ctx.browser.typed).toStrictEqual([]);
});

test('it keeps a locked card out of every result until the tab leaves the page, then forgets it', async () => {
  const ctx = setupTest();

  const key = await createLockKey();
  const locked = await lockValue('4000001234567899', key);

  ctx.browser.goTo('t1', { origin: 'https://shop.test', text: 'Declined. Card {E4}' });

  void ctx.door.answerWithTap({ actionID: 'a-1', owner: ctx.owner, ref: 'E4', key }, () =>
    Promise.resolve(true),
  );

  const text = await ctx.fillPage([
    { control: 'E4', value: locked, origins: ['https://shop.test'] },
  ]);

  const readAgain = ctx.scrub.scrubText(ctx.browser.readText('t1'));
  const pictures = [ctx.browser.takePicture('t1'), ctx.browser.takePicture(null)];
  const other = ctx.browser.takePicture('t2');

  ctx.browser.goTo('t1', { origin: 'https://shop.test', text: 'Goodbye' });

  await waitForQuiet();

  expect([text, readAgain]).toStrictEqual([
    'Declined. Card [secret removed]',
    'Declined. Card [secret removed]',
  ]);

  expect(pictures).toStrictEqual([
    'the page holds a secret that nixie typed, so it takes no picture until the page is left',
    'the page holds a secret that nixie typed, so it takes no picture until the page is left',
  ]);

  expect(other).toBe('a picture');
  expect(ctx.browser.takePicture('t1')).toBe('a picture');
  expect(ctx.scrub.scrubText('4000001234567899')).toBe('4000001234567899');
});

test('it keeps the values known when a fill fails part way, and cuts them from the error', async () => {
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

  expect(filled).rejects.toThrow('the script threw on [secret removed]');
  expect(ctx.scrub.scrubText('code 123')).toBe('code [secret removed]');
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
  'it refuses acts in a tab that holds a card’s %s until the page empties it, and pictures until it leaves',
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
      'the tab holds a card that nixie typed, so clicks, scrolls and downloads wait until the card is gone';

    expect(held).toStrictEqual([refusal, refusal, 'done']);
    expect(ctx.browser.act('t1')).toBe('done');
    expect(ctx.browser.takePicture('t1')).not.toBe('a picture');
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
