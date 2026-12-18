import { expect, onTestFinished, test } from 'bun:test';
import {
  buildRPCLink,
  clientHeaderName,
  readErrorStatus,
  sessionCookieName,
} from '@heynixie/contract';
import type { ContractClient } from '@heynixie/contract';
import { devices, pickSessionID } from '@heynixie/devices';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { createORPCClient } from '@orpc/client';
import { waitFor } from '@zgeoff/testing';
import { createFakeClock } from '@zgeoff/testing/clock';
import { serveNixie } from '../../serve/serve-nixie.ts';
import { createHTTPTransport } from '../create-http-transport.ts';
import { buildSessionPort } from '../sessions/build-session-port.ts';
import { createScreensFeature } from '../test-utils/create-screens-feature.ts';

async function setupTest() {
  const screens = createScreensFeature({ pickSessionID });
  const device = devices({ kinds: ['app', 'screen'], ended: [screens.sessionEnded] });
  const owner = { id: 'owner', label: 'you' };
  const wall = { id: 'screen', label: 'a screen' };
  const signInActor = { id: 'system/sign-in', label: 'sign-in' };

  const testHost = await startTestHost({
    features: [device.feature, screens.feature],
    actors: [owner, wall, signInActor],
  });

  const host = testHost.host;

  const app = host.capability(
    owner,
    ['devices.issue-code', 'devices.list', 'devices.revoke', 'screens.list', 'screens.tap'],
    { transport: 'http', inspection: true },
  );

  const screen = host.capability(wall, ['screens.view', 'screens.tap'], { transport: 'http' });
  const clock = createFakeClock({ startMs: 1000 });

  const api = createHTTPTransport({
    sessions: buildSessionPort({
      signIn: host.capability(signInActor, ['devices.enrol', 'devices.check'], {
        transport: 'http',
        inspection: true,
      }),
      you: host.capability(owner, ['devices.sign-out']),
      kinds: {
        app: (id) => app.narrowUnchecked(app.reach, [{ type: 'devices.session', id }]),
        screen: (id) => screen.narrowUnchecked(screen.reach, [{ type: 'devices.session', id }]),
      },
      recordUse: (sessionID) =>
        testHost.write(device.feature, (tx) => device.recordUse(tx.wired, sessionID)),
    }),
    connections: [screens.view],
    pages: [screens.page],
    previewOperation: 'screens.list',
    readHeadSeq: () => host.readHeadSeq(),
    verifyPresence: null,
    clock,
    sessionRecheckMs: 60_000,
    printFailure: () => {},
  });

  const server = serveNixie({ api, port: 0 });

  onTestFinished(() => server.stop());

  const client = (token: string | null): ContractClient =>
    createORPCClient<ContractClient>(
      buildRPCLink({
        baseURL: server.url,
        fetch: (input, init) => fetch(input, init),
        headers: {
          [clientHeaderName]: 'test',
          ...(token === null ? {} : { authorization: `Bearer ${token}` }),
        },
      }),
    );

  const enrol = async (code: string, deviceName: string) => {
    const enrolled = await client(null).session.enrol({
      clientActionID: `enrol-${deviceName}`,
      code,
      deviceName,
      tokenDelivery: 'bearer',
    });

    const token = enrolled.token ?? '';

    return { sessionID: enrolled.sessionID, token, client: client(token) };
  };

  const signInApp = async () => {
    const issued = await host
      .capability(owner, ['devices.issue-operator-code'])
      .act('devices.issue-operator-code', {});

    const code = issued.kind === 'done' ? issued.value.code : '';

    return enrol(code, 'Laptop');
  };

  const signInScreen = async (name: string) => {
    const issued = await app.act('devices.issue-code', {
      clientActionID: `issue-${name}`,
      kind: 'screen',
    });

    const code = issued.kind === 'done' && issued.value.kind === 'issued' ? issued.value.code : '';

    return enrol(code, name);
  };

  const connect = (operation: string, headers: Record<string, string>, input: object = {}) => {
    const url = new URL(`/rpc/connect/${operation}`, server.url);

    url.protocol = 'ws:';

    url.searchParams.set('input', JSON.stringify(input));

    const socket = new WebSocket(url, { headers });

    const state: { opened: boolean; closed: number | null; messages: string[] } = {
      opened: false,
      closed: null,
      messages: [],
    };

    socket.addEventListener('open', () => {
      state.opened = true;
    });

    socket.addEventListener('message', (event) => {
      state.messages.push(String(event.data));
    });

    socket.addEventListener('close', (event) => {
      state.closed = event.code;
    });

    onTestFinished(() => {
      socket.close();
    });

    return { socket, state };
  };

  return { screens, server, clock, device, host: testHost, signInApp, signInScreen, connect };
}

