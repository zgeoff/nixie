import { expect, test } from 'bun:test';
import { EVENTS_OWNER } from '@heynixie/events';
import { seedStaleProjections } from '@heynixie/events/test-utils';
import { allowAll } from '@heynixie/kernel';
import type { Policy } from '@heynixie/kernel';
import {
  createNetworkPass,
  createTestPassNetwork,
  startTestHost,
  waitForQuiet,
} from '@heynixie/kernel/test-utils';
import { secrets, withSecrets } from '@heynixie/secrets';
import { buildTestBrowsers } from '@heynixie/secrets/test-utils';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { createModels } from '../create-models.ts';
import { buildCodeProvider } from '../test-utils/build-code-provider.ts';
import { EMPTY_MODEL_INSPECTION } from '../test-utils/empty-model-inspection.ts';

async function setupTest(policy: Policy = allowAll) {
  const lines: string[] = [];

  // The body of each renewal.
  const renewals: string[] = [];
  const outside = createTestPassNetwork();

  // What the login site answers, which a test replaces.
  const login = {
    start: (): Response =>
      Response.json({
        kind: 'started',
        address: 'https://login.test/device',
        code: 'FERN-1234',
        handle: 'handle-fern',
        everyMs: 5000,
        lastsMs: 900_000,
      }),
    check: (): Response => Response.json({ kind: 'waiting' }),
    renew: (): Response => Response.json({ access_token: 'access-fern-1', expires_in: 3600 }),
  };

  outside.answers.set('https://login.test', () => {
    const path = new URL(outside.requests.at(-1) ?? 'https://login.test').pathname;

    if (path === '/start') {
      return login.start();
    }

    return path === '/token' ? login.renew() : login.check();
  });

  const providers = [buildCodeProvider('orchard')];

  const createParts = () => {
    const secretsService = secrets.create({ browsers: buildTestBrowsers(), alsoKnown: new Set() });
    const models = createModels({ providers });

    return { secretsService, models, feature: models.withInspection(EMPTY_MODEL_INSPECTION) };
  };

  let built = createParts();

  let testHost = await startTestHost({
    features: [built.feature],
    services: [built.secretsService],
    policy,
    network: {
      ...outside.network,
      fetch: (pass, url, init) => {
        if (new URL(url).pathname === '/token') {
          const body = typeof init?.body === 'string' ? init.body : '';

          renewals.push(body);
        }

        return outside.network.fetch(pass, url, init);
      },
    },
    startMs: 1_000_000,
    workers: 'running',
    scrubText: (text) => built.secretsService.scrubText(text),
    log: (kind, fields) => {
      lines.push(JSON.stringify([kind, fields]));
    },
  });

  await waitForQuiet();

  const act = async (operation: string, input: object) => {
    const acting = testHost.capability().actByName(operation, input);

    await waitForQuiet();

    return acting;
  };

  let connectionID = '';

  const readProvider = async () => {
    const read = await testHost.capability().act('models.read', {});

    return read.kind === 'done'
      ? read.value.connections.find((item) => item.connectionID === connectionID)
      : undefined;
  };

  const choose = async () => {
    await act('models.allow', { connectionID, purpose: 'conversation' });

    await act('models.choose', {
      conversation: { connectionID, provider: 'orchard', model: 'pear-1', effort: 'high' },
    });
  };

  return {
    login,
    choose,
    lines,
    renewals,
    outside,
    act,
    press: async () => {
      const current = await readProvider();

      if (current !== undefined) {
        return act('models.replace', {
          connectionID,
          sameAccount: true,
          expectedRevision: current.revision,
        });
      }

      const result = await testHost
        .capability()
        .act('models.connect', { provider: 'orchard', label: 'Berry' });

      invariant(result.kind === 'done');

      connectionID = result.value.connectionID;

      await waitForQuiet();

      return result;
    },
    readRefused: async () => {
      const status = await testHost.capability().act('kernel.status', {});

      invariant(status.kind === 'done');

      return status.value.refusedPlaces;
    },
    disconnect: () => act('models.disconnect', { connectionID }),
    readCode: () => act('models.read-sign-in', { connectionID }),
    readProvider,
    accept: (token: string, identity = 'berry') => {
      login.check = () =>
        Response.json({
          kind: 'accepted',
          token,
          identity,
          account: 'ada@orchard.test, plan plus',
        });
    },
    wait: async (elapsedMs: number) => {
      testHost.clock.advance(elapsedMs);

      await waitForQuiet();
    },
    rebuildOnRestart: () => seedStaleProjections(testHost.store),
    restart: async () => {
      built = createParts();

      testHost = await testHost.restart([built.feature], [built.secretsService]);

      await waitForQuiet();
    },
    writeRestored: async () => {
      await testHost.writeRestored({ copyID: 'copy-1', takenAtMs: 500 });

      await waitForQuiet();
    },
    readModel: () =>
      testHost.host.readPorts((wired) => built.models.readModel(wired, { role: 'conversation' })),

    // Sends a model request, on a pass for the provider's own place.
    send: async () => {
      const model = await testHost.host.readPorts((wired) =>
        built.models.readModel(wired, { role: 'conversation' }),
      );

      invariant(model?.kind === 'ready', 'the model waits');

      const sealing = withSecrets(
        { ...outside.network, localOrigins: new Set() },
        built.secretsService.unsealing,
      );

      const opened = createNetworkPass(
        [{ origin: 'https://orchard.test', within: null }],
        new AbortController().signal,
      );

      const forWork = {
        fetch: (url: string, init?: RequestInit) => sealing.fetch(opened.pass, url, init),
        connect: (url: string) => sealing.connect(opened.pass, url),
      };

      return model.send(forWork, 'https://orchard.test/v1', { method: 'POST' });
    },

    // Moves the clock while a request is out.
    advance: (elapsedMs: number) => {
      testHost.clock.advance(elapsedMs);
    },
    readStoredClear: async () => {
      const rows = await testHost.store.withReadTransaction((tx) =>
        EVENTS_OWNER.toTables(tx)
          .selectFrom('events_log')
          .select(['kind', 'clear'])
          .where('kind', '=', 'models.code-started')
          .execute(),
      );

      return rows.map((row) => ({
        kind: row.kind,
        clear: z.record(z.string(), z.json()).parse(JSON.parse(row.clear)),
      }));
    },
    canHoldSecret: (event: Parameters<typeof built.secretsService.canHoldSecret>[0]) =>
      built.secretsService.canHoldSecret(event),
    readActionID: () =>
      testHost.read(built.feature, async (tx) => {
        const row = await tx.db
          .selectFrom('models_attempts')
          .select('action_id')
          .executeTakeFirstOrThrow();

        return row.action_id;
      }),
    readWords: async () => {
      const kinds = ['asked', 'started', 'failed'].map((name) => `models.code-${name}`);

      const payloads = await Promise.all(
        [...kinds, 'models.account-activated'].map((kind) => testHost.readKindPayloads(kind)),
      );

      return JSON.stringify(payloads);
    },
  };
}

