import { expect, onTestFinished, test } from 'bun:test';
import { chmodSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  createNodePullRequestHost,
  createNodeRepoHost,
  createRepoState,
  makeProcessSupervisorPort,
  runSupervisorProcess,
} from '@wringer/core';
import { runCLI } from '@wringer/gunshi';
import { updateEnv } from '@zgeoff/testing';
import { createTempDir } from '@zgeoff/testing/fs';
import { createGitRepo, readGitEnv } from '@zgeoff/testing/git';
import { z } from 'zod';
import { createVerifyRegistry } from './create-verify-registry.ts';

// The prod target on a kubectl that answers for a nixie with this health, and on an address that
// answers from a loopback server and keeps each request but the health probe.
async function setupTest() {
  const stack = new AsyncDisposableStack();

  // registered before the folders' own cleanup, because a detach reads the run from the repo
  onTestFinished(() => stack.disposeAsync());

  const folder = createTempDir('nixie-verify-prod').path;
  const binPath = join(folder, 'bin');
  const requests: string[] = [];

  const answerRequest = (request: Request): Response => {
    const path = new URL(request.url).pathname;

    if (path === '/health/ready') {
      return Response.json({ status: 'ready' });
    }

    requests.push(`${request.method} ${path}`);

    return Response.json({
      json: {
        kind: 'done',
        actionID: 'act',
        value: { items: [{ threadID: 'orchard', subject: 'The steps are wet.' }], next: null },
      },
    });
  };

  const server = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: answerRequest });

  stack.defer(() => server.stop(true));

  const repo = await createGitRepo(readGitEnv(folder), [
    { message: 'feat: start', files: { 'readme.txt': 'a shed\n' } },
  ]);

  mkdirSync(binPath);

  const writeKubectl = (health: string, log: string): void => {
    const image = `ghcr.io/zgeoff/nixie:1.2.3@sha256:${'a'.repeat(64)}`;
    const spec = { containers: [{ name: 'nixie', image }] };

    const pod = {
      metadata: { labels: { 'controller-revision-hash': 'green' } },
      spec,
      status: { conditions: [{ type: 'Ready', status: 'True' }] },
    };

    const statefulSet = {
      metadata: { generation: 4 },
      spec: { template: { spec } },
      status: { observedGeneration: 4, currentRevision: 'green', updateRevision: 'green' },
    };

    writeFileSync(
      join(binPath, 'kubectl'),
      [
        '#!/bin/sh',
        'case "$*" in',
        `  *"get pod nixie-0"*) echo '${JSON.stringify(pod)}';;`,
        `  *"get statefulset nixie"*) echo '${JSON.stringify(statefulSet)}';;`,
        `  *"get --raw"*) echo '{"status":"${health}"}';;`,
        `  *"logs nixie-0"*) echo '${log}';;`,
        '  *) exit 1;;',
        'esac',
        '',
      ].join('\n'),
    );

    chmodSync(join(binPath, 'kubectl'), 0o755);
  };

  updateEnv('PATH', `${binPath}:${process.env['PATH'] ?? ''}`);
  updateEnv('NIXIE_PROD_URL', server.url.origin);
  updateEnv('NIXIE_PROD_KUBECONFIG', join(folder, 'kubeconfig.yaml'));
  updateEnv('NIXIE_PROD_TOKEN', 'an-invented-token-that-only-reads');

  const registry = createVerifyRegistry(process.env);

  // The supervisor runs as its own process, so it starts the repo's verify script, as the CLI does.
  const selfCommand = [process.execPath, join(import.meta.dir, 'verify.ts')];

  const envelope = z.looseObject({
    ok: z.boolean(),
    data: z.unknown(),
    error: z.looseObject({ code: z.string(), message: z.string() }).nullable(),
  });

  const run = async (args: readonly string[]) => {
    // exec passes on each word after --, so the target flag goes before it
    const end = args.includes('--') ? args.indexOf('--') : args.length;
    const written: string[] = [];

    const exitCode = await runCLI(registry, {
      argv: [...args.slice(0, end), '--target', 'prod', ...args.slice(end)],
      cwd: repo.path,
      env: process.env,
      writeStdout: (text) => {
        written.push(text);
      },
      writeStderr: () => {},
      readRepoRoot: () => Promise.resolve(repo.path),
      openRepo: (repoRoot) => ({
        state: createRepoState(repoRoot, registry.stateDir),
        repoHost: createNodeRepoHost(),
        pullRequests: createNodePullRequestHost(repoRoot),
        supervisor: makeProcessSupervisorPort({
          selfCommand,
          root: repoRoot,
          stateDir: registry.stateDir,
        }),
      }),
      runSupervisor: runSupervisorProcess,
    });

    const lastLine = written.join('').trim().split('\n').at(-1) ?? '';

    return { exitCode, ...envelope.parse(JSON.parse(lastLine)) };
  };

  // An attached run keeps a supervisor that writes into the repo until detach.
  stack.defer(async () => {
    await run(['detach']);
  });

  return { requests, run, writeKubectl };
}

