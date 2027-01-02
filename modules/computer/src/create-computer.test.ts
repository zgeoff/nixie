import { expect, test } from 'bun:test';
import { forgetAndReadTraces, waitForQuiet } from '@heynixie/kernel/test-utils';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { askAbout } from './test-utils/ask-about.ts';
import { askToChange } from './test-utils/ask-to-change.ts';
import { buildControl } from './test-utils/build-control.ts';
import { denyHost } from './test-utils/deny-host.ts';
import type { ComputerHostOptions } from './test-utils/start-computer-host.ts';
import { USER, startComputerHost } from './test-utils/start-computer-host.ts';

async function setupTest(options: ComputerHostOptions = {}) {
  const shop = 'https://tide.example/shop';
  const lamp = 'https://tide.example/lamp';

  const host = await startComputerHost(options);

  host.desktop.web.set(shop, {
    title: 'Shop',
    text: 'Find a \u{E000}E4\u{E001} or \u{E000}E7\u{E001}',
    controls: [
      buildControl({ control: 'E4', role: 'textbox', name: 'Search', value: '' }),
      buildControl({ control: 'E7', role: 'link', name: 'Lamp', address: lamp, isPlainLink: true }),
      buildControl({ control: 'E9', role: 'button', name: 'Buy' }),
    ],
    leadsTo: { E4: lamp, E7: lamp, E9: lamp },
  });

  host.desktop.web.set(lamp, { title: 'Lamp', text: 'A brass lamp' });

  const open = async (url = shop) => {
    const opened = await host.assistant.act('computer.browser-open', { url });

    invariant(opened.kind === 'done', () => `the page did not open: ${JSON.stringify(opened)}`);

    return opened.value;
  };

  return { ...host, shop, lamp, open };
}

test('it opens a page and answers with a view that marks each control', async () => {
  const ctx = await setupTest();

  const opened = await ctx.assistant.act('computer.browser-open', {
    url: 'https://TIDE.example/shop',
  });

  expect(opened).toMatchObject({
    kind: 'done',
    value: {
      tabID: 't1',
      address: ctx.shop,
      title: 'Shop',
      text: 'Find a [E4 textbox "Search"] or [E7 link "Lamp"]',
      part: 1,
      parts: 1,
      isNewDisk: true,
    },
  });
});

test('it navigates to the address behind a link tag', async () => {
  const lamp = 'https://tide.example/lamp';

  const readLinkAddress: NonNullable<ComputerHostOptions['computer']>['readLinkAddress'] = (
    _wired,
    _action,
    linkID,
  ) => {
    const address = linkID === 'L12' ? lamp : null;

    return Promise.resolve(address);
  };

  const ctx = await setupTest({
    computer: { readLinkAddress },
  });

  const view = await ctx.open();

  const opened = await ctx.assistant.act('computer.browser-navigate', {
    tabID: view.tabID,
    linkID: 'L12',
  });

  expect(opened).toMatchObject({
    kind: 'done',
    value: { tabID: view.tabID, address: ctx.lamp, title: 'Lamp' },
  });
});

test('it draws the real address on a card for opening a link tag', async () => {
  const ctx = await setupTest({
    policy: askAbout('computer.fetch'),
    computer: { readLinkAddress: () => Promise.resolve('https://tide.example/lamp') },
  });

  await ctx.assistant.act('computer.browser-open', { linkID: 'L24' });

  const user = ctx.host.capability(USER, ['kernel.questions']);

  const listed = await user.act('kernel.questions', { state: 'open' });

  expect(listed).toMatchObject({
    kind: 'done',
    value: [
      {
        description: {
          kind: 'drawn',
          value: { fields: expect.arrayContaining([{ label: 'Address', value: ctx.lamp }]) },
        },
      },
    ],
  });
});

test('it applies a denied-site rule to the address behind a link tag', async () => {
  const ctx = await setupTest({
    policy: denyHost('reef.example'),
    computer: { readLinkAddress: () => Promise.resolve('https://reef.example/lantern') },
  });

  const opened = await ctx.assistant.act('computer.browser-open', { linkID: 'L24' });

  expect({ opened, asked: ctx.desktop.asked }).toMatchObject({
    opened: { kind: 'denied' },
    asked: [],
  });
});

test('it finds the page of one act still open for the next', async () => {
  const ctx = await setupTest();
  const view = await ctx.open();

  const clicked = await ctx.assistant.act('computer.browser-click', {
    viewID: view.viewID,
    control: 'E7',
  });

  expect(clicked).toMatchObject({
    kind: 'done',
    value: { tabID: 't1', address: ctx.lamp, text: 'A brass lamp' },
  });
});

