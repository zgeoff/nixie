import { expect, test } from 'bun:test';
import type { ConnectionsPort } from '@heynixie/connections/runtime';
import { withWriteTransaction } from '@heynixie/log/records';
import { buildTestClient } from '../test-utils/build-test-client';
import { createDeviceSession } from '../test-utils/create-device-session';
import type { SeededPasskey } from '../test-utils/seed-passkey';
import { seedPasskey } from '../test-utils/seed-passkey';
import { startTestAPI } from '../test-utils/start-test-api';
import { writeSessionRevocation } from '../utils/write-session-revocation';

type Binding = Parameters<ReturnType<typeof buildTestClient>['passkeys']['challenge']>[0]['for'];

async function setupTest() {
  const origin = 'https://nixie.example.org';

  const api = await startTestAPI(undefined, { features: ['google'] });
  const laptop = await createDeviceSession(api.context, 'laptop');

  const calls: (readonly unknown[])[] = [];

  // the changes that a turn on or off made, which a guard that refused left out
  const turned: (readonly unknown[])[] = [];

  const state: {
    registered: 'registered' | 'invalid_origin' | 'client_exists';
    started: 'started' | 'client_missing' | 'connection_not_found';
    finished: Awaited<ReturnType<ConnectionsPort['finishConsent']>>;

    // whether a consent that is there would make a new connection, or null for one that is not
    isNewConsent: boolean | null;
    removed: 'ok' | 'client_not_found' | 'client_in_use';

    // the expiry of a consent that a retry began again, when it is not the first one's
    retryExpiresAt: number | null;

    // a registration whose outcome committed and whose process then ended
    isCrashAfterRegistration: boolean;

    // what happens after the passkey check committed and before a turn on or off writes
    beforeTurn: (() => Promise<void>) | null;
  } = {
    registered: 'registered',
    started: 'started',
    finished: { kind: 'consent_not_found' },
    isNewConsent: false,
    removed: 'ok',
    retryExpiresAt: null,
    isCrashAfterRegistration: false,
    beforeTurn: null,
  };

  const turn = async (
    name: 'turnConnectionOff' | 'turnConnectionOn',
    connection: string,
    guard: Parameters<ConnectionsPort['turnConnectionOff']>[1],
  ): Promise<Awaited<ReturnType<ConnectionsPort['turnConnectionOff']>>> => {
    calls.push([name, connection]);

    await state.beforeTurn?.();

    const isAllowed =
      guard === undefined ? true : await withWriteTransaction(api.context.log.writer, guard);

    if (!isAllowed) {
      return { kind: 'refused' };
    }

    turned.push([name, connection]);

    return { kind: connection === 'k3x9m2p7qa' ? 'changed' : 'connection_not_found' };
  };

  const forgetState = {
    erasure: 'pending',
    revocation: 'confirmed',
    finishedSequence: null,
  } as const;

  const port: ConnectionsPort = {
    readSetup: (pageOrigin) => {
      calls.push(['readSetup', pageOrigin]);

      return Promise.resolve({
        steps: [{ id: 'project', title: 'Project', body: 'Make one', links: [] }],
        client: null,
      });
    },
    registerClient: async (input, attempt) => {
      calls.push(['registerClient', input]);

      const result: Awaited<ReturnType<ConnectionsPort['registerClient']>> =
        state.registered === 'registered'
          ? { kind: 'registered', client: 'q7m2x9k4ta', redirectURI: `${input.origin}/return` }
          : { kind: state.registered };

      if (state.isCrashAfterRegistration) {
        await withWriteTransaction(api.context.log.writer, async (tx) => {
          await attempt?.settle(tx, result);
        });

        throw new Error('the process ended after the registration committed');
      }

      return result;
    },
    removeClient: (client) => {
      calls.push(['removeClient', client]);

      return Promise.resolve({ kind: state.removed });
    },
    startConsent: (input) => {
      calls.push(['startConsent', input]);

      const result: Awaited<ReturnType<ConnectionsPort['startConsent']>> =
        state.started === 'started'
          ? {
              kind: 'started',
              consentID: input.consentID ?? 'consent-1',
              consentURL: `https://accounts.example/authorize?state=s${calls.length}`,
              expiresAt:
                input.consentID === undefined
                  ? 1_800_000_000_000
                  : (state.retryExpiresAt ?? 1_800_000_000_000),
            }
          : { kind: state.started };

      return Promise.resolve(result);
    },
    finishConsent: (input) => {
      calls.push(['finishConsent', input]);

      return Promise.resolve(state.finished);
    },
    readConsentSignIn: (input) => {
      calls.push(['readConsentSignIn', input.state]);

      const signIn =
        state.isNewConsent === null
          ? null
          : { stateHash: `hash-of-${input.state}`, isNew: state.isNewConsent };

      return Promise.resolve(signIn);
    },
    list: () =>
      Promise.resolve([
        {
          connection: 'k3x9m2p7qa',
          connector: 'google',
          label: 'work',
          account: 'robin.vale@example.com',
          status: 'active',
          reason: null,
          statusSince: 1_700_000_000_000,
          lastSuccessAt: null,
          scopes: ['gmail.modify'],
          missing: [],
          fingerprint: 'abcd1234',
          forget: null,
        },
      ]),
    forgetConnection: (connection) => {
      calls.push(['forgetConnection', connection]);

      const result: Awaited<ReturnType<ConnectionsPort['forgetConnection']>> =
        connection === 'k3x9m2p7qa'
          ? { kind: 'forgotten', connectionID: 'c1', state: forgetState }
          : { kind: 'connection_not_found' };

      return Promise.resolve(result);
    },
    turnConnectionOff: (connection, guard) => turn('turnConnectionOff', connection, guard),
    turnConnectionOn: (connection, guard) => turn('turnConnectionOn', connection, guard),
    readForgetState: (connection) => {
      const read = connection === 'k3x9m2p7qa' ? { connection, state: forgetState } : null;

      return Promise.resolve(read);
    },
  };

  const client = buildTestClient(api.url, laptop.token, origin);

  return {
    ...api,
    origin,
    port,
    calls,
    turned,
    state,
    client,
    revokeDevice: () =>
      writeSessionRevocation(api.context, laptop.caller, {
        clientActionID: crypto.randomUUID(),
        sessionID: laptop.sessionID,
      }),
    registerPasskey: () => seedPasskey(api.context, { caller: laptop.caller, origin }),
    sign: async (passkey: SeededPasskey, binding: Binding) => {
      const issued = await client.passkeys.challenge({ for: binding });

      return passkey.authenticator.assert(issued.options, { origin });
    },
    refusalOf: async (call: Promise<unknown>) => {
      try {
        return await call;
      } catch (error) {
        return error;
      }
    },
  };
}

