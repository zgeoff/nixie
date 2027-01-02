import { expect, test } from 'bun:test';
import { waitFor } from '@zgeoff/testing';
import { createFakeClock } from '@zgeoff/testing/clock';
import { createHTTPTransport } from '../create-http-transport.ts';
import { createLiveFeeds } from '../live/create-live-feeds.ts';
import { buildEmptyFiles } from '../test-utils/build-empty-files.ts';
import { createCapabilityStandIn } from '../test-utils/create-capability-stand-in.ts';
import { createSessionStandIn } from '../test-utils/create-session-stand-in.ts';
import type {
  ConnectionSocket,
  HTTPTransportOptions,
  LiveConnection,
  SocketEvents,
} from '../types.ts';

function setupTest(options: Partial<Pick<HTTPTransportOptions, 'origin'>> = {}) {
  const clock = createFakeClock({ startMs: 1000 });
  const sessions = createSessionStandIn();
  const lines: Readonly<Record<string, unknown>>[] = [];

  // Runs as the operation does, before it answers.
  const running: { onRun: () => void } = { onRun: () => {} };

  const you = createCapabilityStandIn({
    'beds.watch': {
      listing: { description: 'Watches a bed.', input: {}, output: {}, refusal: null },
      run: (input) => {
        running.onRun();

        return { kind: 'done', actionID: 'action-1', value: input };
      },
    },
    'beds.hum': {
      listing: { description: 'Hums to a bed.', input: {}, output: {}, refusal: null },
      run: (input) => {
        running.onRun();

        return { kind: 'done', actionID: 'action-3', value: input };
      },
    },
    'beds.dig': {
      listing: { description: 'Digs a bed.', input: {}, output: {}, refusal: null },
      run: () => ({ kind: 'failed', actionID: 'action-2', reason: 'the ground is frozen' }),
    },
  });

  // What the feature saw, and the socket it holds.
  const feature: { opened: unknown[]; received: unknown[]; closed: number } = {
    opened: [],
    received: [],
    closed: 0,
  };

  const held: { socket: ConnectionSocket | null } = { socket: null };

  const openWatch: LiveConnection['open'] = (value, socket) => {
    feature.opened.push(value);

    held.socket = socket;

    return {
      receive: (data) => {
        feature.received.push(data);
      },
      closed: () => {
        feature.closed += 1;
      },
    };
  };

  // What the feature runs as a bed's connection opens.
  const watch: { open: LiveConnection['open'] } = { open: openWatch };

  const transport = createHTTPTransport({
    openCapability: sessions.openOver(you),
    listOffered: () => Promise.resolve(you.listOffered()),
    live: createLiveFeeds({ clock, ids: { uuid: () => 'feed-1' }, log: () => {} }),
    signIn: sessions,
    readHeadSeq: you.readHeadSeq,
    readCurrentPreviews: () => Promise.resolve([]),
    clock,
    sessionRecheckMs: 45_000,
    files: buildEmptyFiles(),
    finishSignIn: () => Promise.resolve({ kind: 'refused', reason: 'not-found' }),
    connections: [
      {
        operation: 'beds.watch',
        maxWaitingBytes: 200,
        open: (value, socket) => watch.open(value, socket),
      },
      { operation: 'beds.dig', open: openWatch },
      { operation: 'beds.hum', staysWhenLocked: true, open: openWatch },
    ],
    framePages: [],
    origin: options.origin ?? null,
    log: (event, fields) => {
      lines.push({ event, ...fields });
    },
  });

  const signedIn = sessions.signIn();

  // One client, as the listener sees it.
  const connect = async (path: string, headers: Readonly<Record<string, string>>) => {
    const client: { sent: unknown[]; codes: number[]; pings: number; waitingBytes: number } = {
      sent: [],
      codes: [],
      pings: 0,
      waitingBytes: 0,
    };

    const accepted: { events: SocketEvents | null } = { events: null };

    const response = await transport.answerConnection(
      new Request(`http://nixie.test/rpc/connect/${path}`, { headers }),
      (events) => {
        accepted.events = events;

        events.opened({
          send: (data) => {
            const message: unknown = typeof data === 'string' ? JSON.parse(data) : data;

            client.sent.push(message);
          },
          readWaitingBytes: () => client.waitingBytes,
          ping: () => {
            client.pings += 1;
          },
          close: (code) => {
            client.codes.push(code);
            events.closed();
          },
        });

        return true;
      },
    );

    return { client, events: accepted.events, status: response?.status ?? null };
  };

  return {
    clock,
    sessions,
    signedIn,
    running,
    watch,
    feature,
    held,
    lines,
    transport,
    acts: you.acts,
    connect,
    open: (path = 'beds.watch?input={"bed":"north"}') =>
      connect(path, {
        cookie: `nixie_session=${signedIn.token}`,
        origin: options.origin ?? 'http://nixie.test',
      }),

    // Moves the clock once the connection waits on it again.
    advance: async (durationMs: number) => {
      await waitFor(() => {
        expect(clock.countPending()).toBeGreaterThan(0);
      });

      clock.advance(durationMs);
    },
  };
}