test('it fills a control and sends its form', async () => {
  const ctx = await setupTest();
  const view = await ctx.open();

  const filled = await ctx.assistant.act('computer.browser-fill', {
    viewID: view.viewID,
    control: 'E4',
    value: 'lamp',
    submit: true,
  });

  expect(filled).toMatchObject({ kind: 'done', value: { address: ctx.lamp } });

  expect(ctx.desktop.asked.at(-1)).toMatchObject({
    kind: 'fill',
    control: 'E4',
    value: 'lamp',
    isSubmitted: true,
  });
});

test('it follows a plain link without asking, and asks before it presses a button', async () => {
  const ctx = await setupTest({ policy: askToChange });
  const view = await ctx.open();

  const act = (control: string) =>
    ctx.assistant.act('computer.browser-click', { viewID: view.viewID, control });

  const pressed = await act('E9');
  const followed = await act('E7');

  expect([pressed.kind, followed.kind]).toStrictEqual(['asked', 'done']);
});

test('it sends no download to a guest that writes before checking the site', async () => {
  const ctx = await setupTest();
  const view = await ctx.open();

  ctx.desktop.isEarlierGuest = true;

  const result = await ctx.assistant.act('computer.browser-download', {
    viewID: view.viewID,
    control: 'E7',
  });

  expect(result).toMatchObject({ kind: 'refused', refusal: { kind: 'failed' } });
  expect(ctx.desktop.asked.map((ask) => ask.kind)).not.toContain('download');
});

test('it downloads from a button and from a link without asking', async () => {
  const ctx = await setupTest({ policy: askToChange });
  const view = await ctx.open();

  const act = (control: string) =>
    ctx.assistant.act('computer.browser-download', { viewID: view.viewID, control });

  const pressed = await act('E9');
  const followed = await act('E7');

  const downloaded = {
    kind: 'done',
    value: { savedTo: 'downloads/tides.csv', bytes: 12 },
  };

  expect([pressed, followed]).toMatchObject([downloaded, downloaded]);
});

test('it hands a file to the guest from the same conversation', async () => {
  const uploads: object[] = [];

  const ctx = await setupTest({
    policy: (_wired, asked) => {
      if (asked.operation === 'computer.browser-upload') {
        uploads.push(asked.impact);
      }

      return Promise.resolve({ kind: 'allow', reason: { text: 'The shop is known', credits: [] } });
    },
  });

  ctx.desktop.files.set('manifest.txt', new TextEncoder().encode('Three lanterns'));

  const copied = await ctx.assistant.act('computer.export-file', { path: 'manifest.txt' });

  invariant(copied.kind === 'done', 'the conversation has the file');

  const view = await ctx.open();

  const uploaded = await ctx.assistant.act('computer.browser-upload', {
    viewID: view.viewID,
    control: 'E9',
    fileIDs: [copied.value.fileID],
  });

  expect({ uploaded, ask: ctx.desktop.asked.at(-1), uploads }).toMatchObject({
    uploaded: { kind: 'done' },
    ask: {
      kind: 'upload',
      control: 'E9',
      files: [{ name: 'manifest.txt', mediaType: 'text/plain', base64: 'VGhyZWUgbGFudGVybnM=' }],
    },
    uploads: expect.arrayContaining([
      expect.objectContaining({
        contacts: [],
        destinations: [{ kind: 'host', id: 'tide.example' }],
      }),
    ]),
  });
});

test('it says on the card of a click which site may get information', async () => {
  const ctx = await setupTest({ policy: askToChange });
  const view = await ctx.open();

  await ctx.assistant.act('computer.browser-click', { viewID: view.viewID, control: 'E9' });

  const user = ctx.host.capability(USER, ['kernel.questions']);

  const listed = await user.act('kernel.questions', { state: 'open' });

  expect(listed).toMatchObject({
    kind: 'done',
    value: [
      {
        description: {
          kind: 'drawn',
          value: {
            sentence: 'Click a control that may send information to tide.example.',
            fields: [{ label: 'Target', value: 'Control E9 in tab t1' }],
          },
        },
      },
    ],
  });
});