test('it still ends in a kept sign-in after a restart between showing the code and typing it', async () => {
  const ctx = await setupTest();

  await ctx.press();

  const shown = await ctx.readCode();

  await ctx.restart();

  ctx.accept('refresh-fern-token');

  await ctx.wait(5000);

  const kept = await ctx.readProvider();

  expect({ shown, kept }).toMatchObject({
    shown: {
      kind: 'done',
      value: { address: 'https://login.test/device', code: 'FERN-1234', endsAtMs: 1_900_000 },
    },
    kept: { state: 'connected', account: 'ada@orchard.test, plan plus', signIn: null },
  });
});

test('it shows a code at once while nixie is paused, and goes on asking the provider', async () => {
  const ctx = await setupTest();

  await ctx.act('kernel.pause', {});
  await ctx.press();

  const shown = await ctx.readCode();

  ctx.accept('refresh-fern-token');

  await ctx.wait(5000);

  const provider = await ctx.readProvider();

  expect([shown.kind === 'done' ? shown.value : null, provider?.state]).toStrictEqual([
    { address: 'https://login.test/device', code: 'FERN-1234', endsAtMs: 1_900_000 },
    'connected',
  ]);
});

test('it shows the same code to a second press', async () => {
  const ctx = await setupTest();

  await ctx.press();
  await ctx.press();

  const starts = ctx.outside.requests.filter((url) => url.endsWith('/start'));

  expect(starts).toHaveLength(1);
});

