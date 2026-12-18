import { expect, test } from 'bun:test';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { secrets, withKeys } from '@heynixie/secrets';
import type { Network } from '@heynixie/secrets';
import { models } from '../models.ts';
import { buildTestProvider } from '../test-utils/build-test-provider.ts';
import type { CodeSignIn } from '../types.ts';

async function setupTest() {
  const provider: {
    started: number;
    checked: string[];
    sent: (string | null)[];
    start: () => ReturnType<CodeSignIn['start']>;
    check: () => ReturnType<CodeSignIn['check']>;
    isEnded: boolean;
  } = {
    started: 0,
    checked: [],
    sent: [],
    start: () =>
      Promise.resolve({
        kind: 'started',
        address: 'https://login.test/device',
        code: `FERN-${String(provider.started)}`,
        handle: `handle-${String(provider.started)}`,
        everyMs: 5000,
        lastsMs: 900_000,
      }),
    check: () => Promise.resolve({ kind: 'waiting' }),
    isEnded: false,
  };

  const network: Network = {
    fetch: (url, init) => {
      if (url === 'https://login.test/token') {
        const answer = provider.isEnded
          ? Response.json({ error: 'invalid_grant' }, { status: 400 })
          : Response.json({ access_token: 'access-marrow' });

        return Promise.resolve(answer);
      }

      provider.sent.push(new Headers(init.headers).get('authorization'));

      return Promise.resolve(new Response('ok'));
    },
    connect: () => Promise.reject(new Error('the test opens no socket')),
  };

  const build = () => {
    const vault = secrets({ send: network.fetch });

    const built = models({
      fetch: withKeys(network, vault.keys).fetch,
      first: { choice: { provider: 'plan', model: 'pear-1', effort: 'medium' } },
      providers: [
        buildTestProvider({
          id: 'plan',
          connect: {
            kind: 'code',
            sites: {
              origins: ['https://plan.test'],
              methods: ['POST'],
              placement: { kind: 'header', header: 'authorization', scheme: 'bearer' },
            },
            renewal: {
              tokenURL: 'https://login.test/token',
              origins: ['https://login.test'],
              clientID: 'app-fern',
              format: 'json',
            },
            start: () => {
              provider.started += 1;

              return provider.start();
            },
            check: (handle) => {
              provider.checked.push(handle);

              return provider.check();
            },
          },
        }),
      ],
    });

    return { vault, built };
  };

  const current = { parts: build() };

  const first = await startTestHost({
    features: [current.parts.built.feature],
    services: [current.parts.vault],
    startMs: 1_000_000,
  });

  const running = { host: first };

  const readModels = async () => {
    const read = await running.host.capability().act('models.read', {});

    const plan = read.kind === 'done' ? read.value.providers[0] : undefined;

    return plan === undefined ? null : { state: plan.state, account: plan.account, ...plan.signIn };
  };

  const readSend = async () => {
    const model = await running.host.host.readPorts((wired) =>
      current.parts.built.readRole(wired, 'conversation'),
    );

    return model.kind === 'set' ? model.send : null;
  };

  return {
    provider,
    clock: first.clock,
    press: () => running.host.capability().act('models.connect', { provider: 'plan' }),

    // Presses the button, and lets the worker get a code.
    start: async () => {
      await running.host.capability().act('models.connect', { provider: 'plan' });
      await running.host.runWorker('models.sign-in');
    },
    read: readModels,
    poll: () => running.host.runWorker('models.sign-in'),
    readSend,
    sendOnPlan: async () => {
      const send = await readSend();

      return send?.('https://plan.test/responses', { method: 'POST', body: '{}' });
    },
    accept: (token: string) => {
      provider.check = () =>
        Promise.resolve({ kind: 'accepted', token, account: 'ada@orchard.test, plan plus' });
    },

    // Everything but the secrets service's own sealed copy.
    readKept: async () => {
      const activity = await running.host.capability().act('kernel.activity', {});

      const payloads = await Promise.all(
        ['asked', 'started', 'accepted', 'failed'].map((name) =>
          running.host.readKindPayloads(`models.sign-in-${name}`),
        ),
      );

      return JSON.stringify([activity, payloads, await readModels()]);
    },
    restart: async () => {
      current.parts = build();

      running.host = await running.host.restart(
        [current.parts.built.feature],
        [current.parts.vault],
      );
    },
  };
}

test('it shows the code, and signs in once the provider accepts it', async () => {
  const ctx = await setupTest();

  await ctx.start();
  await ctx.poll();

  const waiting = await ctx.read();

  ctx.accept('refresh-marrow-1');
  ctx.clock.advance(5000);

  await ctx.poll();

  const signedIn = await ctx.read();

  await ctx.sendOnPlan();

  expect({ waiting, signedIn, sent: ctx.provider.sent }).toStrictEqual({
    waiting: {
      state: 'not-connected',
      account: null,
      isStarting: false,
      waiting: { address: 'https://login.test/device', code: 'FERN-1', expiresAtMs: 1_900_000 },
      problem: null,
    },
    signedIn: {
      state: 'connected',
      account: 'ada@orchard.test, plan plus',
      isStarting: false,
      waiting: null,
      problem: null,
    },
    sent: ['Bearer access-marrow'],
  });
});