test('it refuses an act on a page that the tab has left', async () => {
  const ctx = await setupTest();
  const view = await ctx.open();

  await ctx.assistant.act('computer.browser-navigate', { tabID: 't1', url: ctx.lamp });

  const clicked = await ctx.assistant.act('computer.browser-click', {
    viewID: view.viewID,
    control: 'E9',
  });

  expect(clicked).toMatchObject({ kind: 'refused', refusal: { kind: 'page-changed' } });
});

test('it refuses an act on a tab of a browser that has restarted since', async () => {
  const ctx = await setupTest();
  const view = await ctx.open();

  ctx.desktop.end();

  await ctx.open(ctx.lamp);

  const clicked = await ctx.assistant.act('computer.browser-click', {
    viewID: view.viewID,
    control: 'E9',
  });

  expect(clicked).toMatchObject({ kind: 'refused', refusal: { kind: 'tab-closed' } });
});

test('it never gives a tab the name of an earlier one', async () => {
  const ctx = await setupTest();
  const first = await ctx.open();

  ctx.desktop.end();

  const second = await ctx.open();

  expect([first.tabID, second.tabID]).toStrictEqual(['t1', 't2']);
});

test('it names tabs from t1 again once nixie restarted', async () => {
  const ctx = await setupTest();

  await ctx.open();

  ctx.desktop.end();

  const next = await ctx.restartComputer();
  const opened = await next.assistant.act('computer.browser-open', { url: ctx.shop });

  expect(opened).toMatchObject({ kind: 'done', value: { tabID: 't1' } });
});

test('it gives the status that a site answered with', async () => {
  const ctx = await setupTest();

  ctx.desktop.web.set(ctx.lamp, { status: 404, title: 'Not here' });

  const view = await ctx.open(ctx.lamp);

  expect(view).toMatchObject({ status: 404, title: 'Not here' });
});

test('it returns no words of the page from a scroll, and saves its picture', async () => {
  const ctx = await setupTest();
  const view = await ctx.open();

  const scrolled = await ctx.assistant.act('computer.browser-scroll', {
    tabID: view.tabID,
    to: 'down',
  });

  expect(scrolled).toMatchObject({ kind: 'done', value: { viewID: expect.any(String) } });
  expect(JSON.stringify(scrolled)).not.toContain('Find a');
});

test('it says that the computer ran out of memory, and that its files are kept', async () => {
  const ctx = await setupTest();
  const view = await ctx.open();

  ctx.desktop.reply = () => ({
    kind: 'stopped',
    reason: 'out-of-memory',
    mayHaveActed: true,
    front: null,
  });

  const read = await ctx.assistant.act('computer.browser-reload', { tabID: view.tabID });

  expect(read).toMatchObject({
    kind: 'refused',
    refusal: { kind: 'out-of-memory', message: expect.stringContaining('files') },
  });
});

test('it keeps a page of a denied site from the assistant, whoever opened it', async () => {
  const ctx = await setupTest({ policy: denyHost('reef.example') });
  const view = await ctx.open();

  ctx.desktop.web.set('https://reef.example/', { text: 'kept from the assistant' });

  const tab = ctx.desktop.tabs.get('t1');

  invariant(tab !== undefined, 'the page is open');

  tab.address = 'https://reef.example/';

  const read = await ctx.assistant.act('computer.browser-read', { tabID: view.tabID });

  expect(read).toMatchObject({
    kind: 'refused',
    refusal: { kind: 'site-denied', message: expect.stringContaining('you blocked reef.example') },
  });

  expect(JSON.stringify(read)).not.toContain('kept from');
});

test.each([
  ['as it is', 'https://tide.example/?key=marlow-secret'],
  ['in other letters', 'https://MARLOW-SECRET.example/'],
  ['escaped', 'https://tide.example/%6Darlow-secret'],
])('it refuses an address that holds a secret, %s', async (_case, url) => {
  const ctx = await setupTest({
    computer: {
      scanText: (text) =>
        decodeURIComponent(text).includes('marlow-secret') ? { rule: 'kept' } : null,
    },
  });

  const opened = await ctx.assistant.act('computer.browser-open', { url });

  expect(opened).toMatchObject({ kind: 'refused', refusal: { kind: 'holds-secret' } });
  expect(ctx.desktop.asked).toBeEmpty();
});

test('it opens a URL with an invented key-shaped query value', async () => {
  const ctx = await setupTest();

  const fixture = ['w9Ls3q', 'B4fN7z'].join('');
  const url = `https://tide.example/shop?token=${fixture}`;

  ctx.desktop.web.set(url, { title: 'Shop' });

  const opened = await ctx.assistant.act('computer.browser-open', { url });

  expect(opened).toMatchObject({ kind: 'done', value: { address: url, title: 'Shop' } });
});

