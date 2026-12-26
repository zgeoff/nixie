import { expect, onTestFinished, test } from 'bun:test';
import { join } from 'node:path';
import { waitFor } from '@zgeoff/testing';
import { createTempDir } from '@zgeoff/testing/fs';
import { run, start } from '@zgeoff/testing/process';
import { z } from 'zod';

function setupTest() {
  const requests: { key: string | null; body: unknown }[] = [];
  const unexpected: string[] = [];

  // Never answers the first request, so nixie can only die waiting for it, and takes every later one.
  const answerRequest = async (request: Request): Promise<Response> => {
    const body: unknown = await request.json();

    requests.push({ key: request.headers.get('idempotency-key'), body });

    return requests.length === 1
      ? new Promise<Response>(() => {})
      : new Response(null, { status: 200 });
  };

  const refuseRequest = (request: Request): Response => {
    unexpected.push(`${request.method} ${new URL(request.url).pathname}`);

    return new Response(null, { status: 404 });
  };

  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    routes: { '/notes': { POST: answerRequest } },
    fetch: refuseRequest,
  });

  onTestFinished(async () => {
    await server.stop(true);
  });

  const command = [
    process.execPath,
    join(import.meta.dir, '..', 'src', 'test-utils', 'recover', 'run-send-program.ts'),
    join(createTempDir('recover-send').path, 'nixie.db'),
    server.url.href,
  ];

  return {
    requests,
    unexpected,
    startSending: () => start(command),
    runSending: async () => {
      const ended = await run(command, { timeoutMs: 8000 });

      const printed: unknown = JSON.parse(ended.stdout);

      return { exitCode: ended.exitCode, printed };
    },
  };
}

test('it sends again under the same key, and keeps one result, after a kill between the request and its answer', async () => {
  const ctx = setupTest();

  await using first = await ctx.startSending();

  await waitFor(
    () => {
      expect(ctx.unexpected).toStrictEqual([]);
      expect(ctx.requests, first.output()).toHaveLength(1);
    },
    { timeoutMs: 8000 },
  );

  const killed = await first.stop('SIGKILL');

  expect(killed).toBe(137);

  const second = await ctx.runSending();

  expect(second).toStrictEqual({
    exitCode: 0,
    printed: {
      result: {
        kind: 'sent',
        actionID: expect.any(String),
        outcome: { kind: 'done', sent: null, confirmedBy: null },
        sources: [{ type: 'post.record', id: expect.any(String) }],
      },
      recorded: expect.objectContaining({ kind: 'done', value: 1 }),
    },
  });

  const key = z.string().parse(ctx.requests[0]?.key);

  expect(ctx.requests).toStrictEqual([
    { key, body: { text: 'north' } },
    { key, body: { text: 'north' } },
  ]);

  expect(ctx.unexpected).toStrictEqual([]);
});