test('it runs the operation as the session, sends its result first, and hands the feature its value', async () => {
  const ctx = setupTest();

  const connection = await ctx.open();

  const isSent = ctx.held.socket?.send(new Uint8Array([1]));

  connection.events?.received('water');

  expect({
    ...connection,
    events: null,
    isSent,
    feature: ctx.feature,
    sessionID: ctx.held.socket?.sessionID,
    acts: ctx.acts.length,
  }).toStrictEqual({
    client: {
      sent: [{ kind: 'done', actionID: 'action-1', value: { bed: 'north' } }, new Uint8Array([1])],
      codes: [],
      pings: 0,
      waitingBytes: 0,
    },
    events: null,
    status: null,
    isSent: true,
    feature: { opened: [{ bed: 'north' }], received: ['water'], closed: 0 },
    sessionID: ctx.signedIn.sessionID,
    acts: 1,
  });
});

test.each([
  ['a cookie with no origin', { cookie: 'nixie_session=token-1' }, 403],
  [
    'a cookie from a page of another site',
    { cookie: 'nixie_session=token-1', origin: 'http://weeds.test' },
    403,
  ],
  [
    'a cookie from another port of the same host',
    { cookie: 'nixie_session=token-1', origin: 'http://nixie.test:8080' },
    403,
  ],
  ['a cookie from a sandboxed frame', { cookie: 'nixie_session=token-1', origin: 'null' }, 403],
  ['no session', { origin: 'http://nixie.test' }, 401],
  [
    'the token of an ended session',
    { cookie: 'nixie_session=token-9', origin: 'http://nixie.test' },
    401,
  ],
  ['the token of a reader', { authorization: 'Bearer reader-token' }, 403],
])('it opens no socket and runs nothing for %s', async (_, headers, status) => {
  const ctx = setupTest();

  const connection = await ctx.connect('beds.watch', headers);

  expect({ ...connection, acts: ctx.acts }).toStrictEqual({
    client: { sent: [], codes: [], pings: 0, waitingBytes: 0 },
    events: null,
    status,
    acts: [],
  });
});

test('it takes a bearer token with no origin, as a script sends it', async () => {
  const ctx = setupTest();

  const connection = await ctx.connect('beds.watch', {
    authorization: `Bearer ${ctx.signedIn.token}`,
  });

  expect(connection.client.sent).toStrictEqual([{ kind: 'done', actionID: 'action-1', value: {} }]);
});

test('it goes by the address it is given, and no more by the host of the request', async () => {
  const ctx = setupTest({ origin: 'https://garden.example' });
  const cookie = `nixie_session=${ctx.signedIn.token}`;

  const own = await ctx.connect('beds.watch', { cookie, origin: 'https://garden.example' });
  const host = await ctx.connect('beds.watch', { cookie, origin: 'http://nixie.test' });

  expect([own.status, host.status]).toStrictEqual([null, 403]);
});

test.each([
  ['an operation that opens no connection', 'beds.list', 404],
  ['an input that is not JSON', 'beds.watch?input={', 400],
])('it opens no socket for %s', async (_, path, status) => {
  const ctx = setupTest();

  const connection = await ctx.open(path);

  expect({ status: connection.status, acts: ctx.acts }).toStrictEqual({ status, acts: [] });
});

test('it sends a result that is not done, closes with 4403, and opens nothing', async () => {
  const ctx = setupTest();

  const connection = await ctx.open('beds.dig');

  expect({ client: connection.client, feature: ctx.feature }).toStrictEqual({
    client: {
      sent: [{ kind: 'failed', actionID: 'action-2', reason: 'the ground is frozen' }],
      codes: [4403],
      pings: 0,
      waitingBytes: 0,
    },
    feature: { opened: [], received: [], closed: 0 },
  });
});