test('it fills a password box and refuses to type a stored secret', async () => {
  const ctx = await setupTest({
    computer: { scanText: (text) => (text === 'marlow-secret' ? { rule: 'kept' } : null) },
  });

  ctx.desktop.web.set(ctx.shop, {
    controls: [
      buildControl({ control: 'E1', role: 'textbox', name: 'Search' }),
      buildControl({ control: 'E2', role: 'textbox', name: 'Password', takesPassword: true }),
    ],
  });

  const view = await ctx.open();

  const fill = (control: string, value: string) =>
    ctx.assistant.act('computer.browser-fill', { viewID: view.viewID, control, value });

  const secret = await fill('E1', 'marlow-secret');
  const password = await fill('E2', 'tide');

  expect([secret, password]).toMatchObject([
    { kind: 'refused', refusal: { kind: 'holds-secret' } },
    { kind: 'done', value: { address: ctx.shop } },
  ]);
});

test('it takes no picture and no click of a page that holds a card, and still reads it', async () => {
  const held = new Set<string | null>();

  const findHeld = (page: string | null) => (held.has(page) ? 'The page holds a card.' : null);

  const ctx = await setupTest({
    computer: {
      pageChecks: {
        findRequestRefusal: () => null,
        findTabRefusal: findHeld,
        findPictureRefusal: findHeld,
      },
    },
  });

  const view = await ctx.open();

  held.add('t1.1');

  const clicked = await ctx.assistant.act('computer.browser-click', {
    viewID: view.viewID,
    control: 'E9',
  });

  const pictured = await ctx.assistant.act('computer.browser-screenshot', { tabID: 't1' });
  const read = await ctx.assistant.act('computer.browser-read', { tabID: 't1' });

  expect([clicked, pictured, read]).toMatchObject([
    { kind: 'refused', refusal: { kind: 'page-held' } },
    { kind: 'refused', refusal: { kind: 'page-held' } },
    { kind: 'done', value: { title: 'Shop' } },
  ]);

  expect(ctx.desktop.asked.at(-1)).toStrictEqual({ kind: 'read', tab: 't1', withPicture: false });
});

test('it asks the page checks before a request leaves a page', async () => {
  const ctx = await setupTest({
    computer: {
      pageChecks: {
        findRequestRefusal: (request) => (request.url.includes('reef') ? 'it holds a card' : null),
        findTabRefusal: () => null,
        findPictureRefusal: () => null,
      },
    },
  });

  const answers: unknown[] = [];

  ctx.desktop.reply = async () => {
    const answer = await ctx.desktop.question({
      kind: 'check-request',
      url: 'https://reef.example/',
      text: '',
    });

    answers.push(answer);

    return null;
  };

  await ctx.open();

  expect(answers).toStrictEqual([{ kind: 'check-request', refusal: 'it holds a card' }]);
});

test('it gives each part of a long page as it was saved', async () => {
  const ctx = await setupTest();

  const line = `${'tide '.repeat(40)}\n`;

  ctx.desktop.web.set(ctx.shop, { text: `${line.repeat(150)}the last words` });

  const view = await ctx.open();

  ctx.desktop.web.set(ctx.shop, { text: 'the page changed' });

  const last = await ctx.assistant.act('computer.browser-read', {
    viewID: view.viewID,
    part: view.parts,
  });

  expect(view.parts).toBe(2);

  expect(last).toMatchObject({
    kind: 'done',
    value: { viewID: view.viewID, part: 2, text: expect.stringContaining('the last words') },
  });
});

test('it tells the caller of a silent desktop that no answer came', async () => {
  const ctx = await setupTest();
  const view = await ctx.open();

  ctx.desktop.reply = (ask) => (ask.kind === 'click' ? new Promise(() => {}) : null);

  const clicked = ctx.assistant.act('computer.browser-click', {
    viewID: view.viewID,
    control: 'E9',
  });

  await waitFor(() => {
    expect(ctx.desktop.asked.at(-1)?.kind).toBe('click');
  });

  // The act has a minute, and the kernel gives it five seconds more to return.
  ctx.clock.advance(60_000);

  await waitFor(() => {
    expect(ctx.desktop.gaveUp).toHaveLength(1);
  });

  await waitForQuiet();

  ctx.clock.advance(5000);

  const answered = await clicked;

  expect(answered).toMatchObject({
    kind: 'sent',
    outcome: { kind: 'failed', mayHaveGone: true },
  });
});