test('#connections.readSetup passes the origin of the page to the steps', async () => {
  const ctx = await setupTest();

  ctx.setConnections(ctx.port);

  const setup = await ctx.client.connections.readSetup({
    connector: 'google',
    origin: 'https://page.example.org',
  });

  expect([setup, ctx.calls]).toStrictEqual([
    {
      steps: [{ id: 'project', title: 'Project', body: 'Make one', links: [] }],
      client: null,
    },
    [['readSetup', 'https://page.example.org']],
  ]);
});

test('#connections.registerClient passes the Origin header of the call beside the origin it registers', async () => {
  const ctx = await setupTest();

  ctx.setConnections(ctx.port);

  const registered = await ctx.client.connections.registerClient({
    clientActionID: crypto.randomUUID(),
    connector: 'google',
    clientID: 'client-1.apps.example',
    clientSecret: 'secret-value-1',
    origin: ctx.origin,
  });

  expect([registered, ctx.calls]).toStrictEqual([
    { client: 'q7m2x9k4ta', redirectURI: `${ctx.origin}/return` },
    [
      [
        'registerClient',
        {
          clientID: 'client-1.apps.example',
          clientSecret: 'secret-value-1',
          origin: ctx.origin,
          headerOrigin: ctx.origin,
        },
      ],
    ],
  ]);
});

