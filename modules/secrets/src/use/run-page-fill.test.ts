import { expect, test } from 'bun:test';
import { SendRefusedError } from '@heynixie/kernel';
import type { ActionID } from '@heynixie/kernel';
import { manualClock, waitForQuiet } from '@heynixie/kernel/test-utils';
import { toSettledResult, toTagged } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { createSecretScrub } from '../scrub/create-secret-scrub.ts';
import { buildFoundPage } from '../test-utils/build-found-page.ts';
import { buildPassField } from '../test-utils/build-pass-field.ts';
import { buildTypedField } from '../test-utils/build-typed-field.ts';
import type { StandInField } from '../test-utils/build-typed-field.ts';
import { createStandInBrowser } from '../test-utils/create-stand-in-browser.ts';
import { createSecretDoor } from './create-secret-door.ts';
import type { FillOpening, FillPage, HeldFill } from './types.ts';

function setupTest() {
  const scrub = createSecretScrub();
  const browser = createStandInBrowser();
  const asked: string[][] = [];

  // what a key opens, by the ref of the secret
  const locked = new Map<string, string>();

  const door = createSecretDoor({
    clock: manualClock(0),
    scrub,
    openSealed: (_actionID, refs) => {
      asked.push([...refs]);

      return Promise.resolve(new Map(refs.map((ref) => [ref, locked.get(ref) ?? `opened-${ref}`])));
    },
  });

  const fillPage = browser.openBrowser(door.pageChecks);

  const fill = (
    fields: readonly StandInField[],
    change: Partial<Pick<HeldFill, 'expect' | 'submitOrigin' | 'values'>> & {
      readonly destinations?: HeldFill['attempt']['destinations'];
      readonly signal?: AbortSignal;
    } = {},
    drive: FillPage = fillPage,
  ) =>
    door.fillPage(
      {
        attempt: {
          actionID: toTagged<ActionID>('action-1'),
          destinations: change.destinations ?? [{ kind: 'host', id: 'shop.test' }],
          signal: change.signal ?? new AbortController().signal,
        },
        tab: 't1',
        values: change.values ?? [],
        fields: fields.map((field) => buildTypedField(field)),
        expect: change.expect ?? [],
        submit: 'E9',
        ...(change.submitOrigin === undefined ? {} : { submitOrigin: change.submitOrigin }),
      },
      drive,
    );

  return { scrub, browser, door, asked, locked, fillPage: fill };
}

test('it types nothing when the browser reports another site for the tab', async () => {
  const ctx = setupTest();

  ctx.browser.goTo('t1', { origin: 'https://evil.test', text: 'Pay here' });

  const report = await ctx.fillPage([
    { control: 'E4', value: '4000001234567899', origins: ['https://shop.test'] },
  ]);

  expect({ report, typed: ctx.browser.typed }).toStrictEqual({
    report: {
      kind: 'stopped',
      hasFilled: false,
      at: { kind: 'site', control: 'E4' },
      page: null,
    },
    typed: [],
  });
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

  const report = await ctx.fillPage([
    { control: 'E4', value: '4000001234567899', origins: ['https://shop.test'] },
  ]);

  expect({ report, typed: ctx.browser.typed }).toStrictEqual({
    report: {
      kind: 'stopped',
      hasFilled: false,
      at: { kind: 'changed' },
      page: { text: 'Pay here too' },
    },
    typed: [],
  });
});

test('it types nothing into a field that another site frames in the page', async () => {
  const ctx = setupTest();

  ctx.browser.goTo('t1', {
    origin: 'https://shop.test',
    text: 'Pay here',
    frames: { E4: { origin: 'https://evil.test' } },
  });

  const report = await ctx.fillPage([
    { control: 'E4', value: '4000001234567899', origins: ['https://shop.test'] },
  ]);

  expect({ stop: report.kind === 'stopped' && report.at, typed: ctx.browser.typed }).toStrictEqual({
    stop: { kind: 'site', control: 'E4' },
    typed: [],
  });
});

