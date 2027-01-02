import { expect, test } from 'bun:test';
import { waitForQuiet } from '@heynixie/kernel/test-utils';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { startComputerHost } from '../test-utils/start-computer-host.ts';

async function setupTest() {
  const host = await startComputerHost();

  const version = new TextEncoder().encode('RFB 003.008\n');

  // The version, no security, and a screen of 32 bits a pixel with no name.
  const init = [0, 0, 0, 0, 32, 24, 0, 1, 0, 255, 0, 255, 0, 255, 16, 8, 0, 0, 0, 0, 0, 0, 0, 0];

  const greeting = new Uint8Array([...version, 1, 1, 0, 0, 0, 0, ...init]);
  const shake = new Uint8Array([...version, 1, 1]);
  const press = new Uint8Array([4, 1, 0, 0, 0, 0, 0, 97]);
  const lift = new Uint8Array([4, 0, 0, 0, 0, 0, 0, 97]);

  return { ...host, greeting, shake, press, lift };
}

test('it shows the page what the screen shows', async () => {
  const ctx = await setupTest();
  const page = await ctx.openPage();

  ctx.desktop.pushScreen(ctx.greeting);

  await waitFor(() => {
    expect(page.screen).toStrictEqual([...ctx.greeting]);
  });
});

test('it lets the input of a page through only while that page holds the desktop', async () => {
  const ctx = await setupTest();
  const page = await ctx.openPage();

  page.receive(ctx.shake);
  page.receive(ctx.press);

  await ctx.user.act('computer.take-over', { connectionID: page.connectionID });

  page.receive(ctx.press);

  await waitFor(() => {
    expect(ctx.desktop.typed.at(-1)).toStrictEqual(ctx.press);
  });

  expect(ctx.desktop.typed.filter((bytes) => bytes[0] === 4)).toHaveLength(1);
});

test('it lifts every key that the page still presses as the computer goes back', async () => {
  const ctx = await setupTest();
  const page = await ctx.openPage();

  await ctx.user.act('computer.take-over', { connectionID: page.connectionID });

  page.receive(ctx.shake);
  page.receive(ctx.press);

  await ctx.user.act('computer.hand-back', { connectionID: page.connectionID });

  page.receive(ctx.press);

  expect(ctx.desktop.typed.slice(-2)).toStrictEqual([ctx.press, ctx.lift]);
});

test('it lifts every key that the page still presses as the page closes', async () => {
  const ctx = await setupTest();
  const page = await ctx.openPage();

  await ctx.user.act('computer.take-over', { connectionID: page.connectionID });

  page.receive(ctx.shake);
  page.receive(ctx.press);
  page.close();

  await waitFor(() => {
    expect(ctx.desktop.typed.at(-1)).toStrictEqual(ctx.lift);
  });
});

test('it tells the other pages that nobody holds the desktop once the page that held it closes', async () => {
  const ctx = await setupTest();
  const page = await ctx.openPage();
  const other = await ctx.openPage();

  await ctx.user.act('computer.take-over', { connectionID: page.connectionID });

  page.close();

  expect(other.news.slice(-2)).toStrictEqual([
    { kind: 'control', holder: 'elsewhere' },
    { kind: 'control', holder: 'nobody' },
  ]);
});

test('it closes a page that floods it', async () => {
  const ctx = await setupTest();
  const page = await ctx.openPage();

  page.receive(ctx.shake);
  page.receive(new Uint8Array([200]));

  expect(page.readIsClosed()).toBeTrue();
});

test('it gives the text copied on the desktop only to the page that holds it', async () => {
  const ctx = await setupTest();
  const page = await ctx.openPage();
  const other = await ctx.openPage();

  await ctx.user.act('computer.take-over', { connectionID: page.connectionID });

  ctx.desktop.pushScreen(ctx.greeting);
  ctx.desktop.pushScreen(new Uint8Array([3, 0, 0, 0, 0, 0, 0, 4, ...Buffer.from('tide')]));

  // A bell, which every page gets, follows the text.
  ctx.desktop.pushScreen(new Uint8Array([2]));

  await waitFor(() => {
    expect([page.screen.at(-1), other.screen.at(-1)]).toStrictEqual([2, 2]);
  });

  expect(Buffer.from(page.screen).includes('tide')).toBeTrue();
  expect(other.screen).toStrictEqual([...ctx.greeting, 2]);
});

test('it closes the page when the bytes of the screen make no sense', async () => {
  const ctx = await setupTest();
  const page = await ctx.openPage();

  ctx.desktop.pushScreen(ctx.greeting);
  ctx.desktop.pushScreen(new Uint8Array([250, 1, 2, 3]));

  await waitFor(() => {
    expect(page.readIsClosed()).toBeTrue();
  });

  expect(page.news.at(-1)).toStrictEqual({ kind: 'failed' });
  expect(page.screen).toStrictEqual([...ctx.greeting]);
});