test('#connections.registerClient answers a retry with the first result, and keeps no hash of the secret', async () => {
  const ctx = await setupTest();

  ctx.setConnections(ctx.port);

  const clientActionID = crypto.randomUUID();

  await ctx.client.connections.registerClient({
    clientActionID,
    connector: 'google',
    clientID: 'client-1.apps.example',
    clientSecret: 'secret-value-1',
    origin: ctx.origin,
  });

  const retried = await ctx.client.connections.registerClient({
    clientActionID,
    connector: 'google',
    clientID: 'client-1.apps.example',
    clientSecret: 'secret-value-2',
    origin: ctx.origin,
  });

  expect([retried, ctx.calls.length]).toStrictEqual([
    { client: 'q7m2x9k4ta', redirectURI: `${ctx.origin}/return` },
    1,
  ]);
});

test('#connections.registerClient refuses an action ID that another input used', async () => {
  const ctx = await setupTest();

  ctx.setConnections(ctx.port);

  const clientActionID = crypto.randomUUID();

  await ctx.client.connections.registerClient({
    clientActionID,
    connector: 'google',
    clientID: 'client-1.apps.example',
    clientSecret: 'secret-value-1',
    origin: ctx.origin,
  });

  const reused = ctx.client.connections.registerClient({
    clientActionID,
    connector: 'google',
    clientID: 'client-2.apps.example',
    clientSecret: 'secret-value-1',
    origin: ctx.origin,
  });

  await reused.catch(() => {});

  await expect(reused).rejects.toMatchObject({ code: 'CLIENT_ACTION_ID_REUSED' });
});

test.each([
  { title: 'an origin that fails its checks', kind: 'invalid_origin', code: 'INVALID_ORIGIN' },
  { title: 'a client that exists', kind: 'client_exists', code: 'CLIENT_EXISTS' },
] as const)('#connections.registerClient refuses $title', async (row) => {
  const ctx = await setupTest();

  ctx.setConnections(ctx.port);

  ctx.state.registered = row.kind;

  const refused = ctx.client.connections.registerClient({
    clientActionID: crypto.randomUUID(),
    connector: 'google',
    clientID: 'client-1.apps.example',
    clientSecret: 'secret-value-1',
    origin: ctx.origin,
  });

  await refused.catch(() => {});

  await expect(refused).rejects.toMatchObject({ code: row.code });
});

test('#connections.removeClient answers a retry of a removal with the first result', async () => {
  const ctx = await setupTest();

  ctx.setConnections(ctx.port);

  const clientActionID = crypto.randomUUID();

  await ctx.client.connections.removeClient({ clientActionID, client: 'q7m2x9k4ta' });

  ctx.state.removed = 'client_not_found';

  const retried = await ctx.client.connections.removeClient({
    clientActionID,
    client: 'q7m2x9k4ta',
  });

  expect([retried, ctx.calls.length]).toStrictEqual([{}, 1]);
});

test('#connections.registerClient answers a retry of a registration whose process ended after it committed', async () => {
  const ctx = await setupTest();

  ctx.setConnections(ctx.port);

  ctx.state.isCrashAfterRegistration = true;

  const request = {
    clientActionID: crypto.randomUUID(),
    connector: 'google',
    clientID: 'client-1.apps.example',
    clientSecret: 'secret-value-1',
    origin: ctx.origin,
  } as const;

  const first = ctx.client.connections.registerClient(request);

  await first.catch(() => {});

  ctx.state.registered = 'client_exists';
  ctx.state.isCrashAfterRegistration = false;

  const retried = await ctx.client.connections.registerClient(request);

  expect([retried, ctx.calls.length]).toStrictEqual([
    { client: 'q7m2x9k4ta', redirectURI: `${ctx.origin}/return` },
    1,
  ]);
});

test('#connections.removeClient refuses a client that a connection or a consent uses', async () => {
  const ctx = await setupTest();

  ctx.setConnections(ctx.port);

  ctx.state.removed = 'client_in_use';

  const refused = ctx.client.connections.removeClient({
    clientActionID: crypto.randomUUID(),
    client: 'q7m2x9k4ta',
  });

  await refused.catch(() => {});

  await expect(refused).rejects.toMatchObject({ code: 'CLIENT_IN_USE' });
});