test('it closes with 4401 and sends no result when the session ends while the operation runs', async () => {
  const ctx = setupTest();

  ctx.running.onRun = () => {
    ctx.sessions.revoke(ctx.signedIn.sessionID);
  };

  const connection = await ctx.open();

  expect({ client: connection.client, feature: ctx.feature }).toStrictEqual({
    client: { sent: [], codes: [4401], pings: 0, waitingBytes: 0 },
    feature: { opened: [], received: [], closed: 0 },
  });
});

test('it closes with 4401 and runs nothing when the session ends right after its first check', async () => {
  const ctx = setupTest();

  ctx.sessions.revokeAfterNextCheck(ctx.signedIn.sessionID);

  const connection = await ctx.open();

  expect({ client: connection.client, acts: ctx.acts }).toStrictEqual({
    client: { sent: [], codes: [4401], pings: 0, waitingBytes: 0 },
    acts: [],
  });
});

test('it closes with 4401 once the session ends, tells the feature once, and sends nothing more', async () => {
  const ctx = setupTest();

  const connection = await ctx.open();

  ctx.sessions.revoke(ctx.signedIn.sessionID);

  await waitFor(() => {
    expect(connection.client.codes).toStrictEqual([4401]);
  });

  const isSent = ctx.held.socket?.send('late');

  connection.events?.received('late');

  expect({
    isSent,
    sent: connection.client.sent,
    feature: ctx.feature,
    waits: ctx.sessions.countWaits(),
  }).toStrictEqual({
    isSent: false,
    sent: [{ kind: 'done', actionID: 'action-1', value: { bed: 'north' } }],
    feature: { opened: [{ bed: 'north' }], received: [], closed: 1 },
    waits: 0,
  });
});

test('it leaves the connection of another session open when one ends', async () => {
  const ctx = setupTest();
  const other = ctx.sessions.signIn();

  const connection = await ctx.open();

  ctx.sessions.revoke(other.sessionID);

  await Promise.resolve();

  expect(connection.client.codes).toStrictEqual([]);
});

test('it finds a session that nothing told it of ended at its next check, and closes with 4401', async () => {
  const ctx = setupTest();

  const connection = await ctx.open();

  ctx.sessions.lapse(ctx.signedIn.sessionID);

  await ctx.advance(30_000);

  connection.events?.answered();

  await ctx.advance(15_000);

  await waitFor(() => {
    expect(connection.client.codes).toStrictEqual([4401]);
  });
});

test('it stays open when a check of the session fails, and logs it', async () => {
  const ctx = setupTest();

  const connection = await ctx.open();

  ctx.sessions.fail(new Error('the disk is wet'));

  await ctx.advance(45_000);

  await waitFor(() => {
    expect(ctx.lines).toHaveLength(1);
  });

  expect(connection.client.codes).toStrictEqual([]);
});

test('it closes with 4423 when the wait for the end of the session fails, and signs nobody out', async () => {
  const ctx = setupTest();

  const connection = await ctx.open();

  ctx.sessions.failWaits('the wait broke');

  await waitFor(() => {
    expect(connection.client.codes).toStrictEqual([4423]);
  });

  expect(ctx.sessions.refusals).toStrictEqual([]);
});

test('it cuts off a client that leaves too much unread with 4408', async () => {
  const ctx = setupTest();

  const connection = await ctx.open();

  connection.client.waitingBytes = 200;

  const within = ctx.held.socket?.send('"a"');

  connection.client.waitingBytes = 201;

  const over = ctx.held.socket?.send('"b"');

  expect({
    within,
    over,
    codes: connection.client.codes,
    closed: ctx.feature.closed,
  }).toStrictEqual({ within: true, over: false, codes: [4408], closed: 1 });
});

test('it closes with 1009 in place of sending a message longer than 1 MiB', async () => {
  const ctx = setupTest();

  const connection = await ctx.open();

  const isSent = ctx.held.socket?.send(new Uint8Array(1024 * 1024 + 1));

  expect({ isSent, client: connection.client, lines: ctx.lines }).toStrictEqual({
    isSent: false,
    client: {
      sent: [{ kind: 'done', actionID: 'action-1', value: { bed: 'north' } }],
      codes: [1009],
      pings: 0,
      waitingBytes: 0,
    },
    lines: [
      {
        event: 'web.message_too_big',
        operation: 'beds.watch',
        bytes: 1024 * 1024 + 1,
        mostBytes: 1024 * 1024,
      },
    ],
  });
});