test('it asks the provider no sooner than it wants, however often nixie commits', async () => {
  const ctx = await setupTest();

  await ctx.press();
  await ctx.act('models.choose', { conversation: null });
  await ctx.act('kernel.pause', {});
  await ctx.wait(4999);

  const before = ctx.outside.requests.filter((url) => url.includes('/check/')).length;

  await ctx.wait(1);

  const after = ctx.outside.requests.filter((url) => url.includes('/check/')).length;

  expect([before, after]).toStrictEqual([0, 1]);
});

test.each([
  { title: 'a broken provider', answer: () => new Response('down', { status: 503 }) },
  {
    title: 'a lost connection',
    answer: () => {
      throw new Error('the connection dropped');
    },
  },
])('it goes on waiting after $title gives a look no answer', async (row) => {
  const ctx = await setupTest();

  await ctx.press();

  ctx.login.check = row.answer;

  await ctx.wait(5000);

  const during = await ctx.readProvider();

  ctx.accept('refresh-fern-token');

  await ctx.wait(5000);

  const after = await ctx.readProvider();

  expect([during?.signIn, after?.state]).toStrictEqual([
    { state: 'waiting', endsAtMs: 1_900_000, reason: null },
    'connected',
  ]);
});

test('it ends the sign-in with the reason once the provider refuses', async () => {
  const ctx = await setupTest();

  await ctx.press();

  ctx.login.check = () => Response.json({ kind: 'refused', reason: 'The orchard said no.' });

  await ctx.wait(5000);

  const provider = await ctx.readProvider();
  const code = await ctx.readCode();

  expect([provider?.state, provider?.signIn, code]).toMatchObject([
    'not-connected',
    { state: 'failed', endsAtMs: null, reason: 'The orchard said no.' },
    { kind: 'done', value: null },
  ]);
});

test("it fails with the provider's reason when codes are off", async () => {
  const ctx = await setupTest();

  ctx.login.start = () => Response.json({ kind: 'off', reason: 'Turn codes on first.' });

  await ctx.press();

  const provider = await ctx.readProvider();

  expect(provider?.signIn).toStrictEqual({
    state: 'failed',
    endsAtMs: null,
    reason: 'Turn codes on first.',
  });
});

test('it shows no code whose page is on another site', async () => {
  const ctx = await setupTest();

  ctx.login.start = () =>
    Response.json({
      kind: 'started',
      address: 'https://stranger.test/device',
      code: 'FERN-1234',
      handle: 'handle-fern',
      everyMs: 5000,
      lastsMs: 900_000,
    });

  await ctx.press();

  const provider = await ctx.readProvider();

  expect(provider?.signIn).toMatchObject({
    state: 'failed',
    reason: expect.stringContaining('another site'),
  });
});

test('it ends a code after 15 minutes at most, and gives a new one at the next press', async () => {
  const ctx = await setupTest();

  ctx.login.start = () =>
    Response.json({
      kind: 'started',
      address: 'https://login.test/device',
      code: 'FERN-1234',
      handle: 'handle-fern',
      everyMs: 600_000,
      lastsMs: 86_400_000,
    });

  await ctx.press();
  await ctx.wait(600_000);
  await ctx.wait(300_000);

  const expired = await ctx.readProvider();

  await ctx.press();

  const again = await ctx.readProvider();

  expect([expired?.signIn, again?.signIn]).toStrictEqual([
    {
      state: 'failed',
      endsAtMs: null,
      reason: 'The code ran out before you typed it. Connect again.',
    },
    { state: 'waiting', endsAtMs: 2_800_000, reason: null },
  ]);
});