test('#connections.startConsent answers the consent URL of the device session that asked', async () => {
  const ctx = await setupTest();

  ctx.setConnections(ctx.port);

  const started = await ctx.client.connections.startConsent({
    clientActionID: crypto.randomUUID(),
    connector: 'google',
    connection: null,
  });

  expect([
    started.consentURL.startsWith('https://accounts.example/authorize?state='),
    started.expiresAt,
  ]).toStrictEqual([true, new Date(1_800_000_000_000)]);
});

test('#connections.startConsent answers a retry with the expiry of the request that began again', async () => {
  const ctx = await setupTest();

  ctx.setConnections(ctx.port);

  const clientActionID = crypto.randomUUID();

  await ctx.client.connections.startConsent({
    clientActionID,
    connector: 'google',
    connection: null,
  });

  ctx.state.retryExpiresAt = 1_800_000_600_000;

  const retried = await ctx.client.connections.startConsent({
    clientActionID,
    connector: 'google',
    connection: null,
  });

  expect(retried.expiresAt).toStrictEqual(new Date(1_800_000_600_000));
});

test('#connections.startConsent gives a retry a fresh consent URL of the same consent', async () => {
  const ctx = await setupTest();

  ctx.setConnections(ctx.port);

  const clientActionID = crypto.randomUUID();

  const first = await ctx.client.connections.startConsent({
    clientActionID,
    connector: 'google',
    connection: null,
  });

  const retried = await ctx.client.connections.startConsent({
    clientActionID,
    connector: 'google',
    connection: null,
  });

  expect([
    retried.consentURL === first.consentURL,
    retried.expiresAt,
    ctx.calls.map((call) => call[0]),
    ctx.calls[1],
  ]).toStrictEqual([
    false,
    first.expiresAt,
    ['startConsent', 'startConsent'],
    [
      'startConsent',
      expect.objectContaining({ consentID: 'consent-1', deviceSessionID: expect.any(String) }),
    ],
  ]);
});

test.each([
  { title: 'no registered client', kind: 'client_missing', code: 'CLIENT_MISSING' },
  { title: 'an unknown connection', kind: 'connection_not_found', code: 'CONNECTION_NOT_FOUND' },
] as const)('#connections.startConsent refuses $title', async (row) => {
  const ctx = await setupTest();

  ctx.setConnections(ctx.port);

  ctx.state.started = row.kind;

  const refused = ctx.client.connections.startConsent({
    clientActionID: crypto.randomUUID(),
    connector: 'google',
    connection: null,
  });

  await refused.catch(() => {});

  await expect(refused).rejects.toMatchObject({ code: row.code });
});

test('#connections.finishConsent answers the connection and what is missing', async () => {
  const ctx = await setupTest();

  ctx.setConnections(ctx.port);

  ctx.state.finished = {
    kind: 'finished',
    connection: 'k3x9m2p7qa',
    missing: [{ scope: 'drive', reason: 'not_granted' }],
  };

  const finished = await ctx.client.connections.finishConsent({
    state: 's1',
    code: 'c1',
    error: null,
  });

  expect(finished).toStrictEqual({
    connection: 'k3x9m2p7qa',
    missing: [{ scope: 'drive', reason: 'not_granted' }],
  });
});

test.each([
  { kind: 'consent_not_found', code: 'CONSENT_NOT_FOUND' },
  { kind: 'consent_refused', code: 'CONSENT_REFUSED' },
  { kind: 'no_refresh_token', code: 'NO_REFRESH_TOKEN' },
  { kind: 'account_mismatch', code: 'ACCOUNT_MISMATCH' },
  { kind: 'forget_in_progress', code: 'FORGET_IN_PROGRESS' },
] as const)('#connections.finishConsent answers $code for a $kind result', async (row) => {
  const ctx = await setupTest();

  ctx.setConnections(ctx.port);

  ctx.state.finished = { kind: row.kind };

  const refused = ctx.client.connections.finishConsent({ state: 's1', code: 'c1', error: null });

  await refused.catch(() => {});

  await expect(refused).rejects.toMatchObject({ code: row.code });
});

