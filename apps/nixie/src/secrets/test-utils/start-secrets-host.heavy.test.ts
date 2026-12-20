import { expect, onTestFinished, test } from 'bun:test';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openTestNetwork } from '@heynixie/network/test-utils';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { startSecretsHost } from './start-secrets-host.ts';

function setupTest() {
  const keptSchema = z.looseObject({ isEnded: z.boolean() });
  const removalSchema = z.object({ ref: z.string(), outcome: z.string() });
  const outcomeSchema = z.looseObject({ kind: z.string() });

  const listSchema = z.object({
    kept: z.array(keptSchema),
    removed: z.array(removalSchema),
  });

  const finishedSchema = z.object({
    before: listSchema,
    read: z.looseObject({ kind: z.string(), outcome: outcomeSchema.optional() }).nullable(),
    afterRead: listSchema,
    after: listSchema,
    removed: z.array(removalSchema),
    sealedBefore: z.number(),
    sealed: z.number(),
  });

  // Each value that must never sit in the clear in the store or in what a process printed.
  const secretValues = ['refresh-token-sorrel', 'access-refresh', 'client-secret-marrow'];
  const streamSchema = z.object({ first: z.string(), next: z.string() });
  const folder = mkdtempSync(join(tmpdir(), 'nixie-secrets-'));
  const dataPath = join(folder, 'nixie.db');
  const caPath = join(folder, 'ca.pem');
  const childPath = join(import.meta.dir, 'run-secrets-child.ts');

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  // A self-signed certificate for both names, made fresh for each test, which the network trusts.
  const keyPath = join(folder, 'key.pem');

  const made = Bun.spawnSync([
    'openssl',
    'req',
    '-x509',
    '-newkey',
    'ec',
    '-pkeyopt',
    'ec_paramgen_curve:prime256v1',
    '-nodes',
    '-days',
    '1',
    '-subj',
    '/CN=accounts.test',
    '-addext',
    'subjectAltName=DNS:accounts.test,DNS:mail.test',
    '-keyout',
    keyPath,
    '-out',
    caPath,
  ]);

  invariant(made.exitCode === 0, `openssl failed: ${made.stderr.toString()}`);

  const certificate = { cert: readFileSync(caPath, 'utf8'), key: readFileSync(keyPath, 'utf8') };

  // the refresh tokens the provider still takes; each renewal replaces the one it was given
  const valid = new Set(['refresh-token-sorrel-1']);

  // what reached the provider and the mail service, by path, in order
  const arrived: { path: string; token: string | null }[] = [];

  // the paths whose next request the site holds open, as a service that never answers
  const heldOnce = new Set<string>();

  const waiters: { path: string; resolve: () => void }[] = [];

  const answerRequest = async (request: Request): Promise<Response> => {
    const path = new URL(request.url).pathname;

    const text = await request.text();

    const form = request.method === 'POST' ? new URLSearchParams(text) : null;
    const bearer = request.headers.get('authorization')?.replace('Bearer ', '') ?? null;
    const token = form?.get('refresh_token') ?? form?.get('token') ?? bearer;

    arrived.push({ path, token });

    for (const waiter of waiters.filter((waiting) => waiting.path === path)) {
      waiter.resolve();
    }

    if (heldOnce.delete(path)) {
      return new Promise<Response>(() => {});
    }

    if (path === '/token') {
      return answerToken(token);
    }

    if (path === '/inbox') {
      return new Response('three new letters');
    }

    if (path === '/feed') {
      return new Response(
        new ReadableStream({
          start: (controller) => {
            controller.enqueue(new TextEncoder().encode('data: first letter\n\n'));
          },
        }),
        { headers: { 'content-type': 'text/event-stream' } },
      );
    }

    return new Response(null, { status: 200 });
  };

  const answerToken = (token: string | null): Response => {
    if (token === null || !valid.delete(token)) {
      return Response.json({ error: 'invalid_grant' }, { status: 400 });
    }

    const next = `refresh-token-sorrel-${String(Number(token.split('-').at(-1)) + 1)}`;

    valid.add(next);

    return Response.json({ access_token: `access-${next}`, refresh_token: next, expires_in: 3600 });
  };

  const site = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    tls: certificate,
    fetch: answerRequest,
  });

  onTestFinished(async () => {
    await site.stop(true);
  });

  const port = String(site.port ?? 0);
  const providerOrigin = `https://accounts.test:${port}`;
  const mailOrigin = `https://mail.test:${port}`;

  const spawnChild = (mode: string, hold = 'none', read = '') => {
    const child = Bun.spawn(
      ['bun', childPath, mode, dataPath, providerOrigin, mailOrigin, caPath, hold, read],
      { stdout: 'pipe', stderr: 'pipe' },
    );

    onTestFinished(() => {
      child.kill('SIGKILL');
    });

    return child;
  };

  const waitForPath = (path: string) => {
    const reached = Promise.withResolvers<undefined>();

    waiters.push({
      path,
      resolve: () => {
        reached.resolve(undefined);
      },
    });

    return reached.promise;
  };

  const killAt = async (child: ReturnType<typeof spawnChild>, path: string) => {
    await waitForPath(path);

    child.kill('SIGKILL');

    await child.exited;

    return readOutput(child);
  };

  const readOutput = async (child: ReturnType<typeof spawnChild>) => {
    const [stdout, stderr] = await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
    ]);

    return { stdout, stderr };
  };

  // Every value that must never sit in the clear in the store or in what the process printed.
  const leaks = (text: string) => secretValues.filter((value) => text.includes(value));

  const readStoreText = () =>
    ['', '-wal', '-shm']
      .map((suffix) => `${dataPath}${suffix}`)
      .filter((path) => existsSync(path))
      .map((path) => readFileSync(path).toString('latin1'))
      .join('');

  const finish = async (read: 'read' | '') => {
    const child = spawnChild('finish', 'none', read);

    const output = await readOutput(child);
    const exitCode = await child.exited;

    const json: unknown = JSON.parse(output.stdout);

    return { exitCode, output, settled: finishedSchema.parse(json) };
  };

  // What a test checks of a finished start: whether the account was ended before and after the
  // read, what the read and its send came to, each removal's outcome, the values sealed before and
  // after, what reached the site, and each value in the clear in the store or either output.
  const readFinished = (
    finished: Awaited<ReturnType<typeof finish>>,
    killed: Awaited<ReturnType<typeof readOutput>>,
  ) => ({
    exitCode: finished.exitCode,
    wasEnded: [
      ...finished.settled.before.kept.map((kept) => kept.isEnded),
      ...finished.settled.afterRead.kept.map((kept) => kept.isEnded),
    ],
    read: [finished.settled.read?.kind ?? null, finished.settled.read?.outcome?.kind ?? null],
    outcomes: finished.settled.removed.map((removed) => removed.outcome),
    sealed: [finished.settled.sealedBefore, finished.settled.sealed],
    told: arrived,
    leaks: leaks(
      [
        readStoreText(),
        killed.stdout,
        killed.stderr,
        finished.output.stdout,
        finished.output.stderr,
      ].join('\n'),
    ),
  });

  return {
    readFinished,
    holdNext: (path: string) => {
      heldOnce.add(path);
    },
    finish,

    // Starts nixie, connects the account, reads the inbox, and kills the process at the path.
    renewThenKill: (path: string, hold = 'none') => killAt(spawnChild('renew', hold), path),

    // Starts nixie, connects the account, disconnects it, and kills the process at the path.
    removeThenKill: (path: string, hold = 'none') => killAt(spawnChild('remove', hold), path),

    // Starts nixie, opens the account's feed, disconnects it, and reads what the feed did next.
    stream: async () => {
      const child = spawnChild('stream');

      const output = await readOutput(child);

      const json: unknown = JSON.parse(output.stdout);

      return {
        exitCode: await child.exited,
        feed: streamSchema.parse(json),
        leaks: leaks([readStoreText(), output.stdout, output.stderr].join('\n')),
      };
    },

    // Starts nixie in this process on the same file, and says how long the start took.
    startHere: async () => {
      const startedAtMs = performance.now();

      const started = await startSecretsHost({
        dataPath,
        providerOrigin,
        mailOrigin,
        atMs: 0,
        hold: 'none',
        network: openTestNetwork(
          { resolveHost: () => Promise.resolve(['127.0.0.1']), deniedRanges: [] },
          certificate.cert,
        ).allowing(() => Promise.resolve('127.0.0.1/32')),
        ids: {
          uuid: () => crypto.randomUUID(),
          bytes: (count) => crypto.getRandomValues(new Uint8Array(count)),
        },
        sayHeld: () => Promise.resolve(),
      });

      const readyMs = performance.now() - startedAtMs;

      onTestFinished(async () => {
        await started.host.stop();
      });

      return { started, readyMs };
    },

    // How long one scrub of the text took.
    timeScrub: (scrubText: (text: string) => string, text: string) => {
      const startedAtMs = performance.now();
      const scrubbed = scrubText(text);

      return { scrubbed, scrubMs: performance.now() - startedAtMs };
    },
  };
}