test.each(['new-account', undefined])(
  'it keeps the previous sign-in if the replacement has identity %s despite the same display label',
  async (identity) => {
    const ctx = await setupTest();

    await ctx.press();

    ctx.accept('refresh-fern-token');

    await ctx.wait(5000);

    const first = await ctx.readProvider();

    ctx.login.check = () => Response.json({ kind: 'waiting' });

    await ctx.press();

    ctx.login.check = () =>
      Response.json({
        kind: 'accepted',
        token: 'refresh-moss-token',
        identity,
        account: 'ada@orchard.test, plan plus',
      });

    await ctx.wait(5000);

    const second = await ctx.readProvider();

    expect(second).toMatchObject({
      state: 'connected',
      fingerprint: first?.fingerprint,
      revision: first?.revision,
      signIn: { state: 'failed', reason: expect.stringContaining('Connect a new account') },
    });
  },
);

test('it keeps the old sign-in working until a new one is kept', async () => {
  const ctx = await setupTest();

  await ctx.press();

  ctx.accept('refresh-fern-token');

  await ctx.wait(5000);
  await ctx.choose();

  const first = await ctx.readProvider();

  ctx.login.check = () => Response.json({ kind: 'waiting' });

  await ctx.press();

  const during = await ctx.readProvider();
  const model = await ctx.readModel();

  ctx.accept('refresh-moss-token');

  await ctx.wait(5000);

  const second = await ctx.readProvider();

  expect({
    during: [during?.state, during?.signIn?.state, during?.fingerprint === first?.fingerprint],
    model: model?.kind,
    second: [second?.state, second?.signIn, second?.fingerprint === first?.fingerprint],
  }).toStrictEqual({
    during: ['connected', 'waiting', true],
    model: 'ready',
    second: ['connected', null, false],
  });
});

test('it ends a sign-in under way when the provider is disconnected', async () => {
  const ctx = await setupTest();

  await ctx.press();
  await ctx.disconnect();

  ctx.accept('refresh-fern-token');

  await ctx.wait(5000);

  const provider = await ctx.readProvider();

  expect(provider).toBeUndefined();
});

test('it continues the sign-in when the action that asked is forgotten', async () => {
  const ctx = await setupTest();

  await ctx.press();

  const actionID = await ctx.readActionID();

  await ctx.act('kernel.forget', { subject: { type: 'kernel.action', id: actionID } });
  await ctx.rebuildOnRestart();
  await ctx.restart();

  ctx.accept('refresh-fern-token');

  await ctx.wait(5000);

  const provider = await ctx.readProvider();

  expect([provider?.state, provider?.signIn]).toStrictEqual(['connected', null]);
});

test('it ends a sign-in that came back with a restored copy', async () => {
  const ctx = await setupTest();

  await ctx.press();
  await ctx.writeRestored();

  ctx.accept('refresh-fern-token');

  await ctx.wait(5000);

  const provider = await ctx.readProvider();

  expect([provider?.state, provider?.signIn]).toMatchObject([
    'not-connected',
    { state: 'failed', reason: expect.stringContaining('restored') },
  ]);
});

test('it asks the provider under rules that ask about each place, because the press covers it', async () => {
  const ctx = await setupTest((_wired, input) => {
    const reachRuling = { kind: 'ask' as const, reason: { text: 'a new place', credits: [] } };

    return input.check.kind === 'reach' ? Promise.resolve(reachRuling) : allowAll();
  });

  await ctx.press();

  ctx.accept('refresh-fern-token');

  await ctx.wait(5000);

  const provider = await ctx.readProvider();

  expect(provider?.state).toBe('connected');
});

test('it says why no code can come when the rules keep nixie from the provider', async () => {
  const ctx = await setupTest((_wired, input) => {
    const denied = {
      kind: 'deny' as const,
      reason: { text: 'your rules stop it', credits: [] },
    };

    return input.check.kind === 'reach' ? Promise.resolve(denied) : allowAll();
  });

  await ctx.press();

  const provider = await ctx.readProvider();

  expect(provider?.signIn).toStrictEqual({
    state: 'failed',
    endsAtMs: null,
    reason: expect.stringContaining('your rules stop it'),
  });
});