test('it gives each kind of session its own operations', async () => {
  const ctx = await setupTest();
  const app = await ctx.signInApp();
  const screen = await ctx.signInScreen('Kitchen');

  const reached = await Promise.all([
    app.client.operations.list({}),
    screen.client.operations.list({}),
    screen.client.operations.act({ operation: 'devices.list', input: {} }),
  ]);

  expect([
    reached[0].operations.map((listing) => listing.operation),
    reached[1].operations.map((listing) => listing.operation),
    reached[2],
  ]).toStrictEqual([
    ['devices.issue-code', 'devices.list', 'devices.revoke', 'screens.list', 'screens.tap'],
    ['screens.view', 'screens.tap'],
    { kind: 'unreachable', operation: 'devices.list' },
  ]);
});

test('it answers the actor each kind of session acts as', async () => {
  const ctx = await setupTest();
  const app = await ctx.signInApp();
  const screen = await ctx.signInScreen('Kitchen');

  const current = await Promise.all([
    app.client.session.current({}),
    screen.client.session.current({}),
  ]);

  expect(current.map((session) => session.actor.id)).toStrictEqual(['owner', 'screen']);
});

test('it tells an action which session made it', async () => {
  const ctx = await setupTest();
  const kitchen = await ctx.signInScreen('Kitchen');
  const hall = await ctx.signInScreen('Hall');

  const view = { operation: 'screens.view', input: { width: 800 } };

  await kitchen.client.operations.act(view);
  await hall.client.operations.act(view);

  const tapped = await hall.client.operations.act({
    operation: 'screens.tap',
    input: { button: 'lights' },
  });

  expect(tapped).toMatchObject({ kind: 'done', value: { sessionID: `${hall.sessionID}:lights` } });
});

test('it opens a connection as the session that asks, and carries bytes both ways', async () => {
  const ctx = await setupTest();
  const screen = await ctx.signInScreen('Kitchen');

  const opened = ctx.connect(
    'screens.view',
    { authorization: `Bearer ${screen.token}` },
    { width: 800 },
  );

  await waitFor(() => {
    expect(opened.state.messages).toHaveLength(1);
  });

  opened.socket.send('ready');

  await waitFor(() => {
    expect(ctx.screens.heard).toStrictEqual(['ready']);
  });
});

test('it serves the page a connection named, in a sandbox, to a request with no session', async () => {
  const ctx = await setupTest();
  const screen = await ctx.signInScreen('Kitchen');

  const opened = ctx.connect(
    'screens.view',
    { authorization: `Bearer ${screen.token}` },
    { width: 800 },
  );

  await waitFor(() => {
    expect(opened.state.messages).toHaveLength(1);
  });

  const frame = /"frame":"(?<path>[^"]+)"/u.exec(opened.state.messages[0] ?? '')?.groups?.['path'];

  const page = await fetch(`${ctx.server.url}${frame ?? ''}`);
  const unknown = await fetch(`${ctx.server.url}/rpc/pages/screens/no-ticket`);

  expect({
    status: page.status,
    body: await page.text(),
    policy: page.headers.get('content-security-policy'),
    unknown: unknown.status,
  }).toStrictEqual({
    status: 200,
    body: '<p>Good morning</p>',
    policy: 'sandbox allow-scripts',
    unknown: 404,
  });
});

