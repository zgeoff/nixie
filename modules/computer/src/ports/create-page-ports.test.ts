import { expect, test } from 'bun:test';
import type { OpenedFill } from '@heynixie/secrets';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { startComputerHost } from '../test-utils/start-computer-host.ts';

async function setupTest() {
  const host = await startComputerHost();

  host.desktop.web.set('https://tide.example/join?from=home', {
    title: 'Join',
    fields: [
      {
        control: 'E5',
        role: 'new-password',
        origin: 'https://tide.example',
        depth: 0,
        postsTo: null,
        form: 0,
        skipped: null,
      },
    ],
  });

  const opened = await host.assistant.act('computer.browser-open', {
    url: 'https://tide.example/join?from=home',
  });

  invariant(opened.kind === 'done', 'the page opens');

  const readView = () =>
    host.host.readPorts((wired) => host.computer.readView(wired, opened.value.viewID));

  const view = await readView();

  invariant(view !== null, 'the view is kept');

  const fill: OpenedFill = {
    tab: view.tab,
    values: [{ control: 'E4', value: 'marlow' }],
    fields: ['E5'],
    expect: [],
    submit: 'E9',
    signal: new AbortController().signal,
    open: () =>
      Promise.resolve({ kind: 'opened', values: [{ control: 'E5', value: 'a made-up word' }] }),
  };

  const askToOpen = () =>
    host.desktop.question({
      kind: 'open-fill',
      ask: 1,
      origin: 'https://tide.example',
      controls: [{ control: 'E5', origin: 'https://tide.example', depth: 0 }],
    });

  return { ...host, viewID: opened.value.viewID, readView, view, fill, askToOpen };
}

test('it reads the view of a page for a fill, with the fields that the guest picked', async () => {
  const ctx = await setupTest();

  expect(ctx.view).toStrictEqual({
    tab: 't1.1',
    guest: 'guest-1',
    opening: {
      actionIDs: [expect.any(String)],
      facts: { nixie: expect.any(String), clearingIDs: [], origins: [] },
    },
    origin: 'https://tide.example',
    host: 'tide.example',
    desktop: { type: 'computer.desktop', id: expect.any(String) },
    picture: { type: 'files.file', id: expect.any(String) },
    controls: [],
    fields: [
      {
        control: 'E5',
        role: 'new-password',
        origin: 'https://tide.example',
        depth: 0,
        postsTo: null,
        form: 0,
        skipped: null,
      },
    ],
    total: null,
  });
});

test('it types a secret that nixie gives once the fields are found', async () => {
  const ctx = await setupTest();

  const answers: unknown[] = [];

  ctx.desktop.reply = async () => {
    const answer = await ctx.askToOpen();

    answers.push(answer);

    return {
      kind: 'typed-secrets',
      hasFilled: true,
      stoppedAt: null,
      text: 'Welcome',
    };
  };

  const report = await ctx.computer.fillPage(ctx.fill, ctx.view);

  expect(answers).toStrictEqual([
    { kind: 'open-fill', values: [{ control: 'E5', value: 'a made-up word' }] },
  ]);

  expect(report).toStrictEqual({ kind: 'filled', hasFilled: true, page: { text: 'Welcome' } });
});

test('it stays connected after a fill until the tab leaves the page', async () => {
  const ctx = await setupTest();

  const lefts: Promise<void>[] = [];

  ctx.desktop.reply = async () => {
    await ctx.askToOpen();

    return { kind: 'typed-secrets', hasFilled: true, stoppedAt: null, text: null };
  };

  await ctx.computer.fillPage(
    {
      ...ctx.fill,
      open: (page) => {
        lefts.push(page.left);

        return Promise.resolve({ kind: 'opened', values: [] });
      },
    },
    ctx.view,
  );

  const during = ctx.desktop.connections.size;

  ctx.desktop.say({ kind: 'fill-news', tab: 't1', page: 1, news: 'left' });

  await Promise.all(lefts);

  await waitFor(() => {
    expect(ctx.desktop.connections.size).toBe(0);
  });

  expect([during, lefts.length]).toStrictEqual([1, 1]);
});

test('it reports why the secrets were not opened, and gives the guest none', async () => {
  const ctx = await setupTest();

  const answers: unknown[] = [];

  ctx.desktop.reply = async () => {
    const answer = await ctx.askToOpen();

    answers.push(answer);

    return {
      kind: 'typed-secrets',
      hasFilled: false,
      stoppedAt: { kind: 'changed' },
      text: null,
    };
  };

  const report = await ctx.computer.fillPage(
    { ...ctx.fill, open: () => Promise.resolve({ kind: 'stopped', at: { kind: 'site' } }) },
    ctx.view,
  );

  expect(answers).toStrictEqual([{ kind: 'open-fill', values: null }]);

  expect(report).toStrictEqual({
    kind: 'stopped',
    hasFilled: false,
    at: { kind: 'site' },
    page: null,
  });

  expect(ctx.desktop.connections.size).toBe(0);
});

test('it types into no page of another guest', async () => {
  const ctx = await setupTest();

  ctx.desktop.end();

  const typed = ctx.computer.fillPage(ctx.fill, ctx.view);

  await expect(typed).rejects.toThrow('the page is closed');

  expect(ctx.desktop.asked.map((ask) => ask.kind)).toStrictEqual(['open']);
});

test.each([true, false])(
  'it strips address secrets and asks for a receipt only from a guest that reads it, earlier guest %s',
  async (earlier) => {
    const ctx = await setupTest();

    ctx.desktop.isEarlierGuest = earlier;

    ctx.desktop.reply = () => ({
      kind: 'landing',
      origin: 'https://tide.example',
      address: 'https://tide.example/welcome?password=a#b',
      hasMoved: true,
      hasPasswordField: false,
      hasCardField: false,
      bankCheck: 'none',
    });

    const landing = await ctx.computer.readLanding(ctx.view, {
      paymentOrigins: [],
      receiptOrigin: ctx.view.origin,
      signal: new AbortController().signal,
    });

    const ask = ctx.desktop.asked.at(-1);

    expect(ask?.kind === 'read-landing' && 'receiptOrigin' in ask).toBe(!earlier);
    expect(landing).toMatchObject({ address: 'https://tide.example/welcome', hasMoved: true });
  },
);

test('it gives a page as one file', async () => {
  const ctx = await setupTest();

  ctx.desktop.reply = () => ({ kind: 'file', base64: new TextEncoder().encode('<p>').toBase64() });

  const copy = await ctx.computer.readPageCopy(ctx.view, new AbortController().signal);

  expect(new TextDecoder().decode(copy)).toBe('<p>');
});

test('it says that the assistant uses the desktop while an act runs, and a moment after', async () => {
  const ctx = await setupTest();

  const after = ctx.computer.readIsActing();

  ctx.clock.advance(5000);

  expect([after, ctx.computer.readIsActing()]).toStrictEqual([true, false]);
});

test('it says that the assistant uses the desktop while a fill waits for its landing', async () => {
  const ctx = await setupTest();

  const landing = Promise.withResolvers<null>();

  ctx.clock.advance(5000);

  ctx.desktop.reply = (ask) => (ask.kind === 'read-landing' ? landing.promise : null);

  const before = ctx.computer.readIsActing();

  const reading = ctx.computer.readLanding(ctx.view, {
    paymentOrigins: [],
    signal: new AbortController().signal,
  });

  const during = ctx.computer.readIsActing();

  landing.resolve(null);

  await Promise.allSettled([reading]);

  expect([before, during]).toStrictEqual([false, true]);
});