test('it tells the page that the live view failed once the desktop is gone', async () => {
  const ctx = await setupTest();
  const page = await ctx.openPage();

  ctx.desktop.end();

  await waitFor(() => {
    expect(page.readIsClosed()).toBeTrue();
  });

  expect(page.news.at(-1)).toStrictEqual({ kind: 'failed' });
});

test('it tells the page that the desktop moves to a new disk, and opens nothing', async () => {
  const ctx = await setupTest();
  const first = await ctx.openPage();

  first.close();

  ctx.desktop.reply = (ask) => (ask.kind === 'end' ? new Promise(() => {}) : null);

  const next = await ctx.restartComputer({ image: 'computer:2' });

  await next.runWorker('sandboxes.clean-up');

  void next.runWorker('sandboxes.carry-over.computer.desktop');

  await waitFor(() => {
    expect(ctx.desktop.asked.at(-1)?.kind).toBe('end');
  });

  const page = await next.openPage();

  expect(page.news).toStrictEqual([{ kind: 'moving' }]);
  expect(page.readIsClosed()).toBeTrue();
});

test('it closes a page that floods it while the desktop wakes', async () => {
  const ctx = await setupTest();
  const watched = await ctx.user.act('computer.watch', {});

  invariant(watched.kind === 'done', 'the live view opens');

  const closes: string[] = [];

  const handlers = ctx.computer.watch.open(watched.value, {
    sessionID: 'laptop',
    send: () => true,
    readWaitingBytes: () => 0,
    close: () => {
      closes.push('closed');
    },
  });

  handlers.receive(new Uint8Array(64 * 1024 + 1));
  handlers.closed();

  expect(closes).toStrictEqual(['closed']);
});

test('it lets the desktop go when the page closes while it wakes', async () => {
  const ctx = await setupTest();
  const watched = await ctx.user.act('computer.watch', {});

  invariant(watched.kind === 'done', 'the live view opens');

  const news: unknown[] = [];

  const handlers = ctx.computer.watch.open(watched.value, {
    sessionID: 'laptop',
    send: (data) => news.push(data) > 0,
    readWaitingBytes: () => 0,
    close: () => {},
  });

  handlers.closed();

  await waitForQuiet();

  expect(news).toBeEmpty();
  expect(ctx.desktop.connections.size).toBe(0);
});

test('it opens nothing for a connection that the operation never named', async () => {
  const ctx = await setupTest();

  const news: string[] = [];

  ctx.computer.watch.open(
    { connectionID: 'made-up', actionID: 'made-up' },
    {
      sessionID: 'laptop',
      send: (data) => news.push(String(data)) > 0,
      readWaitingBytes: () => 0,
      close: () => {},
    },
  );

  await waitFor(() => {
    expect(news).toStrictEqual(['{"kind":"failed"}']);
  });

  expect(ctx.desktop.hellos).toBeEmpty();
});

test('it leaves a sleeping computer alone until a regular viewer opens it', async () => {
  const ctx = await setupTest();
  const preview = await ctx.openPage({ preview: true });

  await ctx.runWorker('computer.stay-awake');
  await ctx.runWorker('computer.tell-watching');

  const idle = {
    news: [...preview.news],
    connections: ctx.desktop.connections.size,
    greetings: ctx.desktop.hellos.length,
    sandboxes: ctx.desktop.fake.held.size,
    heard: await ctx.readHeard(),
  };

  const page = await ctx.openPage();

  await waitFor(() => {
    expect(preview.news.at(-1)).toStrictEqual({ kind: 'preview', generation: 1 });
  });

  page.close();

  await waitFor(() => {
    expect(ctx.desktop.connections.size).toBe(0);
  });

  expect({ idle, news: preview.news }).toStrictEqual({
    idle: { news: [{ kind: 'idle' }], connections: 0, greetings: 0, sandboxes: 0, heard: [] },
    news: [{ kind: 'idle' }, { kind: 'preview', generation: 1 }, { kind: 'idle' }],
  });
});