// v1's recover-credential-refresh asked for consent again here. v2 keeps the sign-in, because the
// provider may not have replaced the token, and says the removal's outcome is unknown.
test('it keeps a sign-in killed mid-renewal unsure, so its removal says unknown and it is not ended', async () => {
  const ctx = setupTest();

  ctx.holdNext('/token');

  const killed = await ctx.renewThenKill('/token');
  const finished = await ctx.finish('');

  expect(ctx.readFinished(finished, killed)).toStrictEqual({
    exitCode: 0,
    wasEnded: [false, false],
    read: [null, null],
    outcomes: ['unknown'],
    sealed: [1, 0],
    told: [
      { path: '/token', token: 'refresh-token-sorrel-1' },
      { path: '/revoke', token: 'refresh-token-sorrel-1' },
    ],
    leaks: [],
  });
});

// v1's recover-credential-refresh: the old token stays whole, and the provider's no to it ends the
// sign-in. That no proves nothing about the token the provider holds, so the removal says unknown.
test('it keeps the old token when the provider rotated it and nixie died before keeping the new one', async () => {
  const ctx = setupTest();

  const killed = await ctx.renewThenKill('/holds/after-token', 'after-token');
  const finished = await ctx.finish('read');

  expect(ctx.readFinished(finished, killed)).toStrictEqual({
    exitCode: 0,
    wasEnded: [false, true],
    read: ['sent', 'failed'],
    outcomes: ['unknown'],
    sealed: [1, 0],
    told: [
      { path: '/token', token: 'refresh-token-sorrel-1' },
      { path: '/holds/after-token', token: null },
      { path: '/token', token: 'refresh-token-sorrel-1' },
      { path: '/revoke', token: 'refresh-token-sorrel-1' },
    ],
    leaks: [],
  });
});