test('it scrubs a part from every result, and holds pictures until the tab leaves the page', async () => {
  const ctx = setupTest();

  ctx.browser.goTo('t1', { origin: 'https://shop.test', text: 'Declined. Serial {E4}' });

  const report = await ctx.fillPage([
    {
      control: 'E4',
      value: '4000001234567899',
      origins: ['https://shop.test'],
      hide: 'as-text',
    },
  ]);

  const readAgain = ctx.scrub.scrubText(ctx.browser.readText('t1'));
  const pictures = [ctx.browser.takePicture('t1'), ctx.browser.takePicture(null)];
  const other = ctx.browser.takePicture('t2');

  ctx.browser.goTo('t1', { origin: 'https://shop.test', text: 'Goodbye' });

  await waitForQuiet();

  const refusal =
    'the tab holds a secret that nixie typed, so pictures, clicks, scrolls and downloads wait until the secret is gone';

  expect({ text: report.page?.text, readAgain, pictures, other }).toStrictEqual({
    text: 'Declined. Serial [secret removed]',
    readAgain: 'Declined. Serial [secret removed]',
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
    { control: 'E4', value: '123', origins: ['https://shop.test'], hide: 'as-lone-digits' },
  ]);

  await expect(filled).rejects.toThrow('the script threw on [secret removed]');

  expect(ctx.scrub.scrubText('PIN 123')).toBe('PIN [secret removed]');
});

test.each([
  { when: 'before the browser gets a value', opensFirst: false, changed: 'nothing' },
  { when: 'once the browser has the values', opensFirst: true, changed: 'unknown' },
] as const)('it says that $changed changed when a secret is removed $when', async (row) => {
  const ctx = setupTest();
  const field = { control: 'E1', value: 'shop-only-beetroot', origins: ['https://shop.test'] };

  const filled = ctx.fillPage([field], {}, async (fill) => {
    const opening = row.opensFirst ? [fill.open(buildFoundPage('https://shop.test', 'E1'))] : [];

    await Promise.all(opening);

    ctx.door.cut(buildTypedField(field).held.ref);
    fill.signal.throwIfAborted();

    return { kind: 'filled', hasFilled: true, page: { text: 'Thanks' } };
  });

  await expect(filled).rejects.toMatchObject({
    message: 'nixie may no longer use this secret',
    changed: row.changed,
  });
});

test('it keeps a saved part of lone digits known after the tab leaves the page it typed it into', async () => {
  const ctx = setupTest();

  ctx.browser.goTo('t1', { origin: 'https://shop.test', text: 'Pay here' });

  await ctx.fillPage([
    { control: 'E4', value: '639', origins: ['https://shop.test'], hide: 'as-lone-digits' },
  ]);

  ctx.browser.goTo('t1', { origin: 'https://shop.test', text: 'Goodbye' });

  await waitForQuiet();

  expect(ctx.scrub.scrubText('PIN 639, order 46390')).toBe('PIN [secret removed], order 46390');
});