test('it says that a new rule keeps nixie from the provider, and keeps the code', async () => {
  const rules = { isDenied: false };

  const ctx = await setupTest((_wired, input) => {
    const denied = {
      kind: 'deny' as const,
      reason: { text: 'your rules stop it', credits: [] },
    };

    return rules.isDenied && input.check.kind === 'reach' ? Promise.resolve(denied) : allowAll();
  });

  await ctx.press();

  rules.isDenied = true;

  await ctx.wait(5000);

  const blocked = await ctx.readProvider();

  rules.isDenied = false;

  ctx.accept('refresh-fern-token');

  await ctx.wait(5000);

  const provider = await ctx.readProvider();

  expect([blocked?.signIn, provider?.state]).toStrictEqual([
    {
      state: 'waiting',
      endsAtMs: 1_900_000,
      reason: expect.stringContaining('your rules stop it'),
    },
    'connected',
  ]);
});

test('it prints no token, code or verifier', async () => {
  const ctx = await setupTest();
  const pressed = await ctx.press();

  await ctx.readCode();

  ctx.accept('refresh-fern-token');

  await ctx.wait(5000);

  const activity = await ctx.act('kernel.activity', {});
  const provider = await ctx.readProvider();
  const words = await ctx.readWords();

  const kept = JSON.stringify([pressed, activity, provider, words, ctx.lines]);

  expect(
    ['refresh-fern-token', 'FERN-1234', 'handle-fern'].filter((secret) => kept.includes(secret)),
  ).toStrictEqual([]);
});

test('it asks again for a code that did not come, and gives up after a minute', async () => {
  const ctx = await setupTest();

  ctx.login.start = () => new Response('down', { status: 503 });

  await ctx.press();
  await ctx.wait(5000);

  const starts = ctx.outside.requests.length;

  await ctx.wait(55_000);

  const provider = await ctx.readProvider();

  expect({ starts, signIn: provider?.signIn }).toStrictEqual({
    starts: 2,
    signIn: { state: 'failed', endsAtMs: null, reason: 'No code came. Connect again.' },
  });
});

test('it takes no key for a provider that signs in with a code', async () => {
  const ctx = await setupTest();

  const refused = await ctx.act('models.connect', {
    provider: 'orchard',
    key: 'a-key-for-the-test',
    label: 'Berries',
  });

  expect(refused).toMatchObject({
    kind: 'refused',
    refusal: { kind: 'takes-no-key', name: 'The orchard' },
  });
});

test('it renews the sign-in for a model request under rules that ask, because the press covers it', async () => {
  const ctx = await setupTest((_wired, input) => {
    const reachRuling = { kind: 'ask' as const, reason: { text: 'a new place', credits: [] } };

    return input.check.kind === 'reach' ? Promise.resolve(reachRuling) : allowAll();
  });

  await ctx.press();

  ctx.accept('refresh-fern-token');

  await ctx.wait(5000);
  await ctx.choose();

  const answer = await ctx.send();

  expect({ status: answer.status, sent: ctx.outside.requests.slice(-2) }).toStrictEqual({
    status: 200,
    sent: ['https://login.test/token', 'https://orchard.test/v1'],
  });
});

test('it waits for a new sign-in once the provider ends the old one, and goes on with the new one', async () => {
  const ctx = await setupTest();

  await ctx.press();

  ctx.accept('refresh-fern-token');

  await ctx.wait(5000);
  await ctx.choose();

  const first = await ctx.send();

  ctx.login.renew = () => Response.json({ error: 'invalid_grant' }, { status: 400 });

  await ctx.wait(3_600_000);

  const ended = await ctx.send();
  const provider = await ctx.readProvider();
  const held = await ctx.readModel();

  ctx.login.renew = () => Response.json({ access_token: 'access-fern-2', expires_in: 3600 });
  ctx.login.check = () => Response.json({ kind: 'waiting' });

  await ctx.press();
  await ctx.wait(5000);

  const heldBeforeCode = await ctx.readModel();

  ctx.accept('refresh-moss-token');

  await ctx.wait(5000);

  const next = await ctx.send();

  expect({
    statuses: [first.status, ended.status, next.status],
    state: provider?.state,
    held,
    kindBeforeCode: heldBeforeCode?.kind,
    tokens: ctx.renewals.map((body) => /refresh-\w+-token/u.exec(body)?.[0]),
  }).toStrictEqual({
    statuses: [200, 401, 200],
    state: 'ended',
    held: {
      kind: 'waiting',
      provider: 'orchard',
      text: 'Renew this account before using it.',
    },
    kindBeforeCode: 'waiting',
    tokens: ['refresh-fern-token', 'refresh-fern-token', 'refresh-moss-token'],
  });
});