// v1's recover-credential-refresh: the saved token and its record stay together after the save.
test('it renews once with the token it kept before nixie died, and revokes the newest', async () => {
  const ctx = setupTest();

  ctx.holdNext('/inbox');

  const killed = await ctx.renewThenKill('/inbox');
  const finished = await ctx.finish('read');

  expect(ctx.readFinished(finished, killed)).toStrictEqual({
    exitCode: 0,
    wasEnded: [false, false],
    read: ['done', null],
    outcomes: ['confirmed'],
    sealed: [1, 0],
    told: [
      { path: '/token', token: 'refresh-token-sorrel-1' },
      { path: '/inbox', token: 'access-refresh-token-sorrel-2' },
      { path: '/token', token: 'refresh-token-sorrel-2' },
      { path: '/inbox', token: 'access-refresh-token-sorrel-3' },
      { path: '/revoke', token: 'refresh-token-sorrel-3' },
    ],
    leaks: [],
  });
});

// v1's recover-connection-forget recorded unknown and sent nothing here. v2 tells the provider on
// the next start, because the value stays sealed until the removal is written.
test('it tells the provider once after nixie died between the remove and the revoke', async () => {
  const ctx = setupTest();

  const killed = await ctx.removeThenKill('/holds/before-revoke', 'before-revoke');
  const finished = await ctx.finish('');

  expect(ctx.readFinished(finished, killed)).toStrictEqual({
    exitCode: 0,
    wasEnded: [],
    read: [null, null],
    outcomes: ['confirmed'],
    sealed: [1, 0],
    told: [
      { path: '/holds/before-revoke', token: null },
      { path: '/revoke', token: 'refresh-token-sorrel-1' },
    ],
    leaks: [],
  });
});

// v1's recover-connection-forget never sent a second revocation. The v2 design accepts telling a
// provider twice after a crash, because a second revoke of the same token changes nothing.
test('it tells the provider again after nixie died while the revoke went unanswered', async () => {
  const ctx = setupTest();

  ctx.holdNext('/revoke');

  const killed = await ctx.removeThenKill('/revoke');
  const finished = await ctx.finish('');

  expect(ctx.readFinished(finished, killed)).toStrictEqual({
    exitCode: 0,
    wasEnded: [],
    read: [null, null],
    outcomes: ['confirmed'],
    sealed: [1, 0],
    told: [
      { path: '/revoke', token: 'refresh-token-sorrel-1' },
      { path: '/revoke', token: 'refresh-token-sorrel-1' },
    ],
    leaks: [],
  });
});