test('#connections.finishConsent carries the error code of Google in a failed exchange', async () => {
  const ctx = await setupTest();

  ctx.setConnections(ctx.port);

  ctx.state.finished = { kind: 'token_exchange_failed', providerError: 'invalid_grant' };

  const refused = ctx.client.connections.finishConsent({ state: 's1', code: 'c1', error: null });

  await refused.catch(() => {});

  await expect(refused).rejects.toMatchObject({
    code: 'TOKEN_EXCHANGE_FAILED',
    data: { providerError: 'invalid_grant' },
  });
});

test('#connections.list answers each connection with its dates', async () => {
  const ctx = await setupTest();

  ctx.setConnections(ctx.port);

  const listed = await ctx.client.connections.list();

  expect(listed).toStrictEqual([
    {
      connection: 'k3x9m2p7qa',
      connector: 'google',
      label: 'work',
      account: 'robin.vale@example.com',
      status: 'active',
      reason: null,
      statusSince: new Date(1_700_000_000_000),
      lastSuccessAt: null,
      scopes: ['gmail.modify'],
      missing: [],
      fingerprint: 'abcd1234',
      forget: null,
    },
  ]);
});

test('#connections.forget answers erasure, revocation and backup apart, and a retry reads where the forget stands', async () => {
  const ctx = await setupTest();

  ctx.setConnections(ctx.port);

  const clientActionID = crypto.randomUUID();

  const forgotten = await ctx.client.connections.forget({
    clientActionID,
    connection: 'k3x9m2p7qa',
  });

  const retried = await ctx.client.connections.forget({ clientActionID, connection: 'k3x9m2p7qa' });

  expect([
    forgotten,
    retried,
    ctx.calls.filter((call) => call[0] === 'forgetConnection').length,
  ]).toStrictEqual([
    { erasure: 'pending', revocation: 'confirmed', backup: { state: 'pending' } },
    { erasure: 'pending', revocation: 'confirmed', backup: { state: 'pending' } },
    1,
  ]);
});

test('#connections.forget refuses a connection that is unknown', async () => {
  const ctx = await setupTest();

  ctx.setConnections(ctx.port);

  const refused = ctx.client.connections.forget({
    clientActionID: crypto.randomUUID(),
    connection: 'zzzzzzzzzz',
  });

  await refused.catch(() => {});

  await expect(refused).rejects.toMatchObject({ code: 'CONNECTION_NOT_FOUND' });
});

test('#connections.readForgetStatus answers the state of each forget it names', async () => {
  const ctx = await setupTest();

  ctx.setConnections(ctx.port);

  const read = await ctx.client.connections.readForgetStatus({ connections: ['k3x9m2p7qa'] });

  expect(read).toStrictEqual([
    {
      connection: 'k3x9m2p7qa',
      erasure: 'pending',
      revocation: 'confirmed',
      backup: { state: 'pending' },
    },
  ]);
});

test('#connections.list refuses until the connections start', async () => {
  const ctx = await setupTest();

  const listed = ctx.client.connections.list();

  await listed.catch(() => {});

  await expect(listed).rejects.toMatchObject({ code: 'CONNECTIONS_NOT_STARTED' });
});

test('#connections.list refuses a caller with no session', async () => {
  const ctx = await setupTest();

  ctx.setConnections(ctx.port);

  const listed = buildTestClient(ctx.url).connections.list();

  await listed.catch(() => {});

  await expect(listed).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
});

test('#connections.registerClient refuses a caller with no session before it reads the port', async () => {
  const ctx = await setupTest();

  ctx.setConnections(ctx.port);

  const refused = buildTestClient(ctx.url).connections.registerClient({
    clientActionID: crypto.randomUUID(),
    connector: 'google',
    clientID: 'client-1.apps.example',
    clientSecret: 'secret-value-1',
    origin: ctx.origin,
  });

  await refused.catch(() => {});

  await expect(refused).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
});