test('it keeps the token and the handle out of everything but the secret', async () => {
  const ctx = await setupTest();

  await ctx.start();

  ctx.accept('refresh-marrow-1');

  await ctx.poll();

  const kept = await ctx.readKept();

  expect(kept).not.toContain('refresh-marrow-1');
  expect(kept).not.toContain('handle-1');
});

test('it asks the provider no faster than it wants, however often nixie commits', async () => {
  const ctx = await setupTest();

  await ctx.start();
  await ctx.poll();
  await ctx.poll();

  const nextAtMs = await ctx.poll();

  expect({ asked: ctx.provider.checked.length, nextAtMs }).toStrictEqual({
    asked: 1,
    nextAtMs: 1_005_000,
  });
});

test('it says that a code expired, and gives a new one at the next press', async () => {
  const ctx = await setupTest();

  await ctx.start();

  ctx.clock.advance(900_000);

  await ctx.poll();

  const expired = await ctx.read();

  await ctx.start();

  const again = await ctx.read();

  expect({ expired, code: again?.waiting?.code, problem: again?.problem }).toStrictEqual({
    expired: {
      state: 'not-connected',
      account: null,
      isStarting: false,
      waiting: null,
      problem: 'The code expired before anyone approved it. Connect it again.',
    },
    code: 'FERN-2',
    problem: null,
  });
});

test('it says why the provider refused, and keeps nothing', async () => {
  const ctx = await setupTest();

  ctx.provider.check = () => Promise.resolve({ kind: 'refused', reason: 'The provider said no.' });

  await ctx.start();
  await ctx.poll();

  const read = await ctx.read();
  const send = await ctx.readSend();

  expect({ read, send }).toStrictEqual({
    read: {
      state: 'not-connected',
      account: null,
      isStarting: false,
      waiting: null,
      problem: 'The provider said no.',
    },
    send: null,
  });
});

test('it keeps the first code when the button is pressed twice, even at once', async () => {
  const ctx = await setupTest();

  await Promise.all([ctx.press(), ctx.press()]);
  await ctx.poll();

  const first = await ctx.read();

  await ctx.press();

  const second = await ctx.read();

  expect(second?.waiting).toStrictEqual(first?.waiting ?? null);

  ctx.accept('refresh-marrow-1');

  await ctx.poll();

  const signedIn = await ctx.read();

  expect(signedIn?.state).toBe('connected');
});

test('it goes on waiting for the same code after a restart', async () => {
  const ctx = await setupTest();

  await ctx.start();
  await ctx.restart();

  const waiting = await ctx.read();

  ctx.accept('refresh-marrow-1');

  await ctx.poll();

  const signedIn = await ctx.read();

  expect({
    code: waiting?.waiting?.code,
    checked: ctx.provider.checked,
    state: signedIn?.state,
  }).toStrictEqual({ code: 'FERN-1', checked: ['handle-1'], state: 'connected' });
});

test('it shows that the provider ended the sign-in, and takes a new one in its place', async () => {
  const ctx = await setupTest();

  await ctx.start();

  ctx.accept('refresh-marrow-1');

  await ctx.poll();

  ctx.provider.isEnded = true;

  const sending = ctx.sendOnPlan();

  await Promise.allSettled([sending]);

  const ended = await ctx.read();
  const whileEnded = await ctx.readSend();

  ctx.provider.isEnded = false;

  ctx.accept('refresh-marrow-2');

  await ctx.start();
  await ctx.poll();
  await ctx.sendOnPlan();

  const signedIn = await ctx.read();

  expect({ ended: ended?.state, whileEnded, signedIn: signedIn?.state }).toStrictEqual({
    ended: 'ended',
    whileEnded: null,
    signedIn: 'connected',
  });
});

test('it tells the user what to turn on when the account has codes off', async () => {
  const ctx = await setupTest();

  ctx.provider.start = () => Promise.resolve({ kind: 'off', reason: 'Turn codes on first.' });

  await ctx.start();

  const read = await ctx.read();

  expect([read?.waiting, read?.problem]).toStrictEqual([null, 'Turn codes on first.']);
});

test('it says that a code is on its way, and gives up when none comes', async () => {
  const ctx = await setupTest();

  await ctx.press();

  const starting = await ctx.read();

  ctx.clock.advance(60_000);

  await ctx.poll();

  const failed = await ctx.read();

  expect([starting?.isStarting, failed?.isStarting, failed?.problem]).toStrictEqual([
    true,
    false,
    'No code came. Connect it again.',
  ]);
});