test('it pings every 30 seconds, and ends a client that has answered none for 80', async () => {
  const ctx = setupTest();

  const connection = await ctx.open();

  await ctx.advance(30_000);

  connection.events?.answered();

  await ctx.advance(30_000);
  await ctx.advance(49_999);

  await waitFor(() => {
    expect(ctx.clock.countPending()).toBe(1);
  });

  const before = [...connection.client.codes];

  await ctx.advance(1);

  await waitFor(() => {
    expect(connection.client.codes).toStrictEqual([4408]);
  });

  expect({ before, pings: connection.client.pings }).toStrictEqual({ before: [], pings: 3 });
});

test('it closes with 1000 when the feature closes it as it opens, and still tells the feature', async () => {
  let closedCount = 0;
  const ctx = setupTest();

  ctx.watch.open = (_value, socket) => {
    socket.close();

    return {
      receive: () => {},
      closed: () => {
        closedCount += 1;
      },
    };
  };

  const connection = await ctx.open();

  expect({ codes: connection.client.codes, closedCount }).toStrictEqual({
    codes: [1000],
    closedCount: 1,
  });
});

test('it closes with 1011 and logs it when the feature throws', async () => {
  const ctx = setupTest();

  ctx.watch.open = () => ({
    receive: () => {
      throw new TypeError('the hose burst');
    },
    closed: () => {},
  });

  const connection = await ctx.open();

  connection.events?.received('water');

  expect({ codes: connection.client.codes, lines: ctx.lines }).toStrictEqual({
    codes: [1011],
    lines: [{ event: 'web.connection_failed', operation: 'beds.watch', error: 'TypeError' }],
  });
});

test('it closes with 4401 when the session ends while the operation runs, though the next check fails', async () => {
  const ctx = setupTest();

  ctx.running.onRun = () => {
    ctx.sessions.revoke(ctx.signedIn.sessionID);
    ctx.sessions.fail(new Error('the disk is wet'));
  };

  const connection = await ctx.open();

  expect({ status: connection.status, codes: connection.client.codes }).toStrictEqual({
    status: null,
    codes: [4401],
  });
});

test('it goes on pinging while a check of the session waits', async () => {
  const ctx = setupTest();

  const connection = await ctx.open();

  ctx.sessions.holdChecks();

  await ctx.advance(30_000);
  await ctx.advance(15_000);
  await ctx.advance(15_000);

  await waitFor(() => {
    expect(connection.client.pings).toBe(2);
  });
});

test('it checks the session again on time after a check that took long', async () => {
  const ctx = setupTest();

  const connection = await ctx.open();

  const release = ctx.sessions.holdChecks();

  await ctx.advance(30_000);

  connection.events?.answered();

  await ctx.advance(15_000);

  // The check waits, and the next ping alone waits on the clock.
  await waitFor(() => {
    expect(ctx.clock.countPending()).toBe(1);
  });

  ctx.sessions.lapse(ctx.signedIn.sessionID);

  await ctx.advance(15_000);

  connection.events?.answered();
  release();

  await waitFor(() => {
    expect(ctx.clock.countPending()).toBe(2);
  });

  await ctx.advance(30_000);

  await waitFor(() => {
    expect(connection.client.codes).toStrictEqual([4401]);
  });
});

test('it tells the feature once when the client goes, and waits on nothing more', async () => {
  const ctx = setupTest();

  const connection = await ctx.open();

  connection.events?.closed();
  connection.events?.closed();

  await waitFor(() => {
    expect({ waits: ctx.sessions.countWaits(), sleeps: ctx.clock.countPending() }).toStrictEqual({
      waits: 0,
      sleeps: 0,
    });
  });

  expect(ctx.feature.closed).toBe(1);
});

test('it closes each connection with 1001 at a stop, and one that opens later', async () => {
  const ctx = setupTest();

  const before = await ctx.open();

  ctx.transport.stop();

  const after = await ctx.open();

  expect({ before: before.client.codes, after: after.client }).toStrictEqual({
    before: [1001],
    after: { sent: [], codes: [1001], pings: 0, waitingBytes: 0 },
  });
});

test('it answers 503 with no socket while nobody can check the session', async () => {
  const ctx = setupTest();

  ctx.sessions.stop();

  const connection = await ctx.open();

  expect(connection.status).toBe(503);
});