test.each(['list', 'readSetup'] as const)(
  'it answers FEATURE_OFF to connections.%s when google is off',
  async (procedure) => {
    const api = await startTestAPI();
    const owner = await createDeviceSession(api.context, 'laptop');

    const client = buildTestClient(api.url, owner.token, 'https://nixie.example.org');

    const answers = {
      list: () => client.connections.list(),
      readSetup: () =>
        client.connections.readSetup({ connector: 'google', origin: 'https://nixie.example.org' }),
    };

    const answer = answers[procedure]();

    await Promise.allSettled([answer]);

    await expect(answer).rejects.toMatchObject({
      code: 'FEATURE_OFF',
      data: { feature: 'google' },
    });
  },
);

test.each(['readSetup', 'registerClient', 'startConsent'] as const)(
  'it refuses a connector that nixie has none of in connections.%s, and calls nothing',
  async (procedure) => {
    const ctx = await setupTest();

    ctx.setConnections(ctx.port);

    const answers = {
      readSetup: () =>
        ctx.client.connections.readSetup({
          connector: 'unsupported',
          origin: ctx.origin,
        }),
      registerClient: () =>
        ctx.client.connections.registerClient({
          clientActionID: crypto.randomUUID(),
          connector: 'unsupported',
          clientID: 'client-1.apps.example',
          clientSecret: 'secret-value-1',
          origin: ctx.origin,
        }),
      startConsent: () =>
        ctx.client.connections.startConsent({
          clientActionID: crypto.randomUUID(),
          connector: 'unsupported',
          connection: null,
        }),
    };

    const answer = answers[procedure]();

    await Promise.allSettled([answer]);

    await expect(answer).rejects.toMatchObject({ code: 'BAD_REQUEST' });

    expect(ctx.calls).toStrictEqual([]);
  },
);

test('#connections.turnOn refuses with no passkey registered, and changes nothing', async () => {
  const ctx = await setupTest();

  ctx.setConnections(ctx.port);

  const outcome = await ctx.refusalOf(ctx.client.connections.turnOn({ connection: 'k3x9m2p7qa' }));

  expect({ outcome, calls: ctx.calls }).toMatchObject({
    outcome: { code: 'NO_PASSKEY' },
    calls: [],
  });
});

test('#connections.turnOn refuses with no passkey assertion, and changes nothing', async () => {
  const ctx = await setupTest();

  ctx.setConnections(ctx.port);

  await ctx.registerPasskey();

  const outcome = await ctx.refusalOf(ctx.client.connections.turnOn({ connection: 'k3x9m2p7qa' }));

  expect({ outcome, calls: ctx.calls }).toMatchObject({
    outcome: { code: 'PASSKEY_REQUIRED' },
    calls: [],
  });
});

test('#connections.turnOn refuses an assertion for another connection', async () => {
  const ctx = await setupTest();

  ctx.setConnections(ctx.port);

  const passkey = await ctx.registerPasskey();

  const outcome = await ctx.refusalOf(
    ctx.client.connections.turnOn({
      connection: 'k3x9m2p7qa',
      passkey: await ctx.sign(passkey, {
        kind: 'admin',
        action: 'turn_connection_on',
        target: 'zzzzzzzzzz',
      }),
    }),
  );

  expect({ outcome, calls: ctx.calls }).toMatchObject({
    outcome: { code: 'PASSKEY_FAILED', data: { reason: 'binding' } },
    calls: [],
  });
});

test('#connections.turnOn turns the connection on with a passkey for it', async () => {
  const ctx = await setupTest();

  ctx.setConnections(ctx.port);

  const passkey = await ctx.registerPasskey();

  await ctx.client.connections.turnOn({
    connection: 'k3x9m2p7qa',
    passkey: await ctx.sign(passkey, {
      kind: 'admin',
      action: 'turn_connection_on',
      target: 'k3x9m2p7qa',
    }),
  });

  expect(ctx.calls).toStrictEqual([['turnConnectionOn', 'k3x9m2p7qa']]);
});

test('#connections.turnOn turns the connection on with no assertion inside the passkey window', async () => {
  const ctx = await setupTest();

  ctx.setConnections(ctx.port);

  const passkey = await ctx.registerPasskey();

  await ctx.client.connections.turnOn({
    connection: 'k3x9m2p7qa',
    passkey: await ctx.sign(passkey, {
      kind: 'admin',
      action: 'turn_connection_on',
      target: 'k3x9m2p7qa',
    }),
  });

  await ctx.client.connections.turnOn({ connection: 'k3x9m2p7qa' });

  expect(ctx.calls).toStrictEqual([
    ['turnConnectionOn', 'k3x9m2p7qa'],
    ['turnConnectionOn', 'k3x9m2p7qa'],
  ]);
});