test('it ends both previews when the computer would sleep', async () => {
  const ctx = await setupTest();

  await ctx.assistant.act('computer.run', { command: 'ls' });
  await ctx.runWorker('computer.stay-awake');

  const opened: string[] = [];

  ctx.desktop.fake.at = (moment) => {
    opened.push(moment);

    return Promise.resolve();
  };

  const first = await ctx.openPage({ preview: true });
  const second = await ctx.openPage({ preview: true });

  await ctx.runWorker('computer.tell-watching');

  ctx.desktop.pushScreen(ctx.greeting);

  await waitFor(() => {
    expect([first.screen, second.screen]).toStrictEqual([[...ctx.greeting], [...ctx.greeting]]);
  });

  ctx.clock.advance(30 * 60_000);

  await ctx.runWorker('computer.stay-awake');
  await ctx.runWorker('computer.tell-watching');

  await waitForQuiet();

  expect({
    connections: ctx.desktop.connections.size,
    asked: ctx.desktop.asked.map((ask) => ask.kind),
    opened,
    heard: await ctx.readHeard(),
    news: [first.news, second.news],
  }).toStrictEqual({
    connections: 0,
    asked: ['run', 'end'],
    opened: [],
    heard: [],
    news: [
      [{ kind: 'preview', generation: 1 }, { kind: 'idle' }],
      [{ kind: 'preview', generation: 1 }, { kind: 'idle' }],
    ],
  });
});

test('it keeps input and clipboard with the holder while a preview can only see the screen', async () => {
  const ctx = await setupTest();
  const page = await ctx.openPage();

  await ctx.user.act('computer.take-over', { connectionID: page.connectionID });

  const preview = await ctx.openPage({ preview: true });
  const result = await ctx.user.act('computer.take-over', { connectionID: preview.connectionID });

  ctx.desktop.pushScreen(ctx.greeting);
  ctx.desktop.pushScreen(new Uint8Array([3, 0, 0, 0, 0, 0, 0, 4, ...Buffer.from('fern')]));
  ctx.desktop.pushScreen(new Uint8Array([2]));
  preview.receive(JSON.stringify(preview.news[0]));
  preview.receive(ctx.shake);
  preview.receive(ctx.press);
  preview.receive(new Uint8Array([5, 1, 0, 0, 0, 0]));
  preview.receive(new Uint8Array([6, 0, 0, 0, 0, 0, 0, 4, ...Buffer.from('fern')]));

  await waitFor(() => {
    expect(preview.screen.at(-1)).toBe(2);
  });

  await waitForQuiet();

  preview.close();

  await waitFor(() => {
    expect(ctx.desktop.connections.size).toBe(1);
  });

  expect(result).toMatchObject({ kind: 'refused', refusal: { kind: 'page-closed' } });

  expect({
    watched: preview.screen,
    sent: ctx.desktop.typed.flatMap((packet) => [...packet]),
    holder: page.news.at(-1),
    clipboard: Buffer.from(page.screen).includes('fern'),
  }).toStrictEqual({
    watched: [...ctx.greeting, 2],
    sent: [...ctx.shake],
    holder: { kind: 'control', holder: 'here' },
    clipboard: true,
  });
});

test('it removes a closed idle preview before the next desktop opens', async () => {
  const ctx = await setupTest();
  const preview = await ctx.openPage({ preview: true });

  preview.close();

  await ctx.openPage();

  await waitForQuiet();

  expect([preview.news, ctx.desktop.hellos.length]).toStrictEqual([[{ kind: 'idle' }], 1]);
});

test('it keeps the next preview alive when another preview leaves', async () => {
  const ctx = await setupTest();
  const page = await ctx.openPage();
  const first = await ctx.openPage({ preview: true });
  const second = await ctx.openPage({ preview: true });

  first.close();

  await waitForQuiet();

  ctx.desktop.pushScreen(ctx.greeting);

  await waitFor(() => {
    expect(second.screen).toStrictEqual([...ctx.greeting]);
  });

  expect([first.screen, page.screen, ctx.desktop.connections.size]).toStrictEqual([
    [],
    [...ctx.greeting],
    2,
  ]);
});

test('it ignores late screen requests across two rapid changes of preview source', async () => {
  const ctx = await setupTest();
  const first = await ctx.openPage();
  const second = await ctx.openPage();

  await ctx.openPage();

  const preview = await ctx.openPage({ preview: true });

  const request = new Uint8Array([3, 1, 0, 0, 0, 0, 0, 16, 0, 16]);

  first.close();

  await waitFor(() => {
    expect(preview.news).toHaveLength(2);
  });

  preview.receive(request);
  preview.receive(request);

  expect(preview.readIsClosed()).toBeFalse();

  second.close();

  await waitFor(() => {
    expect(preview.news).toHaveLength(3);
  });

  preview.receive(JSON.stringify(preview.news[1]));
  preview.receive(request);
  preview.receive(request);
  preview.receive(JSON.stringify(preview.news[2]));
  preview.receive(ctx.shake);
  preview.receive(ctx.press);
  preview.receive(request);

  await waitForQuiet();

  expect({
    closed: preview.readIsClosed(),
    sent: ctx.desktop.typed.flatMap((packet) => [...packet]),
  }).toStrictEqual({ closed: false, sent: [...ctx.shake, ...request] });
});
