import { expect, onTestFinished, test } from 'bun:test';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { makeReadListedSkills } from './make-read-listed-skills.ts';
import type { ThreadScope } from './make-thread-scope.ts';

async function setupTest(scope: ThreadScope) {
  const read = makeReadListedSkills({
    readScope: () => Promise.resolve(scope),
    readTaskSkills: () => Promise.resolve(['ferry-times']),
  });

  const host = await startTestHost({ features: [], actors: [{ id: 'owner', label: 'you' }] });

  onTestFinished(async () => {
    await host.host.stop({ graceMs: 0 });
  });

  return { read: (threadID: string) => host.host.readPorts((wired) => read(wired, threadID)) };
}

test('it lists every skill in a thread of the conversation', async () => {
  const ctx = await setupTest('conversation');
  const listed = await ctx.read('conversation-inbox/sailings');

  expect(listed).toBe('all');
});

test('it lists no skill in a blind review', async () => {
  const ctx = await setupTest('blind');
  const listed = await ctx.read('conversation-inbox/review');

  expect(listed).toStrictEqual([]);
});

test("it lists a task's own skills", async () => {
  const ctx = await setupTest('other');
  const listed = await ctx.read('task/ferry-watch');

  expect(listed).toStrictEqual(['ferry-times']);
});

test('it lists every skill in a call', async () => {
  const ctx = await setupTest('other');
  const listed = await ctx.read('calls/booking');

  expect(listed).toBe('all');
});
