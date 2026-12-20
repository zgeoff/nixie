import { expect, onTestFinished, test } from 'bun:test';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createTestCertificate } from '@heynixie/network/test-utils';
import { z } from 'zod';

async function setupTest() {
  const keptSchema = z.looseObject({ isEnded: z.boolean() });
  const removalSchema = z.object({ ref: z.string(), outcome: z.string() });

  const listSchema = z.object({
    kept: z.array(keptSchema),
    removed: z.array(removalSchema),
  });

  const finishedSchema = z.object({
    before: listSchema,
    read: z.looseObject({ kind: z.string() }).nullable(),
    after: listSchema,
    removed: z.array(removalSchema),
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

  const certificate = await createTestCertificate(['accounts.test', 'mail.test']);

  writeFileSync(caPath, certificate.cert);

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

  // What a test checks of a finished start: whether the account was ended before it, what the read
  // came to, each removal's outcome, the values the log still holds sealed, what reached the site,
  // and each value found in the clear in the store or in either process's output.
  const readFinished = (
    finished: Awaited<ReturnType<typeof finish>>,
    killed: Awaited<ReturnType<typeof readOutput>>,
  ) => ({
    exitCode: finished.exitCode,
    wasEnded: finished.settled.before.kept.map((kept) => kept.isEnded),
    read: finished.settled.read?.kind ?? null,
    outcomes: finished.settled.removed.map((removed) => removed.outcome),
    sealed: finished.settled.sealed,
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
  };
}

test('it keeps a sign-in killed mid-renewal unsure, so its removal says unknown and it is not ended', async () => {
  const ctx = await setupTest();

  ctx.holdNext('/token');

  const killed = await ctx.renewThenKill('/token');
  const finished = await ctx.finish('');

  expect(ctx.readFinished(finished, killed)).toStrictEqual({
    exitCode: 0,
    wasEnded: [false],
    read: null,
    outcomes: ['unknown'],
    sealed: 0,
    told: [
      { path: '/token', token: 'refresh-token-sorrel-1' },
      { path: '/revoke', token: 'refresh-token-sorrel-1' },
    ],
    leaks: [],
  });
});

test('it keeps the old token when the provider rotated it and nixie died before keeping the new one', async () => {
  const ctx = await setupTest();
  const killed = await ctx.renewThenKill('/holds/after-token', 'after-token');
  const finished = await ctx.finish('read');

  expect(ctx.readFinished(finished, killed)).toStrictEqual({
    exitCode: 0,
    wasEnded: [false],
    read: 'sent',
    outcomes: ['unknown'],
    sealed: 0,
    told: [
      { path: '/token', token: 'refresh-token-sorrel-1' },
      { path: '/holds/after-token', token: null },
      { path: '/token', token: 'refresh-token-sorrel-1' },
      { path: '/revoke', token: 'refresh-token-sorrel-1' },
    ],
    leaks: [],
  });
});

test('it renews once with the token it kept before nixie died, and revokes the newest', async () => {
  const ctx = await setupTest();

  ctx.holdNext('/inbox');

  const killed = await ctx.renewThenKill('/inbox');
  const finished = await ctx.finish('read');

  expect(ctx.readFinished(finished, killed)).toStrictEqual({
    exitCode: 0,
    wasEnded: [false],
    read: 'done',
    outcomes: ['confirmed'],
    sealed: 0,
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

test('it tells the provider once after nixie died between the remove and the revoke', async () => {
  const ctx = await setupTest();
  const killed = await ctx.removeThenKill('/holds/before-revoke', 'before-revoke');
  const finished = await ctx.finish('');

  expect(ctx.readFinished(finished, killed)).toStrictEqual({
    exitCode: 0,
    wasEnded: [],
    read: null,
    outcomes: ['confirmed'],
    sealed: 0,
    told: [
      { path: '/holds/before-revoke', token: null },
      { path: '/revoke', token: 'refresh-token-sorrel-1' },
    ],
    leaks: [],
  });
});

test('it tells the provider again after nixie died while the revoke went unanswered', async () => {
  const ctx = await setupTest();

  ctx.holdNext('/revoke');

  const killed = await ctx.removeThenKill('/revoke');
  const finished = await ctx.finish('');

  expect(ctx.readFinished(finished, killed)).toStrictEqual({
    exitCode: 0,
    wasEnded: [],
    read: null,
    outcomes: ['confirmed'],
    sealed: 0,
    told: [
      { path: '/revoke', token: 'refresh-token-sorrel-1' },
      { path: '/revoke', token: 'refresh-token-sorrel-1' },
    ],
    leaks: [],
  });
});

test('it tells the provider again and writes one removal after nixie died before writing the answer', async () => {
  const ctx = await setupTest();
  const killed = await ctx.removeThenKill('/holds/after-revoke', 'after-revoke');
  const finished = await ctx.finish('');

  expect(ctx.readFinished(finished, killed)).toStrictEqual({
    exitCode: 0,
    wasEnded: [],
    read: null,
    outcomes: ['confirmed'],
    sealed: 0,
    told: [
      { path: '/revoke', token: 'refresh-token-sorrel-1' },
      { path: '/holds/after-revoke', token: null },
      { path: '/revoke', token: 'refresh-token-sorrel-1' },
    ],
    leaks: [],
  });
});

test('it cuts a feed in flight when the remove commits', async () => {
  const ctx = await setupTest();
  const streamed = await ctx.stream();

  expect(streamed).toStrictEqual({
    exitCode: 0,
    feed: { first: 'data: first letter\n\n', next: 'Error: aborted' },
    leaks: [],
  });
});
