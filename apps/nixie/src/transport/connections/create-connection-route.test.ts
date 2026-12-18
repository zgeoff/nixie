import { expect, onTestFinished, test } from 'bun:test';
import {
  buildRPCLink,
  clientHeaderName,
  readErrorStatus,
  sessionCookieName,
} from '@heynixie/contract';
import type { ContractClient } from '@heynixie/contract';
import { devices, pickSessionID } from '@heynixie/devices';
import { listOperations } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { rules } from '@heynixie/rules';
import { createORPCClient } from '@orpc/client';
import { waitFor } from '@zgeoff/testing';
import { createFakeClock } from '@zgeoff/testing/clock';
import { buildNixieStarterRules } from '../../rules/build-nixie-starter-rules.ts';
import { serveNixie } from '../../serve/serve-nixie.ts';
import { buildNixieConsent } from '../../start/build-nixie-consent.ts';
import { createHTTPTransport } from '../create-http-transport.ts';
import { buildSessionPort } from '../sessions/build-session-port.ts';
import { createScreensFeature } from '../test-utils/create-screens-feature.ts';

async function setupTest() {
  const tapping = { before: () => Promise.resolve() };
  const screens = createScreensFeature({ pickSessionID, beforeTap: () => tapping.before() });
  const device = devices({ sessionKinds: ['app', 'screen'], onSessionEnd: [screens.sessionEnded] });
  const ruling = rules();
  const features = [ruling.feature, device.feature, screens.feature] as const;

  const actors = {
    owner: { id: 'owner', label: 'you' },
    assistant: { id: 'assistant', label: 'the assistant' },
    host: { id: 'host', label: 'the host' },
    signIn: { id: 'sign-in', label: 'sign-in' },
  };

  const config = buildNixieConsent({
    actors,
    operations: () => listOperations(features),
    readZone: () => 'UTC',
  });

  const consent = ruling.policy(config);

  const testHost = await startTestHost({
    features,
    policy: device.policy(consent),
    actors: [
      { id: 'owner', label: 'you' },
      { id: 'assistant', label: 'the assistant' },
      { id: 'host', label: 'the host' },
      { id: 'sign-in', label: 'sign-in' },
      { id: 'screen', label: 'a screen' },
    ],
  });

  const host = testHost.host;
  const owner = actors.owner;
  const signInActor = actors.signIn;

  for (const body of buildNixieStarterRules(actors)) {
    await host.capability(owner, ['rules.change']).act('rules.change', { kind: 'write', body });
  }

  const app = host.capability(
    owner,
    [
      'devices.issue-code',
      'devices.list',
      'devices.revoke',
      'screens.list',
      'screens.tap',
      'screens.reset',
      'kernel.activity',
      'kernel.questions',
    ],
    { transport: 'http', inspection: true },
  );

  const screen = host.capability(
    { id: 'screen', label: 'a screen' },
    ['screens.view', 'screens.tap', 'screens.report-error', 'screens.reset'],
    { transport: 'http' },
  );

  const clock = createFakeClock({ startMs: 1000 });

  const api = createHTTPTransport({
    sessions: buildSessionPort({
      signIn: host.capability(signInActor, ['devices.enrol', 'devices.check'], {
        transport: 'http',
        inspection: true,
      }),
      you: host.capability(owner, ['devices.sign-out']),
      sessionKinds: {
        app: (id) => app.narrowUnchecked(app.reach, [{ type: 'devices.session', id }]),
        screen: (id) => screen.narrowUnchecked(screen.reach, [{ type: 'devices.session', id }]),
      },
      recordUse: (sessionID) =>
        testHost.write(device.feature, (tx) => device.recordUse(tx.wired, sessionID)),
    }),
    liveConnections: [screens.view],
    framePages: [screens.page],
    files: null,
    previewOperation: 'screens.list',
    readHeadSeq: () => host.readHeadSeq(),
    presence: null,
    clock,
    sessionRecheckMs: 60_000,
    printFailure: () => {},
  });

  const server = serveNixie({ api, port: 0, readHealth: () => host.readHealth() });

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

  return {
    app,
    tapping,
    screens,
    server,
    clock,
    device,
    host: testHost,
    signInApp,
    signInScreen,
    connect,
  };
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
    [
      'devices.issue-code',
      'devices.list',
      'devices.revoke',
      'screens.list',
      'screens.tap',
      'screens.reset',
      'kernel.activity',
      'kernel.questions',
    ],
    ['screens.view', 'screens.tap', 'screens.report-error', 'screens.reset'],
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

test('it acts once for a client action ID sent again, and refuses the ID for other input', async () => {
  const ctx = await setupTest();
  const screen = await ctx.signInScreen('Kitchen');

  await screen.client.operations.act({ operation: 'screens.view', input: { width: 800 } });

  const tap = (button: string) =>
    screen.client.operations.act({
      operation: 'screens.tap',
      input: { button },
      clientActionID: 'press-1',
    });

  const first = await tap('lights');
  const again = await tap('lights');
  const other = await tap('heating');

  expect({ first: first.kind, again, other }).toStrictEqual({
    first: 'done',
    again: first,
    other: {
      kind: 'invalid',
      issues: [
        {
          path: ['clientActionID'],
          message: 'this client action ID was used for a different action',
        },
      ],
    },
  });
});

test('it keeps one client action ID apart for each session', async () => {
  const ctx = await setupTest();
  const kitchen = await ctx.signInScreen('Kitchen');
  const hall = await ctx.signInScreen('Hall');

  const tap = {
    operation: 'screens.tap',
    input: { button: 'lights' },
    clientActionID: 'press-1',
  };

  await kitchen.client.operations.act({ operation: 'screens.view', input: { width: 800 } });
  await hall.client.operations.act({ operation: 'screens.view', input: { width: 800 } });
  await kitchen.client.operations.act(tap);

  const tapped = await hall.client.operations.act(tap);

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

test('it refuses an act whose session was revoked while it prepared', async () => {
  const ctx = await setupTest();
  const app = await ctx.signInApp();
  const screen = await ctx.signInScreen('Kitchen');

  await screen.client.operations.act({ operation: 'screens.view', input: { width: 800 } });

  ctx.tapping.before = async () => {
    await app.client.operations.act({
      operation: 'devices.revoke',
      input: { clientActionID: 'revoke-1', sessionID: screen.sessionID },
    });
  };

  const tapped = await screen.client.operations.act({
    operation: 'screens.tap',
    input: { button: 'lights' },
  });

  expect(tapped).toStrictEqual({
    kind: 'denied',
    actionID: expect.any(String),
    reason: { text: 'the device that asked is signed out', credits: [] },
  });
});

test.each([
  ['sizes itself', 'screens.view', { width: 1024 }],
  ['is tapped', 'screens.tap', { button: 'lights' }],
  ['reports a page error', 'screens.report-error', { message: 'no image' }],
])('it asks nothing under the starter rules when a screen %s', async (_name, operation, input) => {
  const ctx = await setupTest();
  const screen = await ctx.signInScreen('Kitchen');

  await screen.client.operations.act({ operation: 'screens.view', input: { width: 800 } });

  const acted = await screen.client.operations.act({ operation, input });

  expect(acted.kind).toBe('done');
});

test('it asks you before a screen does what you may do without a question', async () => {
  const ctx = await setupTest();
  const app = await ctx.signInApp();
  const screen = await ctx.signInScreen('Kitchen');

  const reset = { operation: 'screens.reset', input: {} };

  const yours = await app.client.operations.act(reset);
  const theirs = await screen.client.operations.act(reset);

  expect([yours.kind, theirs.kind]).toStrictEqual(['done', 'asked']);
});

test('it keeps a question open when the device that raised it is revoked', async () => {
  const ctx = await setupTest();
  const app = await ctx.signInApp();
  const screen = await ctx.signInScreen('Kitchen');

  await screen.client.operations.act({ operation: 'screens.reset', input: {} });

  await app.client.operations.act({
    operation: 'devices.revoke',
    input: { clientActionID: 'revoke-1', sessionID: screen.sessionID },
  });

  const questions = await app.client.operations.act({
    operation: 'kernel.questions',
    input: { state: 'open' },
  });

  expect(questions).toMatchObject({ kind: 'done', value: [{ operation: 'screens.reset' }] });
});

test('it lists the session each action came from in activity, and still names a revoked one', async () => {
  const ctx = await setupTest();
  const app = await ctx.signInApp();
  const screen = await ctx.signInScreen('Kitchen');

  await screen.client.operations.act({ operation: 'screens.view', input: { width: 800 } });

  await app.client.operations.act({
    operation: 'devices.revoke',
    input: { clientActionID: 'revoke-1', sessionID: screen.sessionID },
  });

  const activity = await ctx.app.act('kernel.activity', {});

  const viewed =
    activity.kind === 'done'
      ? activity.value.records.find((record) => record.operation === 'screens.view')
      : undefined;

  const named = await ctx.app.act('devices.list', { sessionID: screen.sessionID });

  expect({ cause: viewed?.cause, named }).toMatchObject({
    cause: [{ type: 'devices.session', id: screen.sessionID }],
    named: { kind: 'done', value: [{ deviceName: 'Kitchen' }] },
  });
});