test('#connections.turnOff turns the connection off with no passkey registered', async () => {
  const ctx = await setupTest();

  ctx.setConnections(ctx.port);

  await ctx.client.connections.turnOff({ connection: 'k3x9m2p7qa' });

  expect(ctx.calls).toStrictEqual([['turnConnectionOff', 'k3x9m2p7qa']]);
});

test('#connections.turnOff answers a connection that no one holds as not found', async () => {
  const ctx = await setupTest();

  ctx.setConnections(ctx.port);

  const outcome = await ctx.refusalOf(ctx.client.connections.turnOff({ connection: 'zzzzzzzzzz' }));

  expect(outcome).toMatchObject({ code: 'CONNECTION_NOT_FOUND' });
});

test('#connections.turnOn refuses a change that a device revoked after the passkey check, and changes nothing', async () => {
  const ctx = await setupTest();

  ctx.setConnections(ctx.port);

  const passkey = await ctx.registerPasskey();

  const passkeyAssertion = await ctx.sign(passkey, {
    kind: 'admin',
    action: 'turn_connection_on',
    target: 'k3x9m2p7qa',
  });

  ctx.state.beforeTurn = async () => {
    await ctx.revokeDevice();
  };

  const outcome = await ctx.refusalOf(
    ctx.client.connections.turnOn({ connection: 'k3x9m2p7qa', passkey: passkeyAssertion }),
  );

  expect({ outcome, turned: ctx.turned }).toMatchObject({
    outcome: { code: 'UNAUTHORIZED' },
    turned: [],
  });
});

test('#connections.turnOff refuses a change that a device revoked, and changes nothing', async () => {
  const ctx = await setupTest();

  ctx.setConnections(ctx.port);

  ctx.state.beforeTurn = async () => {
    await ctx.revokeDevice();
  };

  const outcome = await ctx.refusalOf(ctx.client.connections.turnOff({ connection: 'k3x9m2p7qa' }));

  expect({ outcome, turned: ctx.turned }).toMatchObject({
    outcome: { code: 'UNAUTHORIZED' },
    turned: [],
  });
});

test('#connections.finishConsent refuses the sign-in of a new connection with no passkey registered, and claims nothing', async () => {
  const ctx = await setupTest();

  ctx.setConnections(ctx.port);

  ctx.state.isNewConsent = true;

  const outcome = await ctx.refusalOf(
    ctx.client.connections.finishConsent({ state: 's1', code: 'c1', error: null }),
  );

  expect({ outcome, calls: ctx.calls }).toMatchObject({
    outcome: { code: 'NO_PASSKEY' },
    calls: [['readConsentSignIn', 's1']],
  });
});

test('#connections.finishConsent answers a return with no code and no error as a refused consent with no tap, even with no passkey registered', async () => {
  const ctx = await setupTest();

  ctx.setConnections(ctx.port);

  ctx.state.isNewConsent = true;
  ctx.state.finished = { kind: 'consent_refused' };

  const outcome = await ctx.refusalOf(
    ctx.client.connections.finishConsent({ state: 's1', code: null, error: null }),
  );

  expect(outcome).toMatchObject({ code: 'CONSENT_REFUSED' });
});

test('#connections.finishConsent answers a return that holds an error from Google as a refused consent with no tap, even with no passkey registered', async () => {
  const ctx = await setupTest();

  ctx.setConnections(ctx.port);

  ctx.state.isNewConsent = true;
  ctx.state.finished = { kind: 'consent_refused' };

  const outcome = await ctx.refusalOf(
    ctx.client.connections.finishConsent({ state: 's1', code: null, error: 'access_denied' }),
  );

  expect(outcome).toMatchObject({ code: 'CONSENT_REFUSED' });
});