// v1's recover-connection-forget: the forget finishes on the next start. v2 tells the provider
// again first, which the design accepts, and still writes one removal.
test('it tells the provider again and writes one removal after nixie died before writing the answer', async () => {
  const ctx = setupTest();

  const killed = await ctx.removeThenKill('/holds/after-revoke', 'after-revoke');
  const finished = await ctx.finish('');

  expect(ctx.readFinished(finished, killed)).toStrictEqual({
    exitCode: 0,
    wasEnded: [],
    read: [null, null],
    outcomes: ['confirmed'],
    sealed: [1, 0],
    told: [
      { path: '/revoke', token: 'refresh-token-sorrel-1' },
      { path: '/holds/after-revoke', token: null },
      { path: '/revoke', token: 'refresh-token-sorrel-1' },
    ],
    leaks: [],
  });
});

test('it cuts a feed in flight when the remove commits', async () => {
  const ctx = setupTest();

  const streamed = await ctx.stream();

  expect(streamed).toStrictEqual({
    exitCode: 0,
    feed: { first: 'data: first letter\n\n', next: 'Error: aborted' },
    leaks: [],
  });
});

test('it starts on 500 secrets and scrubs every one of them from a large result', async () => {
  const ctx = setupTest();

  const first = await ctx.startHere();

  const values = Array.from(
    { length: 500 },
    (_, index) => `sorrel-value-${String(index).padStart(4, '0')}-first`,
  );

  const secrets = values.map((value, index) => ({
    value,
    label: `account ${String(index)}`,
    ...(index % 5 === 0
      ? {
          signIn: {
            tokenURL: 'https://accounts.test/token',
            revokeURL: 'https://accounts.test/revoke',
            origins: ['https://accounts.test'],
            clientID: `nixie-garden-${String(index)}`,
            clientSecret: `client-secret-marrow-${String(index).padStart(4, '0')}`,
          },
        }
      : {}),
    ...(index % 5 === 1
      ? {
          sites: {
            origins: ['https://elsewhere.test'],
            methods: ['GET'],
            placement: { kind: 'header', header: 'x-api-key' },
          } as const,
        }
      : {}),
  }));

  // A transaction of 100 puts commits faster than one of 500.
  const refs: string[] = [];

  for (const start of [0, 100, 200, 300, 400]) {
    refs.push(...(await first.started.putAll(secrets.slice(start, start + 100))));
  }

  const replaced = refs.slice(0, 25).map((ref, index) => ({
    ref,
    value: `sorrel-value-${String(index).padStart(4, '0')}-second`,
  }));

  await first.started.putAll(replaced);
  await first.started.host.stop();

  const second = await ctx.startHere();

  const current = [...replaced.map((secret) => secret.value), ...values.slice(25)];
  const clientSecrets = ['client-secret-marrow-0000', 'client-secret-marrow-0495'];
  const shown = [...current.slice(0, 8), ...clientSecrets].join(' and ');
  const small = `${shown} and `.repeat(Math.ceil(4096 / shown.length)).slice(0, 4096);
  const large = `${current.join(' and ')} and `.repeat(10).slice(0, 102_400);
  const smallScrub = ctx.timeScrub(second.started.scrubText, small);
  const largeScrub = ctx.timeScrub(second.started.scrubText, large);

  // Each limit is several times the time an idle machine takes, so only a real slowdown fails.
  expect({
    isReadySoon: second.readyMs < 2000,
    isSmallScrubSoon: smallScrub.scrubMs < 25,
    isLargeScrubSoon: largeScrub.scrubMs < 1000,
    smallLeaks: [...current, ...clientSecrets].filter((value) =>
      smallScrub.scrubbed.includes(value),
    ),
    largeLeaks: current.filter((value) => largeScrub.scrubbed.includes(value)),
  }).toStrictEqual({
    isReadySoon: true,
    isSmallScrubSoon: true,
    isLargeScrubSoon: true,
    smallLeaks: [],
    largeLeaks: [],
  });
});