test('it refuses a connection whose operation the session does not reach', async () => {
  const ctx = await setupTest();
  const app = await ctx.signInApp();

  const response = await fetch(
    `${ctx.server.url}/rpc/connect/screens.view?input=${encodeURIComponent('{"width":800}')}`,
    { headers: { authorization: `Bearer ${app.token}` } },
  );

  expect({ status: response.status, body: await response.json() }).toStrictEqual({
    status: 403,
    body: { kind: 'unreachable' },
  });
});

test.each([
  ['another origin', 'https://garden.example', false],
  ['its own origin', null, true],
])('it answers a cookie connection from %s', async (_name, origin, isOpen) => {
  const ctx = await setupTest();
  const screen = await ctx.signInScreen('Kitchen');

  const opened = ctx.connect(
    'screens.view',
    { cookie: `${sessionCookieName}=${screen.token}`, origin: origin ?? ctx.server.url },
    { width: 800 },
  );

  await waitFor(() => {
    expect(opened.state.opened || opened.state.closed !== null).toBeTrue();
  });

  expect(opened.state.opened).toBe(isOpen);
});

test("it closes a revoked session's connection and ends what a feature kept for it", async () => {
  const ctx = await setupTest();
  const app = await ctx.signInApp();
  const screen = await ctx.signInScreen('Kitchen');

  const opened = ctx.connect(
    'screens.view',
    { authorization: `Bearer ${screen.token}` },
    { width: 800 },
  );

  await waitFor(() => {
    expect(ctx.screens.isOpen(screen.sessionID)).toBeTrue();
  });

  await app.client.operations.act({
    operation: 'devices.revoke',
    input: { clientActionID: 'revoke-1', sessionID: screen.sessionID },
  });

  await waitFor(() => {
    expect(opened.state.closed).toBe(1008);
  });

  const listed = await app.client.operations.act({ operation: 'screens.list', input: {} });

  const refused = await screen.client.operations
    .act({ operation: 'screens.tap', input: { button: 'lights' } })
    .catch((error: unknown) => readErrorStatus(error));

  expect({
    isOpen: ctx.screens.isOpen(screen.sessionID),
    listed: listed.kind === 'done' ? listed.value : null,
    refused,
  }).toStrictEqual({ isOpen: false, listed: { screens: [] }, refused: 401 });
});

test('it revokes the session that asks, and answers it', async () => {
  const ctx = await setupTest();
  const app = await ctx.signInApp();

  const revoked = await app.client.operations.act({
    operation: 'devices.revoke',
    input: { clientActionID: 'revoke-1', sessionID: app.sessionID },
  });

  expect(revoked).toMatchObject({ kind: 'done', value: { kind: 'revoked' } });
});

test('it closes a connection at its next check when a revoke came from elsewhere', async () => {
  const ctx = await setupTest();
  const screen = await ctx.signInScreen('Kitchen');

  const opened = ctx.connect(
    'screens.view',
    { authorization: `Bearer ${screen.token}` },
    { width: 800 },
  );

  await waitFor(() => {
    expect(ctx.screens.isOpen(screen.sessionID)).toBeTrue();
  });

  await ctx.host.host
    .capability({ id: 'owner', label: 'you' }, ['devices.revoke'])
    .act('devices.revoke', { clientActionID: 'revoke-1', sessionID: screen.sessionID });

  await waitFor(() => {
    ctx.clock.advance(60_000);

    expect(opened.state.closed).toBe(1008);
  });
});

test('it refuses an act that began before its session was revoked', async () => {
  const ctx = await setupTest();
  const screen = await ctx.signInScreen('Kitchen');

  const held = ctx.host.host
    .capability({ id: 'screen', label: 'a screen' }, ['screens.tap'])
    .narrowUnchecked(['screens.tap'], [{ type: 'devices.session', id: screen.sessionID }]);

  await ctx.host.host
    .capability({ id: 'owner', label: 'you' }, ['devices.revoke'])
    .act('devices.revoke', { clientActionID: 'revoke-1', sessionID: screen.sessionID });

  const result = await held.actUnchecked('screens.tap', { button: 'lights' });

  expect(result).toStrictEqual({
    kind: 'revoked',
    cause: { type: 'devices.session', id: screen.sessionID },
  });
});
