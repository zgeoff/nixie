import { expect, mock, test } from 'bun:test';
import { countTextTokens } from '@heynixie/compaction';
import {
  buildMockSandboxSpec,
  buildStubGuestSandboxes,
  setupTestRecorder,
} from '@heynixie/sandbox/test-utils';
import { runTaskStep } from '@heynixie/tasks/task';
import { buildSeeder } from '../test-utils/build-seeder';
import { startTestTasks } from '../test-utils/start-test-tasks';
import { writeReplacedSession } from './write-replaced-session';

async function setupTest() {
  const tasks = await startTestTasks();
  const recorder = await setupTestRecorder();

  const stub = buildStubGuestSandboxes({
    recorder: recorder.recorder,
    countTokens: countTextTokens,
  });

  const seed = buildSeeder(tasks);

  return {
    context: tasks.context,
    adapter: stub.adapter,
    spec: buildMockSandboxSpec({ kind: 'conversation', owner: 'conversation' }),
    writeSessionBoundary: async (boundary: string) => {
      const step = await seed.conversationStep();

      await runTaskStep(tasks.context, step.claim, {
        runStep: () =>
          Promise.resolve({
            next: 'wait',
            records: [],
            acknowledged: [step.messageSequence],
            sessionBoundary: boundary,
          }),
        leaseMs: 60_000,
        logger: () => {},
        maxStepErrors: 3,
        retryDelayMs: 30_000,
        maxRetryDelayMs: 300_000,
      });
    },
  };
}

test('it carries only the session files the harness lists into the replacement sandbox', async () => {
  const ctx = await setupTest();
  const from = await ctx.adapter.create(ctx.spec);
  const to = await ctx.adapter.create(ctx.spec);

  const sessionID = crypto.randomUUID();

  await ctx.writeSessionBoundary(
    JSON.stringify({ harness: 'agent-sdk', sessionID, messageID: crypto.randomUUID() }),
  );

  await from.copyIn([
    {
      path: `/home/nixie/.claude/projects/-home-nixie-conversation/${sessionID}.jsonl`,
      content: new TextEncoder().encode('{"uuid":"a"}\n'),
    },
    {
      path: `/home/nixie/.claude/projects/-home-nixie-conversation/${sessionID}/tool-results/r1.txt`,
      content: new TextEncoder().encode('low tide 14:10\n'),
    },
    {
      path: `/home/nixie/.claude/projects/-home-nixie-conversation/${sessionID}/scratch/draft.txt`,
      content: new TextEncoder().encode('harbour map, second draft\n'),
    },
  ]);

  await writeReplacedSession({
    context: ctx.context,
    command: { argv: ['guest'], env: { HOME: '/home/nixie' } },
    listSessionFiles: (point) => [`${point.sessionID}.jsonl`, `${point.sessionID}/tool-results/`],
    log: mock(() => {}),
    replaced: [from],
    target: to,
  });

  const landed = await to.readFilePaths('/home/nixie/.claude/projects');

  expect(landed).toIncludeSameMembers([
    `-home-nixie-conversation/${sessionID}.jsonl`,
    `-home-nixie-conversation/${sessionID}/tool-results/r1.txt`,
  ]);
});

test('it leaves the target transcript alone and logs the failure when it cannot list the target', async () => {
  const ctx = await setupTest();
  const from = await ctx.adapter.create(ctx.spec);
  const to = await ctx.adapter.create(ctx.spec);

  const sessionID = crypto.randomUUID();
  const path = `/home/nixie/.claude/projects/-home-nixie-conversation/${sessionID}.jsonl`;

  await ctx.writeSessionBoundary(
    JSON.stringify({ harness: 'agent-sdk', sessionID, messageID: crypto.randomUUID() }),
  );

  await from.copyIn([{ path, content: new TextEncoder().encode('{"uuid":"older"}\n') }]);
  await to.copyIn([{ path, content: new TextEncoder().encode('{"uuid":"newer"}\n') }]);

  const log = mock(() => {});

  await writeReplacedSession({
    context: ctx.context,
    command: { argv: ['guest'], env: { HOME: '/home/nixie' } },
    listSessionFiles: (point) => [`${point.sessionID}.jsonl`],
    log,
    replaced: [from],
    target: { ...to, readFilePaths: () => Promise.reject(new Error('the listing timed out')) },
  });

  const [file] = await to.copyOut([path]);

  expect(new TextDecoder().decode(file?.content)).toBe('{"uuid":"newer"}\n');

  expect(log).toHaveBeenCalledWith('conversation.session_copy_failed', {
    toSandboxID: to.id,
    reason: `${from.id}: the listing timed out`,
  });
});

test('it carries nothing for a harness that keeps no session a new sandbox can resume', async () => {
  const ctx = await setupTest();
  const from = await ctx.adapter.create(ctx.spec);
  const to = await ctx.adapter.create(ctx.spec);

  const sessionID = crypto.randomUUID();

  await ctx.writeSessionBoundary(
    JSON.stringify({ harness: 'agent-sdk', sessionID, messageID: crypto.randomUUID() }),
  );

  await from.copyIn([
    {
      path: `/home/nixie/.claude/projects/-home-nixie-conversation/${sessionID}.jsonl`,
      content: new TextEncoder().encode('{"uuid":"a"}\n'),
    },
  ]);

  const log = mock(() => {});

  await writeReplacedSession({
    context: ctx.context,
    command: { argv: ['guest'], env: { HOME: '/home/nixie' } },
    listSessionFiles: null,
    log,
    replaced: [from],
    target: to,
  });

  const landed = await to.readFilePaths('/home/nixie/.claude/projects');

  expect(landed).toStrictEqual([]);
  expect(log).not.toHaveBeenCalled();
});
