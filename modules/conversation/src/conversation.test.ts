import { expect, test } from 'bun:test';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { conversation } from './conversation.ts';
import { pickDoneValue } from './test-utils/pick-done-value.ts';

async function setupTest() {
  const inbox = conversation();

  const testHost = await startTestHost({ features: [inbox.feature], startMs: 1_800_000_000_000 });

  return {
    owner: testHost.capability(),
    inbox: inbox.threadInbox('outbox'),
    deliverNotice: (threadID: string, key: string, text: string) =>
      testHost.write(inbox.feature, (tx) =>
        inbox
          .threadInbox('outbox')
          .deliver(tx.wired, threadID, { key, text, source: { type: 'outbox.notice', id: key } }),
      ),
  };
}

test.each([{ port: 'deliverFrom' as const }, { port: 'threadInbox' as const }])(
  'it refuses to make $port with a blank sender name',
  (testCase) => {
    expect(() => conversation()[testCase.port](' ')).toThrow();
  },
);

test('it declares only names, subjects, operations and kinds under its own prefix', () => {
  const feature = conversation().feature;

  expect({
    name: feature.name,
    subjects: Object.keys(feature.subjects),
    operations: Object.keys(feature.operations),
    kinds: feature.projections.flatMap((projection) => projection.kinds),
  }).toStrictEqual({
    name: 'conversation',
    subjects: ['message', 'context'],
    operations: ['conversation.post', 'conversation.read', 'conversation.forget'],
    kinds: ['conversation.posted', 'conversation.received', 'conversation.context-imported'],
  });
});

test('it names no particular sender or feature in its source', () => {
  const sources = readdirSync(import.meta.dir, { recursive: true, encoding: 'utf8' }).filter(
    (file) => file.endsWith('.ts') && !file.endsWith('.test.ts') && !file.startsWith('test-utils/'),
  );

  expect(sources).toContain('inbox/receive-message.ts');

  // The time library names 2 of its fields schedule and scheduledFor, which name no sender.
  expect(sources.map((file) => readFileSync(join(import.meta.dir, file), 'utf8'))).toSatisfyAll(
    (text: string) =>
      !/reminder|(?!\bschedule: \{|\bscheduledFor\b)schedul|notebook|garden|task|\bv1\b/iu.test(
        text,
      ),
  );
});

test('it depends only on the kernel and the agent layer among workspace packages', () => {
  const manifest: unknown = JSON.parse(
    readFileSync(join(import.meta.dir, '..', 'package.json'), 'utf8'),
  );

  expect(manifest).toMatchObject({
    dependencies: {
      '@heynixie/agent': 'workspace:*',
      '@heynixie/kernel': 'workspace:*',
      kysely: 'catalog:',
      zod: 'catalog:',
    },
    devDependencies: { '@heynixie/events': 'workspace:*', '@heynixie/storage': 'workspace:*' },
  });
});

test.each([
  { threadID: 'conversation', owns: true },
  { threadID: 'task-7', owns: false },
])('#threadInbox owns the thread $threadID: $owns', async (testCase) => {
  const ctx = await setupTest();

  expect(ctx.inbox.owns(testCase.threadID)).toBe(testCase.owns);
});

test('#threadInbox posts a late notice as its sender, once per key', async () => {
  const ctx = await setupTest();
  const first = await ctx.deliverNotice('conversation', 'notice/1', 'The shed door is shut');
  const repeat = await ctx.deliverNotice('conversation', 'notice/1', 'The shed door is shut');
  const read = await ctx.owner.act('conversation.read', {});

  expect({ first, repeat, messages: pickDoneValue(read) }).toStrictEqual({
    first: { kind: 'accepted', receipt: expect.any(String) },
    repeat: first,
    messages: [
      {
        messageID: expect.any(String),
        atMs: 1_800_000_000_000,
        author: { kind: 'sender', sender: 'outbox' },
        state: 'present',
        text: 'The shed door is shut',
      },
    ],
  });
});
