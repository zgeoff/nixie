import { expect, expectTypeOf, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fakeClock } from '@heynixie/fixtures';
import { z } from 'zod';
import { buildHeadlessCallers } from './build-headless-callers.ts';
import { startHeadless } from './start-headless.ts';

async function setupTest() {
  const clock = fakeClock('2030-04-08T08:00:00Z');
  const server = startHeadless(clock);

  const app = await server.ready;

  const headless = { ...buildHeadlessCallers(app, clock), outbox: server.outbox };

  return { clock, server, headless, hourMs: 60 * 60 * 1000 };
}

test('it sends one message on a clock tick and returns it from a typed query', async () => {
  const ctx = await setupTest();
  const before = await ctx.headless.caller.run((api) => api.mail.sent({}));

  ctx.clock.advance(ctx.hourMs);

  const tick = await ctx.headless.tick();
  const after = await ctx.headless.caller.run((api) => api.mail.sent({}));

  expect(before).toMatchObject({ kind: 'done', result: [] });

  expect(tick).toMatchObject({
    kind: 'done',
    steps: [{ operation: 'mail.send', outcome: 'done' }],
  });

  expect(after).toMatchObject({
    kind: 'done',
    result: [{ subject: 'Daily digest', sentAt: '2030-04-08T09:00:00.000Z' }],
  });

  expect(after.kind === 'done' && after.result).toStrictEqual([...ctx.headless.outbox.sent]);

  const report = await ctx.server.stop();

  expect(report.ok).toBe(true);
});

test('it types the query result from the mail schema', async () => {
  const ctx = await setupTest();
  const query = await ctx.headless.caller.run((api) => api.mail.sent({}));

  expectTypeOf(query).toExtend<{ kind: string }>();
  expectTypeOf<Extract<typeof query, { kind: 'done' }>['result'][number]['sentAt']>().toBeString();

  await ctx.server.stop();
});

test('it records each tick under the scheduler and each query under the owner', async () => {
  const ctx = await setupTest();

  ctx.clock.advance(ctx.hourMs);

  await ctx.headless.tick();

  ctx.clock.advance(ctx.hourMs);

  await ctx.headless.tick();

  const query = await ctx.headless.caller.run((api) => api.mail.sent({}));

  expect(query).toMatchObject({
    kind: 'done',
    result: [{ sentAt: '2030-04-08T09:00:00.000Z' }, { sentAt: '2030-04-08T10:00:00.000Z' }],
  });

  expect(ctx.headless.owner.activity({ actor: 'scheduler' })).toMatchObject([
    { operation: 'mail.send', outcome: 'done' },
    { operation: 'mail.send', outcome: 'done' },
  ]);

  expect(ctx.headless.owner.activity({ actor: 'owner' })).toMatchObject([
    { operation: 'mail.sent', outcome: 'done', at: '2030-04-08T10:00:00.000Z' },
  ]);

  await ctx.server.stop();
});

test('it fails a send from the owner caller and sends nothing', async () => {
  const ctx = await setupTest();

  const run = await ctx.headless.caller.run((api) =>
    api.mail.send({ to: 'someone@example.test', subject: 'Guess', body: 'Guess' }),
  );

  expect(run).toMatchObject({
    kind: 'stopped',
    steps: [{ operation: 'mail.send', outcome: 'failed' }],
  });

  expect(ctx.headless.outbox.sent).toStrictEqual([]);

  await ctx.server.stop();
});

test('it refuses a tick after stop and closes cleanly', async () => {
  const ctx = await setupTest();
  const report = await ctx.server.stop();

  expect(report).toStrictEqual({ ok: true, cleanupErrors: [] });

  const tick = await ctx.headless.tick();

  expect(tick).toStrictEqual({
    kind: 'stopped',
    steps: [],
    reason: 'not admitted: host is stopping',
  });
});

test('it reaches no model, harness, evaluator, chat or voice package', () => {
  const root = join(import.meta.dir, '../../..');

  const manifest = z.object({
    name: z.string(),
    dependencies: z.record(z.string(), z.string()).default({}),
  });

  const workspace = new Map<string, string[]>();

  for (const path of new Bun.Glob('{packages,distributions}/*/package.json').scanSync(root)) {
    const text = readFileSync(join(root, path), 'utf8');
    const parsed = manifest.parse(JSON.parse(text));

    workspace.set(parsed.name, Object.keys(parsed.dependencies));
  }

  const reached = ['@heynixie/distribution-headless'];

  for (const name of reached) {
    for (const dependency of workspace.get(name) ?? []) {
      if (!reached.includes(dependency)) {
        reached.push(dependency);
      }
    }
  }

  expect(reached.toSorted()).toStrictEqual([
    '@heynixie/core',
    '@heynixie/distribution-headless',
    '@heynixie/fixtures',
    '@heynixie/mail',
    '@heynixie/runtime',
    '@zgeoff/std',
    'zod',
  ]);
});
