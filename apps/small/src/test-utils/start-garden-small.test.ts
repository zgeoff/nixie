import { expect, onTestFinished, test } from 'bun:test';
import { waitFor } from '@zgeoff/testing';
import { startGardenSmall } from './start-garden-small.ts';

async function setupTest() {
  const garden = await startGardenSmall(() => ({
    body: '<p>north bed</p>',
    mediaType: 'text/html',
  }));

  onTestFinished(() => garden.dispose());

  return {
    ...garden,

    // Opens a connection as a script does, and keeps what comes back.
    connect: (token: string) => {
      const socket = new WebSocket(
        `${garden.origin.replace('http:', 'ws:')}/rpc/connect/garden.watch?input=${encodeURIComponent('{"bed":"north"}')}`,
        { headers: { authorization: `Bearer ${token}` } },
      );

      const heard: string[] = [];
      const codes: number[] = [];

      socket.binaryType = 'arraybuffer';

      socket.addEventListener('message', (event) => {
        if (typeof event.data === 'string') {
          heard.push(event.data);
        }
      });

      socket.addEventListener('close', (event) => {
        codes.push(event.code);
      });

      return { socket, heard, codes };
    },
  };
}

test('it opens a connection for a screen, with the result of its operation first', async () => {
  const ctx = await setupTest();
  const screen = await ctx.signIn('screen');

  const connection = ctx.connect(screen.token);

  await waitFor(() => {
    expect(connection.heard).toHaveLength(1);
  });

  connection.socket.send('a robin');

  await waitFor(() => {
    expect(connection.heard).toHaveLength(2);
  });

  const [opening = '', second] = connection.heard;
  const first: unknown = JSON.parse(opening);

  expect({ first, second }).toStrictEqual({
    first: { kind: 'done', actionID: expect.any(String), value: { bed: 'north' }, sources: [] },
    second: 'heard a robin',
  });
});

test('it closes the connection of a screen that is signed out with 4401, and no other', async () => {
  const ctx = await setupTest();
  const screen = await ctx.signIn('screen');
  const other = await ctx.signIn('screen');

  const connection = ctx.connect(screen.token);
  const kept = ctx.connect(other.token);

  await waitFor(() => {
    expect([connection.heard.length, kept.heard.length]).toStrictEqual([1, 1]);
  });

  await ctx.revoke(screen.sessionID);

  await waitFor(() => {
    expect(connection.codes).toStrictEqual([4401]);
  });

  expect({ kept: kept.codes, watching: ctx.watching }).toStrictEqual({
    kept: [],
    watching: { opened: 2, closed: 1, tickets: 0 },
  });
});

test('it cuts off a client that falls behind with 4408', async () => {
  const ctx = await setupTest();
  const screen = await ctx.signIn('screen');

  const connection = ctx.connect(screen.token);

  await waitFor(() => {
    expect(connection.heard).toHaveLength(1);
  });

  connection.socket.send('flood');

  await waitFor(() => {
    expect(connection.codes).toStrictEqual([4408]);
  });

  expect(ctx.watching.closed).toBe(1);
});

test('it serves the page of a ticket once, to anyone who holds it', async () => {
  const ctx = await setupTest();
  const screen = await ctx.signIn('screen');
  const ticket = await screen.openPage();
  const first = await fetch(`${ctx.origin}/rpc/pages/garden/${ticket}`);
  const second = await fetch(`${ctx.origin}/rpc/pages/garden/${ticket}`);
  const body = await first.text();

  expect([first.status, body, second.status]).toStrictEqual([200, '<p>north bed</p>', 404]);
});

test('it stops serving a page when the browser that opened it locks', async () => {
  const ctx = await setupTest();
  const app = await ctx.signIn('app');

  await app.lockAfterMinute();

  ctx.clock.advance(30_000);

  const early = await app.openPage();
  const late = await app.openPage();
  const before = await fetch(`${ctx.origin}/rpc/pages/garden/${early}`);

  // the ticket itself has half a minute to go
  ctx.clock.advance(30_000);

  const after = await fetch(`${ctx.origin}/rpc/pages/garden/${late}`);

  expect([before.status, after.status]).toStrictEqual([200, 404]);
});

test('it stops serving the page of a ticket once its session is signed out', async () => {
  const ctx = await setupTest();
  const screen = await ctx.signIn('screen');
  const ticket = await screen.openPage();

  await ctx.revoke(screen.sessionID);

  const response = await fetch(`${ctx.origin}/rpc/pages/garden/${ticket}`);
  const body = await response.text();

  expect([response.status, body]).toStrictEqual([404, 'not found']);
});