test('#connections.finishConsent refuses the sign-in of a new connection with no passkey assertion, and claims nothing', async () => {
  const ctx = await setupTest();

  ctx.setConnections(ctx.port);

  await ctx.registerPasskey();

  ctx.state.isNewConsent = true;

  const outcome = await ctx.refusalOf(
    ctx.client.connections.finishConsent({ state: 's1', code: 'c1', error: null }),
  );

  expect({ outcome, calls: ctx.calls }).toMatchObject({
    outcome: { code: 'PASSKEY_REQUIRED' },
    calls: [['readConsentSignIn', 's1']],
  });
});

test('#connections.finishConsent finishes the sign-in of a new connection after the tap that the refusal asked for', async () => {
  const ctx = await setupTest();

  ctx.setConnections(ctx.port);

  const passkey = await ctx.registerPasskey();

  ctx.state.isNewConsent = true;
  ctx.state.finished = { kind: 'finished', connection: 'k3x9m2p7qa', missing: [] };

  await ctx.refusalOf(
    ctx.client.connections.finishConsent({ state: 's1', code: 'c1', error: null }),
  );

  const finished = await ctx.client.connections.finishConsent({
    state: 's1',
    code: 'c1',
    error: null,
    passkey: await ctx.sign(passkey, {
      kind: 'admin',
      action: 'finish_connection_sign_in',
      target: 'hash-of-s1',
    }),
  });

  expect(finished).toStrictEqual({ connection: 'k3x9m2p7qa', missing: [] });
});

test('#connections.finishConsent finishes the sign-in of a new connection with no assertion inside the passkey window', async () => {
  const ctx = await setupTest();

  ctx.setConnections(ctx.port);

  const passkey = await ctx.registerPasskey();

  await ctx.client.connections.turnOn({
    connection: 'k3x9m2p7qa',
    passkey: await ctx.sign(passkey, {
      kind: 'admin',
      action: 'turn_connection_on',
      target: 'k3x9m2p7qa',
    }),
  });

  ctx.state.isNewConsent = true;
  ctx.state.finished = { kind: 'finished', connection: 'k3x9m2p7qa', missing: [] };

  const finished = await ctx.client.connections.finishConsent({
    state: 's2',
    code: 'c2',
    error: null,
  });

  expect(finished).toStrictEqual({ connection: 'k3x9m2p7qa', missing: [] });
});

test('#connections.finishConsent refuses an assertion that was bound to another consent', async () => {
  const ctx = await setupTest();

  ctx.setConnections(ctx.port);

  const passkey = await ctx.registerPasskey();

  ctx.state.isNewConsent = true;

  const other = await ctx.sign(passkey, {
    kind: 'admin',
    action: 'finish_connection_sign_in',
    target: 'hash-of-s2',
  });

  const outcome = await ctx.refusalOf(
    ctx.client.connections.finishConsent({ state: 's1', code: 'c1', error: null, passkey: other }),
  );

  expect({ outcome, calls: ctx.calls }).toMatchObject({
    outcome: { code: 'PASSKEY_FAILED', data: { reason: 'binding' } },
    calls: [['readConsentSignIn', 's1']],
  });
});

test('#connections.finishConsent asks no tap for the sign-in of a connection that exists', async () => {
  const ctx = await setupTest();

  ctx.setConnections(ctx.port);

  await ctx.registerPasskey();

  ctx.state.isNewConsent = false;
  ctx.state.finished = { kind: 'finished', connection: 'k3x9m2p7qa', missing: [] };

  const finished = await ctx.client.connections.finishConsent({
    state: 's1',
    code: 'c1',
    error: null,
  });

  expect(finished).toStrictEqual({ connection: 'k3x9m2p7qa', missing: [] });
});

test('#connections.finishConsent asks no tap for a consent that the provider refused', async () => {
  const ctx = await setupTest();

  ctx.setConnections(ctx.port);

  await ctx.registerPasskey();

  ctx.state.isNewConsent = true;
  ctx.state.finished = { kind: 'consent_refused' };

  const outcome = await ctx.refusalOf(
    ctx.client.connections.finishConsent({ state: 's1', code: null, error: 'access_denied' }),
  );

  expect(outcome).toMatchObject({ code: 'CONSENT_REFUSED' });
});