test('it waits on nothing more once the listener could open no socket', async () => {
  const ctx = setupTest();

  const response = await ctx.transport.answerConnection(
    new Request('http://nixie.test/rpc/connect/beds.watch', {
      headers: { authorization: `Bearer ${ctx.signedIn.token}` },
    }),
    () => false,
  );

  await waitFor(() => {
    expect(ctx.sessions.countWaits()).toBe(0);
  });

  expect({ status: response?.status, opened: ctx.feature.opened }).toStrictEqual({
    status: 400,
    opened: [],
  });
});

test('it asks for a WebSocket when a plain request reaches a connection, and runs nothing', async () => {
  const ctx = setupTest();

  const response = await ctx.transport.answerRequest(
    new Request('http://nixie.test/rpc/connect/beds.watch', {
      headers: { authorization: `Bearer ${ctx.signedIn.token}` },
    }),
  );

  expect({ status: response.status, acts: ctx.acts }).toStrictEqual({ status: 426, acts: [] });
});

test('it closes with 4423 before any message of the feature when a lock falls while the operation runs', async () => {
  const ctx = setupTest();

  ctx.running.onRun = () => {
    ctx.sessions.lock(ctx.signedIn.sessionID, 'idle');
  };

  const connection = await ctx.open();

  expect({ client: connection.client, feature: ctx.feature }).toStrictEqual({
    client: { sent: [], codes: [4423], pings: 0, waitingBytes: 0 },
    feature: { opened: [], received: [], closed: 0 },
  });
});

test('it closes a live connection with 4423 at a lock, and sends nothing more', async () => {
  const ctx = setupTest();

  const connection = await ctx.open();

  ctx.sessions.lock(ctx.signedIn.sessionID, 'idle');

  await waitFor(() => {
    expect(connection.client.codes).toStrictEqual([4423]);
  });

  const isSent = ctx.held.socket?.send('water');

  expect({ isSent, sent: connection.client.sent.length, closed: ctx.feature.closed }).toStrictEqual(
    {
      isSent: false,
      sent: 1,
      closed: 1,
    },
  );
});

test('it sends no message that comes between a lock and the moment its wait hears of it', async () => {
  const ctx = setupTest();

  const connection = await ctx.open();

  ctx.sessions.lock(ctx.signedIn.sessionID, 'idle');

  const isSent = ctx.held.socket?.send('water');

  expect({ isSent, sent: connection.client.sent.length }).toStrictEqual({ isSent: false, sent: 1 });
});

test('it finds a lock that nothing told it of at its next check, and closes with 4423', async () => {
  const ctx = setupTest();

  const connection = await ctx.open();

  ctx.sessions.lockQuietly(ctx.signedIn.sessionID);

  await ctx.advance(45_000);

  await waitFor(() => {
    expect(connection.client.codes).toStrictEqual([4423]);
  });
});

test('it leaves a staying connection open after an idle lock, and closes it with 4401 when the session ends', async () => {
  const ctx = setupTest();

  const connection = await ctx.open('beds.hum');

  ctx.sessions.lock(ctx.signedIn.sessionID, 'idle');

  await ctx.advance(45_000);

  const isSent = ctx.held.socket?.send(new Uint8Array([1]));
  const whileLocked = [...connection.client.codes];

  ctx.sessions.revoke(ctx.signedIn.sessionID);

  await waitFor(() => {
    expect(connection.client.codes).toStrictEqual([4401]);
  });

  expect({ isSent, whileLocked }).toStrictEqual({ isSent: true, whileLocked: [] });
});

test('it leaves a staying connection open when the wait for the end of its session fails', async () => {
  const ctx = setupTest();

  const connection = await ctx.open('beds.hum');

  ctx.sessions.failWaits('the wait broke');

  await waitFor(() => {
    expect(ctx.lines).toStrictEqual([{ event: 'web.session_wait_failed', error: 'Error' }]);
  });

  expect(connection.client.codes).toStrictEqual([]);
});

test.each([
  { path: 'beds.watch', what: 'one that a lock closes', by: 'idle', codes: [4423] },
  { path: 'beds.hum', what: 'a staying one after an idle lock', by: 'idle', codes: [] },
  { path: 'beds.hum', what: 'a staying one after a pressed lock', by: 'by-user', codes: [4423] },
] as const)('it answers a locked browser that opens $what with $codes', async (row) => {
  const ctx = setupTest();

  ctx.sessions.allowWhileLocked('beds.watch', 'idle');
  ctx.sessions.allowWhileLocked('beds.hum', 'idle');
  ctx.sessions.lock(ctx.signedIn.sessionID, row.by);

  const connection = await ctx.open(row.path);

  expect(connection.client.codes).toStrictEqual([...row.codes]);
});