test('it lets a page send each value only to the sites of that value', async () => {
  const ctx = setupTest();

  ctx.browser.goTo('t1', {
    origin: 'https://shop.test',
    text: 'Thanks',
    requests: [
      { url: 'https://shop.test/login', text: 'p={E1}' },
      { url: 'https://pay.test/serial', text: 'n={E4}' },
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
    'https://pay.test/serial',
    'https://spy.test/plain',
  ]);
});

test.each([
  { first: 'E4', encoding: 'utf8' as const },
  { first: 'E1', encoding: 'utf8' as const },
  { first: 'E4', encoding: 'base64' as const },
  { first: 'E1', encoding: 'base64' as const },
])(
  'it refuses a password beside another secret in $encoding, with $first filled first',
  async (row) => {
    const ctx = setupTest();

    ctx.browser.goTo('t1', {
      origin: 'https://shop.test',
      text: 'Thanks',
      encode: (text) => Buffer.from(text).toString(row.encoding),
      requests: [
        { url: 'https://pay.test/serial', text: '{E4}' },
        { url: 'https://pay.test/serial-first', text: '{E4}{E1}' },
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

    expect(ctx.browser.sent).toStrictEqual(['https://pay.test/serial']);
  },
);

test.each(['as-text', 'never', 'as-lone-digits'] as const)(
  'it refuses pictures and acts in a tab that holds a part hidden %s until the page empties it',
  async (hide) => {
    const ctx = setupTest();

    ctx.browser.goTo('t1', { origin: 'https://shop.test', text: 'Declined' });

    await ctx.fillPage([{ control: 'E4', value: '4821', origins: ['https://shop.test'], hide }]);

    const held = [ctx.browser.act('t1'), ctx.browser.act(null), ctx.browser.act('t2')];

    ctx.browser.clearFields('t1');

    await waitForQuiet();

    const refusal =
      'the tab holds a secret that nixie typed, so pictures, clicks, scrolls and downloads wait until the secret is gone';

    expect(held).toStrictEqual([refusal, refusal, 'done']);

    expect([ctx.browser.act('t1'), ctx.browser.takePicture('t1')]).toStrictEqual([
      'done',
      'a picture',
    ]);
  },
);

test('it lets a tab be clicked while it holds a part whose secret does not ask to hold the tab', async () => {
  const ctx = setupTest();

  ctx.browser.goTo('t1', { origin: 'https://shop.test', text: 'Next step' });

  await ctx.fillPage([{ ...buildPassField('E4', 'serial'), isTabFree: true }]);

  expect(ctx.browser.act('t1')).toBe('done');
});

test('it lets a tab that holds only a password be clicked', async () => {
  const ctx = setupTest();

  ctx.browser.goTo('t1', { origin: 'https://shop.test', text: 'Next step' });

  await ctx.fillPage([
    { control: 'E1', value: 'shop-only-beetroot', origins: ['https://shop.test'] },
  ]);

  expect(ctx.browser.act('t1')).toBe('done');
});

test.each([
  { name: 'in the shop’s own page', top: 'https://shop.test', frame: undefined },
  { name: 'on another port of the shop', top: 'https://shop.test:8443', frame: undefined },
  {
    name: 'in a payment frame that the action names',
    top: 'https://shop.test',
    frame: { origin: 'https://pay.test' },
  },
  {
    name: 'in a frame that the browser writes in capitals with its port',
    top: 'https://SHOP.test:443',
    frame: { origin: 'https://PAY.test:443' },
  },
])('it types a part $name', async (row) => {
  const ctx = setupTest();

  ctx.browser.goTo('t1', {
    origin: row.top,
    text: 'Thanks',
    ...(row.frame === undefined ? {} : { frames: { E4: row.frame } }),
  });

  const report = await ctx.fillPage(
    [{ control: 'E4', value: '4000001234567899', origins: null, hide: 'as-text' }],
    {
      destinations: [
        { kind: 'host', id: 'shop.test' },
        { kind: 'payment-frame', id: 'https://pay.test' },
      ],
    },
  );

  expect({ kind: report.kind, typed: ctx.browser.typed }).toStrictEqual({
    kind: 'filled',
    typed: [{ control: 'E4', value: '4000001234567899' }],
  });
});

test.each([
  { name: 'at another shop', top: 'https://evil.test' },
  { name: 'at a host that ends in the shop’s name', top: 'https://my-shop.test' },
  { name: 'at the shop’s name with a dot after it', top: 'https://shop.test.' },
  { name: 'in a frame the action does not name', frame: { origin: 'https://ads.test' } },
  { name: 'in a named frame over plain http', frame: { origin: 'http://pay.test' } },
  { name: 'in a named frame on another port', frame: { origin: 'https://pay.test:8443' } },
  {
    name: 'in a named frame inside another frame',
    frame: { origin: 'https://pay.test', depth: 2 },
  },
  {
    name: 'in a frame of the shop that the action does not name',
    frame: { origin: 'https://shop.test' },
  },
  { name: 'in a frame with no address of its own', frame: { origin: 'null' } },
])('it opens no value with parts $name', async (row) => {
  const ctx = setupTest();

  ctx.browser.goTo('t1', {
    origin: row.top ?? 'https://shop.test',
    text: 'Pay here',
    ...(row.frame === undefined ? {} : { frames: { E4: row.frame } }),
  });

  const report = await ctx.fillPage(
    [{ control: 'E4', value: '4000001234567899', origins: null, hide: 'as-text' }],
    {
      destinations: [
        { kind: 'host', id: 'shop.test' },
        { kind: 'payment-frame', id: 'https://pay.test' },
      ],
    },
  );

  expect({ report, typed: ctx.browser.typed }).toStrictEqual({
    report: { kind: 'stopped', hasFilled: false, at: { kind: 'site', control: 'E4' }, page: null },
    typed: [],
  });
});

test.each([
  { name: 'names no shop', destinations: [] },
  {
    name: 'names two hosts',
    destinations: [
      { kind: 'host', id: 'shop.test' },
      { kind: 'host', id: 'evil.test' },
    ],
  },
  {
    name: 'names a host with a user name before it',
    destinations: [{ kind: 'host', id: 'good.test@shop.test' }],
  },
  {
    name: 'writes the shop with a port, which the rules read as another host',
    destinations: [{ kind: 'host', id: 'shop.test:443' }],
  },
])('it opens no value with parts for an action that $name', async (row) => {
  const ctx = setupTest();

  ctx.browser.goTo('t1', { origin: 'https://shop.test', text: 'Pay here' });

  const report = await ctx.fillPage(
    [{ control: 'E4', value: '4000001234567899', origins: null, hide: 'as-text' }],
    { destinations: row.destinations },
  );

  expect({ report, typed: ctx.browser.typed }).toStrictEqual({
    report: { kind: 'stopped', hasFilled: false, at: { kind: 'site', control: 'E4' }, page: null },
    typed: [],
  });
});

test.each([
  ['in capitals', 'https://PAY.test'],
  ['with a slash after it', 'https://pay.test/'],
  ['behind a user name', 'https://good.test@pay.test'],
])(
  'it opens no value with parts in a payment frame that the action writes %s',
  async (_name, frame) => {
    const ctx = setupTest();

    ctx.browser.goTo('t1', {
      origin: 'https://shop.test',
      text: 'Pay here',
      frames: { E4: { origin: 'https://pay.test' } },
    });

    const report = await ctx.fillPage(
      [{ control: 'E4', value: '4000001234567899', origins: null, hide: 'as-text' }],
      {
        destinations: [
          { kind: 'host', id: 'shop.test' },
          { kind: 'payment-frame', id: frame },
        ],
      },
    );

    expect({ report, typed: ctx.browser.typed }).toStrictEqual({
      report: {
        kind: 'stopped',
        hasFilled: false,
        at: { kind: 'site', control: 'E4' },
        page: null,
      },
      typed: [],
    });
  },
);

test('it types a password into a frame of a site that its binding names too', async () => {
  const ctx = setupTest();

  ctx.browser.goTo('t1', {
    origin: 'https://shop.test',
    text: 'Hello',
    frames: { E1: { origin: 'https://login.test', depth: 2 } },
  });

  const report = await ctx.fillPage([
    {
      control: 'E1',
      value: 'shop-only-beetroot',
      origins: ['https://shop.test', 'https://login.test'],
    },
  ]);

  expect(report.kind).toBe('filled');
});

test('it opens nothing when one of two fields may not be typed', async () => {
  const ctx = setupTest();

  ctx.browser.goTo('t1', { origin: 'https://shop.test', text: 'Hello' });

  const report = await ctx.fillPage([
    { control: 'E1', value: 'shop-only-beetroot', origins: ['https://shop.test'] },
    { control: 'E2', value: 'other-only-turnip', origins: ['https://other.test'] },
  ]);

  expect({ report, typed: ctx.browser.typed }).toMatchObject({
    report: { kind: 'stopped', at: { kind: 'site', control: 'E2' } },
    typed: [],
  });

  // Nothing read the first one either, so it is no secret that the scrub knows.
  expect(ctx.scrub.scrubText('shop-only-beetroot')).toBe('shop-only-beetroot');
});

test('it types plain values beside a secret, once the page shows the expected text', async () => {
  const ctx = setupTest();

  ctx.browser.goTo('t1', { origin: 'https://shop.test', text: '{E3}', shows: { E8: '€41.20' } });

  const report = await ctx.fillPage(
    [{ control: 'E1', value: 'shop-only-beetroot', origins: ['https://shop.test'] }],
    {
      values: [{ control: 'E3', value: 'marlow' }],
      expect: [{ control: 'E8', text: '€41.20' }],
    },
  );

  expect({ report, pressed: ctx.browser.pressed }).toStrictEqual({
    report: { kind: 'filled', hasFilled: true, page: { text: 'marlow' } },
    pressed: ['E9'],
  });
});

test('it types nothing when the page shows another text than the one expected', async () => {
  const ctx = setupTest();

  ctx.browser.goTo('t1', { origin: 'https://shop.test', text: 'Pay', shows: { E8: '€99.00' } });

  const report = await ctx.fillPage(
    [{ control: 'E1', value: 'shop-only-beetroot', origins: ['https://shop.test'] }],
    { expect: [{ control: 'E8', text: '€41.20' }] },
  );

  expect({ report, typed: ctx.browser.typed }).toStrictEqual({
    report: {
      kind: 'stopped',
      hasFilled: false,
      at: { kind: 'expect', control: 'E8' },
      page: { text: 'Pay' },
    },
    typed: [],
  });
});

test('it submits nothing when the expected text changes once the part is typed', async () => {
  const ctx = setupTest();

  ctx.browser.goTo('t1', {
    origin: 'https://shop.test',
    text: 'Pay with {E4}',
    shows: { E8: '€41.20' },
    beforeSubmit: () => {
      ctx.browser.changePage('t1', { shows: { E8: '€99.00' } });
    },
  });

  const report = await ctx.fillPage(
    [
      {
        control: 'E4',
        value: '4000001234567899',
        origins: ['https://shop.test'],
        hide: 'as-text',
      },
    ],
    { expect: [{ control: 'E8', text: '€41.20' }] },
  );

  expect({ report, pressed: ctx.browser.pressed }).toStrictEqual({
    report: {
      kind: 'stopped',
      hasFilled: true,
      at: { kind: 'expect', control: 'E8' },
      page: { text: 'Pay with [secret removed]' },
    },
    pressed: [],
  });
});

test('it gives a browser the values once', async () => {
  const ctx = setupTest();
  const field = { control: 'E1', value: 'shop-only-beetroot', origins: ['https://shop.test'] };

  const report = await ctx.fillPage([field], {}, async (fill) => {
    await fill.open(buildFoundPage('https://shop.test', 'E1'));

    const again = await toSettledResult(fill.open(buildFoundPage('https://shop.test', 'E1')));

    return { kind: 'filled', hasFilled: true, page: { text: again.status } };
  });

  expect(report).toStrictEqual({
    kind: 'filled',
    hasFilled: true,
    page: { text: 'rejected' },
  });
});

test('it says that something may have changed when a browser that asked for no value says so', async () => {
  const ctx = setupTest();

  const filled = ctx.fillPage([], { values: [{ control: 'E1', value: 'marlow' }] }, () =>
    Promise.reject(new SendRefusedError('the tab closed', { changed: 'unknown' })),
  );

  await expect(filled).rejects.toMatchObject({ message: 'the tab closed', changed: 'unknown' });
});

test('it gives no value to a browser that asks once the fill is over', async () => {
  const ctx = setupTest();
  const field = { control: 'E1', value: 'shop-only-beetroot', origins: ['https://shop.test'] };
  const held: { open: (() => Promise<FillOpening>) | null } = { open: null };

  await ctx.fillPage([field], {}, (fill) => {
    held.open = () => fill.open(buildFoundPage('https://shop.test', 'E1'));

    return Promise.resolve({
      kind: 'stopped',
      hasFilled: false,
      at: { kind: 'changed' },
      page: null,
    });
  });

  invariant(held.open !== null, 'the browser was asked');

  await expect(held.open()).rejects.toThrow('a fill opens its secrets once');
});

test('it gives no value, and holds no tab, when the browser reports before its opening is done', async () => {
  const ctx = setupTest();

  const field = {
    control: 'E4',
    value: '4000001234567899',
    origins: ['https://shop.test'],
    hide: 'as-text',
  } as const;

  const held: { opening: Promise<FillOpening> | null } = { opening: null };

  await ctx.fillPage([field], {}, (fill) => {
    held.opening = fill.open(buildFoundPage('https://shop.test', 'E4'));

    return Promise.resolve({
      kind: 'stopped',
      hasFilled: false,
      at: { kind: 'changed' },
      page: null,
    });
  });

  invariant(held.opening !== null, 'the browser was asked');

  const opening = await toSettledResult(held.opening);

  expect({
    status: opening.status,
    refusal: ctx.door.pageChecks.findTabRefusal('t1'),
  }).toStrictEqual({ status: 'rejected', refusal: null });
});

test('it stops a fill of plain values alone when the attempt is stopped', async () => {
  const ctx = setupTest();

  const stop = new AbortController();

  const heard: boolean[] = [];

  await ctx.fillPage(
    [],
    { values: [{ control: 'E1', value: 'marlow' }], signal: stop.signal },
    (fill) => {
      stop.abort();
      heard.push(fill.signal.aborted);

      return Promise.resolve({
        kind: 'stopped',
        hasFilled: false,
        at: { kind: 'changed' },
        page: null,
      });
    },
  );

  expect(heard).toStrictEqual([true]);
});

test('it scrubs what an earlier fill typed into the same page from the report of a later one', async () => {
  const ctx = setupTest();

  ctx.browser.goTo('t1', { origin: 'https://shop.test', text: 'You wrote {E1} and {E2}' });

  await ctx.fillPage([
    { control: 'E1', value: '', isSealed: true, origins: ['https://shop.test'] },
  ]);

  const report = await ctx.fillPage([
    { control: 'E2', value: 'shop-only-beetroot', origins: ['https://shop.test'] },
  ]);

  expect(report.page?.text).toBe('You wrote [secret removed] and [secret removed]');
});

test('it scrubs what an earlier fill typed from a report that comes once the tab has left the page', async () => {
  const ctx = setupTest();

  ctx.browser.goTo('t1', { origin: 'https://shop.test', text: 'You wrote {E1}' });

  await ctx.fillPage([
    { control: 'E1', value: '', isSealed: true, origins: ['https://shop.test'] },
  ]);

  const report = await ctx.fillPage([], {}, async () => {
    const text = ctx.browser.readText('t1');

    ctx.browser.goTo('t1', { origin: 'https://shop.test', text: 'Goodbye' });

    await waitForQuiet();

    return { kind: 'stopped', hasFilled: false, at: { kind: 'changed' }, page: { text } };
  });

  expect(report.page?.text).toBe('You wrote [secret removed]');
});

test('it gives no picture of a tab that holds a locked password until the tab leaves the page', async () => {
  const ctx = setupTest();

  ctx.browser.goTo('t1', { origin: 'https://shop.test', text: 'Wrong password' });

  await ctx.fillPage([
    { control: 'E1', value: '', isSealed: true, origins: ['https://shop.test'] },
  ]);

  const held = [ctx.browser.takePicture('t1'), ctx.browser.takePicture(null)];
  const free = [ctx.browser.takePicture('t2'), ctx.browser.act('t1')];

  ctx.browser.goTo('t1', { origin: 'https://shop.test', text: 'Hello' });

  await waitForQuiet();

  const after = ctx.browser.takePicture('t1');

  const refusal =
    'the tab holds a sealed secret that nixie typed, so pictures wait until the tab leaves the page';

  expect({ held, free, after }).toStrictEqual({
    held: [refusal, refusal],
    free: ['a picture', 'done'],
    after: 'a picture',
  });
});

test('it types no part at a site of its own that the action does not name', async () => {
  const ctx = setupTest();

  ctx.browser.goTo('t1', { origin: 'https://shop.test', text: 'Pay here' });

  const report = await ctx.fillPage(
    [
      {
        control: 'E4',
        value: '4000001234567899',
        origins: ['https://shop.test'],
        hide: 'as-text',
      },
    ],
    { destinations: [] },
  );

  expect({ report, typed: ctx.browser.typed }).toStrictEqual({
    report: { kind: 'stopped', hasFilled: false, at: { kind: 'site', control: 'E4' }, page: null },
    typed: [],
  });
});

test('it types nothing at the shop over plain http', async () => {
  const ctx = setupTest();

  ctx.browser.goTo('t1', { origin: 'http://shop.test', text: 'Pay here' });

  const report = await ctx.fillPage([
    { control: 'E4', value: '4000001234567899', origins: null, hide: 'as-text' },
  ]);

  expect({ report, typed: ctx.browser.typed }).toStrictEqual({
    report: { kind: 'stopped', hasFilled: false, at: { kind: 'site' }, page: null },
    typed: [],
  });
});

test('it gives the browser one part for each field, and never the whole value', async () => {
  const ctx = setupTest();
  const given: FillOpening[] = [];

  await ctx.fillPage(
    [buildPassField('E4', 'serial'), buildPassField('E5', 'until'), buildPassField('E6', 'pin')],
    {},
    async (fill) => {
      const page = buildFoundPage('https://shop.test', 'E4', 'E5', 'E6');

      const opening = await fill.open(page);

      given.push(opening);

      return { kind: 'filled', hasFilled: true, page: { text: 'Thanks' } };
    },
  );

  expect(given).toStrictEqual([
    {
      kind: 'opened',
      values: [
        { control: 'E4', value: '4000001234567899' },
        { control: 'E5', value: '12/29' },
        { control: 'E6', value: '4821' },
      ],
    },
  ]);
});

test.each([
  ['names no part', undefined],
  ['names an unknown part', 'colour'],
  ['names a part by a word that every object has', 'constructor'],
])('it opens and types nothing when a field %s', async (_name, part) => {
  const ctx = setupTest();

  ctx.browser.goTo('t1', { origin: 'https://shop.test', text: 'Pay here' });

  const filled = ctx.fillPage([
    buildPassField('E4', 'serial'),
    { ...buildPassField('E6', part), isSealed: true },
  ]);

  await expect(filled).rejects.toMatchObject({
    message: 'this secret is typed one part to a field, so name one of its parts',
    changed: 'nothing',
  });

  expect({ typed: ctx.browser.typed, asked: ctx.asked }).toStrictEqual({ typed: [], asked: [] });
});

test('it opens and types nothing when a field names a part of an ordinary password', async () => {
  const ctx = setupTest();

  ctx.browser.goTo('t1', { origin: 'https://shop.test', text: 'Sign in' });

  const filled = ctx.fillPage([
    { control: 'E1', value: '', isSealed: true, origins: ['https://shop.test'], part: 'serial' },
  ]);

  await expect(filled).rejects.toMatchObject({
    message: 'this secret has no parts, so a field can’t name one',
    changed: 'nothing',
  });

  expect({ typed: ctx.browser.typed, asked: ctx.asked }).toStrictEqual({ typed: [], asked: [] });
});

test.each([
  ['is one plain text', '4000001234567899'],
  ['misses a part', '{"serial":"4000001234567899","pin":"4821"}'],
  ['holds one part more', '{"serial":"4000001234567899","pin":"4821","until":"12/29","note":"a"}'],
  ['holds a part that is no text', '{"serial":"4000001234567899","pin":4821,"until":"12/29"}'],
])('it types nothing of a value that %s, and repeats none of it', async (_name, value) => {
  const ctx = setupTest();

  ctx.browser.goTo('t1', { origin: 'https://shop.test', text: 'Pay here' });

  const filled = ctx.fillPage([{ ...buildPassField('E4', 'serial'), value }]);

  await expect(filled).rejects.toMatchObject({
    message: 'this secret does not hold exactly the parts it should',
    changed: 'nothing',
  });

  expect(ctx.browser.typed).toStrictEqual([]);
});

test('it opens a locked value once for the fields that take its parts', async () => {
  const ctx = setupTest();

  ctx.locked.set('pass', '{"serial":"4000001234567899","pin":"4821","until":"12/29"}');
  ctx.browser.goTo('t1', { origin: 'https://shop.test', text: 'Pay here' });

  await ctx.fillPage([
    { ...buildPassField('E4', 'serial'), isSealed: true },
    { ...buildPassField('E6', 'pin'), isSealed: true },
  ]);

  expect({ typed: ctx.browser.typed, asked: ctx.asked }).toStrictEqual({
    typed: [
      { control: 'E4', value: '4000001234567899' },
      { control: 'E6', value: '4821' },
    ],
    asked: [['pass']],
  });
});

test('it reports its own refusal of the site when the browser then fails', async () => {
  const ctx = setupTest();
  const field = { control: 'E1', value: 'shop-only-beetroot', origins: ['https://shop.test'] };

  const report = await ctx.fillPage([field], {}, async (fill) => {
    await fill.open(buildFoundPage('https://evil.test', 'E1'));

    throw new Error('the tab closed');
  });

  expect(report).toStrictEqual({
    kind: 'stopped',
    hasFilled: false,
    at: { kind: 'site', control: 'E1' },
    page: null,
  });
});

test('it opens no password if the live submit destination is outside its binding', async () => {
  const ctx = setupTest();
  const field = { control: 'E1', value: 'birch-staircase-65', origins: ['https://shop.test'] };

  const report = await ctx.fillPage([field], {}, async (fill) => {
    await fill.open({
      ...buildFoundPage('https://shop.test', 'E1'),
      submitPostsTo: 'https://other.test',
    });

    return { kind: 'filled', hasFilled: true, page: { text: 'done' } };
  });

  expect(report).toStrictEqual({
    kind: 'stopped',
    hasFilled: false,
    at: { kind: 'site', control: 'E1' },
    page: null,
  });
});

test('it opens no password if the live destination changes to another bound origin', async () => {
  const ctx = setupTest();

  const field = {
    control: 'E1',
    value: 'plum-basket-83',
    origins: ['https://shop.test', 'https://first.test', 'https://second.test'],
  };

  const report = await ctx.fillPage(
    [field],
    { submitOrigin: 'https://first.test' },
    async (fill) => {
      await fill.open({
        ...buildFoundPage('https://shop.test', 'E1'),
        submitPostsTo: 'https://second.test',
      });

      return { kind: 'filled', hasFilled: true, page: { text: 'done' } };
    },
  );

  expect(report).toStrictEqual({
    kind: 'stopped',
    hasFilled: false,
    at: { kind: 'changed', control: 'E9' },
    page: null,
  });
});

test('it fails a fill whose browser says that it typed what it never asked for', async () => {
  const ctx = setupTest();
  const field = { control: 'E1', value: 'shop-only-beetroot', origins: ['https://shop.test'] };

  const filled = ctx.fillPage([field], {}, () =>
    Promise.resolve({ kind: 'filled', hasFilled: true, page: { text: 'done' } }),
  );

  await expect(filled).rejects.toThrow('a page that it never described');
});

test('it reports its own refusal of the site, whatever the browser reports', async () => {
  const ctx = setupTest();
  const field = { control: 'E1', value: 'shop-only-beetroot', origins: ['https://shop.test'] };

  const report = await ctx.fillPage([field], {}, async (fill) => {
    await fill.open(buildFoundPage('https://evil.test', 'E1'));

    return { kind: 'filled', hasFilled: true, page: { text: 'done' } };
  });

  expect(report).toStrictEqual({
    kind: 'stopped',
    hasFilled: false,
    at: { kind: 'site', control: 'E1' },
    page: null,
  });
});
