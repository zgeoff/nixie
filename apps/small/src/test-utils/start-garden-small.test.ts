import { expect, onTestFinished, test } from 'bun:test';
import { buildNixieClient, clientHeaderName } from '@heynixie/contract';
import { waitFor } from '@zgeoff/testing';
import { startGardenSmall } from './start-garden-small.ts';

interface GardenReturn {
  readonly state: string;
  readonly iss: string;
}

async function setupTest() {
  const garden = await startGardenSmall(() => ({
    body: '<p>north bed</p>',
    mediaType: 'text/html',
  }));

  onTestFinished(() => garden.dispose());

  return {
    ...garden,

    // Comes back from the garden service as a page does, on the session of the token.
    finish: async (token: string, given: GardenReturn) => {
      const query = new URLSearchParams({ ...given, code: 'code-foxglove' });

      const back = await fetch(`${garden.origin}/sign-in/return?${query.toString()}`, {
        redirect: 'manual',
      });

      const fragment = new URLSearchParams(back.headers.get('location')?.split('#')[1]);

      const client = buildNixieClient({
        baseURL: garden.origin,
        fetch: (url, init) => fetch(url, init),
        headers: { [clientHeaderName]: 'test', authorization: `Bearer ${token}` },
      });

      return client.session.finishSignIn({
        state: fragment.get('state') ?? '',
        code: fragment.get('code'),
        error: fragment.get('error'),
        issuer: fragment.get('iss'),
      });
    },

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

test('it answers that nothing can be locked, because it leaves the vault out', async () => {
  const ctx = await setupTest();
  const tablet = await ctx.signIn('app');

  const client = buildNixieClient({
    baseURL: ctx.origin,
    fetch: (url, init) => fetch(url, init),
    headers: { [clientHeaderName]: 'test', authorization: `Bearer ${tablet.token}` },
  });

  const locks = await client.session.readLock({});

  expect(locks).toBeNull();
});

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

test('it takes the return of a sign-in from the screen that started it, and from no other session', async () => {
  const ctx = await setupTest();
  const screen = await ctx.signIn('screen');
  const other = await ctx.signIn('app');
  const state = await screen.connect();

  const given = { state, iss: 'https://accounts.garden.test' };

  const elsewhere = await ctx.finish(other.token, given);

  const askedBefore = ctx.asked.length;

  const finished = await ctx.finish(screen.token, given);

  expect({
    elsewhere,
    askedBefore,
    finished,
    codes: ctx.asked.map(([path, form]) => [path, form.get('code')]),
    signIns: ctx.signIns,
  }).toStrictEqual({
    elsewhere: { kind: 'refused', reason: 'other-session' },
    askedBefore: 0,
    finished: { kind: 'finished', to: '/garden' },
    codes: [['/token', 'code-foxglove']],
    signIns: { kept: 1, failed: [] },
  });
});

test('it logs no code of a return, finished or refused', async () => {
  const ctx = await setupTest();
  const screen = await ctx.signIn('screen');
  const kept = await screen.connect();

  await ctx.finish(screen.token, { state: kept, iss: 'https://accounts.garden.test' });

  const wrong = await screen.connect();

  const refused = await ctx.finish(screen.token, {
    state: wrong,
    iss: 'https://elsewhere.garden.test',
  });

  expect(refused).toStrictEqual({ kind: 'refused', reason: 'wrong-issuer' });
  expect(ctx.lines.join('\n')).not.toContain('code-foxglove');
});