test('it keeps the open page when a thread is forgotten', async () => {
  const ctx = await setupTest();
  const view = await ctx.open();

  const user = ctx.host.capability(USER, ['kernel.forget']);

  await user.act('kernel.forget', { subject: { type: 'threads.thread', id: 'conversation' } });

  const clicked = await ctx.elsewhere.act('computer.browser-click', {
    viewID: view.viewID,
    control: 'E9',
  });

  expect(clicked.kind).toBe('done');
});

test('it forgets the words and the picture of a page with its view', async () => {
  const ctx = await setupTest();

  ctx.desktop.web.set(ctx.shop, { title: 'an odd brass lantern', text: 'nothing' });

  const view = await ctx.open();

  const user = ctx.host.capability(USER, ['kernel.forget']);

  const traces = await forgetAndReadTraces(ctx, {
    words: 'an odd brass lantern',
    forget: () =>
      user.act('kernel.forget', { subject: { type: 'computer.view', id: view.viewID } }),
  });

  expect(traces.after).toStrictEqual(['log: kernel.action-settled']);
});

test('it removes the private screenshot of a forgotten browser view', async () => {
  const ctx = await setupTest();
  const view = await ctx.open();
  const shot = await ctx.assistant.act('computer.browser-screenshot', { tabID: view.tabID });

  invariant(shot.kind === 'done' && shot.value.picture !== undefined, 'the view has a screenshot');

  const user = ctx.host.capability(USER, ['kernel.forget', 'files.open']);
  const input = { file: shot.value.picture };

  const before = await user.actByName('files.open', input);

  const forgotten = await user.act('kernel.forget', {
    subject: { type: 'computer.view', id: shot.value.viewID },
  });

  const after = await user.actByName('files.open', input);

  expect([before.kind, forgotten.kind, after.kind]).toStrictEqual(['done', 'done', 'refused']);
});

test('it closes a tab', async () => {
  const ctx = await setupTest();
  const view = await ctx.open();
  const closed = await ctx.assistant.act('computer.browser-close', { tabID: view.tabID });
  const read = await ctx.assistant.act('computer.browser-read', { tabID: view.tabID });

  expect(closed.kind).toBe('done');
  expect(read).toMatchObject({ kind: 'refused', refusal: { kind: 'tab-closed' } });
});

test('it asks about the site of the frame that holds the control, beside the page', async () => {
  const ctx = await setupTest({ policy: denyHost('ads.example') });

  ctx.desktop.web.set(ctx.shop, {
    controls: [buildControl({ control: 'E1', name: 'Win', frame: 'https://ads.example/banner' })],
  });

  const view = await ctx.open();

  const pressed = await ctx.assistant.act('computer.browser-click', {
    viewID: view.viewID,
    control: 'E1',
  });

  expect(pressed.kind).toBe('denied');
});

test('it acts on a control only as the view showed it, with its frame and its page', async () => {
  const ctx = await setupTest();
  const view = await ctx.open();

  await ctx.assistant.act('computer.browser-click', { viewID: view.viewID, control: 'E7' });

  expect(ctx.desktop.asked.at(-1)).toMatchObject({
    kind: 'click',
    expect: {
      role: 'link',
      name: 'Lamp',
      address: ctx.lamp,
      isPlainLink: true,
      frame: 'https://tide.example/',
      pageAddress: ctx.shop,
    },
  });
});

test('it says that a control is gone from the newest view, and pictures no other part', async () => {
  const ctx = await setupTest({ policy: askAbout('computer.browser-screenshot') });
  const view = await ctx.open();

  await ctx.assistant.act('computer.browser-screenshot', { tabID: view.tabID, control: 'E9' });
  await ctx.assistant.act('computer.browser-click', { viewID: view.viewID, control: 'E7' });
  await ctx.approve();

  await waitForQuiet();

  expect(ctx.desktop.asked.map((ask) => ask.kind)).toStrictEqual(['open', 'click']);
});

test('it contacts no site for an act that names none', async () => {
  const contacts: unknown[] = [];

  const ctx = await setupTest({
    policy: (_wired, input) => {
      contacts.push(input.impact.contacts);

      return Promise.resolve({ kind: 'allow', reason: { text: 'allowed', credits: [] } });
    },
  });

  const view = await ctx.open();

  await ctx.assistant.act('computer.browser-close', { tabID: view.tabID });

  expect(contacts.at(-1)).toStrictEqual([]);
});