test('it passes the doctor on a ready nixie', async () => {
  const ctx = await setupTest();

  ctx.writeKubectl('ready', '{"event":"nixie.running"}');

  await ctx.run(['attach']);

  const doctor = await ctx.run(['doctor']);

  expect({ exitCode: doctor.exitCode, error: doctor.error }).toStrictEqual({
    exitCode: 0,
    error: null,
  });
});

test('it fails the doctor and names the part that is down', async () => {
  const ctx = await setupTest();

  ctx.writeKubectl(
    'degraded',
    '{"event":"health.part_unready","level":"warn","part":"models","reason":"no model answers"}',
  );

  await ctx.run(['attach']);

  const doctor = await ctx.run(['doctor']);

  expect(doctor).toMatchObject({
    ok: false,
    data: {
      passed: false,
      results: expect.arrayContaining([
        expect.objectContaining({
          name: 'prod-health',
          status: 'failed',
          message: 'nixie reports degraded: models (no model answers)',
        }),
      ]),
    },
  });
});

test('it names no part as down once nixie is ready again', async () => {
  const ctx = await setupTest();

  ctx.writeKubectl(
    'ready',
    '{"event":"health.part_unready","level":"warn","part":"models","reason":"no model answers"}',
  );

  await ctx.run(['attach']);

  const health = await ctx.run(['prod', 'health']);

  expect(health.data).toStrictEqual({ status: 'ready', downParts: [] });
});

test('it reads that the mailbox is read, and that no read failed since the check mail went', async () => {
  const ctx = await setupTest();

  ctx.writeKubectl(
    'ready',
    '{"time":"2026-01-05T08:00:00.000Z","event":"trigger_source.health","source":"mail","health":"running"}',
  );

  await ctx.run(['attach']);

  const mail = await ctx.run(['prod', 'mail', '--since', '2026-01-05T09:00:00.000Z']);

  expect(mail.data).toStrictEqual({ health: 'running', failedReads: 0 });
});

test('it fails on a read of the mailbox that failed since the check mail went, and prints no word of its reason', async () => {
  const ctx = await setupTest();

  ctx.writeKubectl(
    'ready',
    '{"time":"2026-01-05T09:05:00.000Z","event":"mail.host_read_failed","level":"error","reason":"no room for the mail of sam@seeds.example"}',
  );

  await ctx.run(['attach']);

  const mail = await ctx.run(['prod', 'mail', '--since', '2026-01-05T09:00:00.000Z']);

  expect({
    code: mail.error?.code,
    printsReason: JSON.stringify(mail).includes('no room'),
  }).toStrictEqual({ code: 'check-failed', printsReason: false });
});

test('it refuses to judge the mailbox within a minute of the check mail', async () => {
  const ctx = await setupTest();

  ctx.writeKubectl('ready', '{"event":"nixie.running"}');

  await ctx.run(['attach']);

  const mail = await ctx.run([
    'prod',
    'mail',
    '--since',
    new Date(Date.now() - 45_000).toISOString(),
  ]);

  expect(mail.error).toMatchObject({
    code: 'usage',
    message: expect.stringContaining('fewer than 2 reads'),
  });
});

test('it counts the latest threads with one read and keeps their titles private', async () => {
  const ctx = await setupTest();

  ctx.writeKubectl('ready', '{"event":"nixie.running"}');

  await ctx.run(['attach']);

  const read = await ctx.run(['prod', 'threads']);

  expect({ data: read.data, requests: ctx.requests }).toStrictEqual({
    data: { threadCount: 1 },
    requests: ['POST /rpc/operations/act'],
  });
});

test.each([
  ['a write action', ['action', 'advance-clock', '--minutes', '5']],
  ['a raw exec', ['exec', '--', 'ls']],
  [
    'a message sent by hand',
    ['http', 'request', '--method', 'POST', '--path', '/rpc/operations/act', '--body', '{}'],
  ],
  [
    'the same message on a path written another way',
    ['http', 'request', '--method', 'POST', '--path', '/health/../rpc//operations/act'],
  ],
  [
    'the same message under another method',
    ['http', 'request', '--method', 'PUT', '--path', '/rpc/operations/act'],
  ],
])('it refuses %s with exit 3, and nixie receives nothing', async (_name, args) => {
  const ctx = await setupTest();

  ctx.writeKubectl('ready', '{"event":"nixie.running"}');

  await ctx.run(['attach']);
  await ctx.run(['doctor']);

  const refused = await ctx.run(args);

  expect({
    exitCode: refused.exitCode,
    code: refused.error?.code,
    requests: ctx.requests,
  }).toStrictEqual({ exitCode: 3, code: 'read-only', requests: [] });
});