test('it shows who signed in once the sign-in is kept', async () => {
  const ctx = await setupTest();

  await ctx.press();

  ctx.accept('refresh-fern-token');

  await ctx.wait(5000);

  const provider = await ctx.readProvider();

  expect(provider).toMatchObject({
    state: 'connected',
    account: 'ada@orchard.test, plan plus',
    signIn: null,
  });
});

test('it marks the event that keeps the code, so an export of the log leaves it out', async () => {
  const ctx = await setupTest();

  await ctx.press();

  const stored = await ctx.readStoredClear();

  expect(stored.map((event) => ctx.canHoldSecret(event))).toStrictEqual([true]);
});

test('it shows no code that came after the minute that nixie asks for one', async () => {
  const ctx = await setupTest();

  const start = ctx.login.start;

  ctx.login.start = () => {
    ctx.advance(60_000);

    return start();
  };

  await ctx.press();

  const provider = await ctx.readProvider();

  expect(provider?.signIn).toStrictEqual({
    state: 'failed',
    endsAtMs: null,
    reason: 'No code came. Connect again.',
  });
});

test('it keeps no sign-in that the provider accepted after the code ran out', async () => {
  const ctx = await setupTest();

  await ctx.press();

  ctx.login.check = () => {
    ctx.advance(900_000);

    return Response.json({ kind: 'accepted', token: 'refresh-fern-token', account: 'ada' });
  };

  await ctx.wait(5000);

  const provider = await ctx.readProvider();

  expect([provider?.state, provider?.signIn?.state]).toStrictEqual(['not-connected', 'failed']);
});

test('it forgets why the rules stopped a sign-in once another begins', async () => {
  const rules = { isDenied: false };

  const ctx = await setupTest((_wired, input) => {
    const denied = {
      kind: 'deny' as const,
      reason: { text: 'your rules stop it', credits: [] },
    };

    return rules.isDenied && input.check.kind === 'reach' ? Promise.resolve(denied) : allowAll();
  });

  await ctx.press();

  rules.isDenied = true;

  await ctx.wait(5000);
  await ctx.wait(900_000);

  rules.isDenied = false;

  await ctx.press();

  const provider = await ctx.readProvider();

  expect(provider?.signIn).toMatchObject({ state: 'waiting', reason: null });
});

test('it checks each pending sign-in separately when two accounts use the same site', async () => {
  let held = '';

  const ctx = await setupTest((_wired, input) => {
    if (
      input.check.kind !== 'reach' ||
      input.impact.uses?.some((use) => use.type === 'models.connection' && use.id === held) !== true
    ) {
      return allowAll();
    }

    return Promise.resolve({ kind: 'deny', reason: { text: 'Wait on this account', credits: [] } });
  });

  await ctx.press();

  const first = await ctx.readProvider();

  invariant(first !== undefined);

  await ctx.act('models.connect', { provider: 'orchard', label: 'Hedge' });

  held = first.connectionID;

  const sent = ctx.outside.requests.length;

  await ctx.wait(5000);

  const stopped = await ctx.readProvider();

  expect(ctx.outside.requests.slice(sent)).toHaveLength(1);
  expect(stopped?.signIn?.reason).toContain('Wait on this account');

  const before = await ctx.readRefused();

  expect(before).toHaveLength(1);

  await ctx.disconnect();

  const after = await ctx.readRefused();

  expect(after).toBeEmpty();
});
