import { expect, test } from 'bun:test';
import { findThreadInbox } from './find-thread-inbox.ts';
import type { ThreadInbox } from './types.ts';

function setupTest() {
  const received = { kind: 'accepted' as const, receipt: 'message-1' };
  const accepted = () => Promise.resolve(received);
  const main: ThreadInbox = { owns: (threadID) => threadID === 'main', deliver: accepted };
  const jobs: ThreadInbox = { owns: (threadID) => threadID.startsWith('jobs/'), deliver: accepted };

  return { main, jobs };
}

test('it finds the inbox that owns a job thread', () => {
  const ctx = setupTest();

  expect(findThreadInbox([ctx.main, ctx.jobs], 'jobs/job-1')).toBe(ctx.jobs);
});

test('it finds no inbox for a thread nobody owns', () => {
  const ctx = setupTest();

  expect(findThreadInbox([ctx.main, ctx.jobs], 'elsewhere')).toBeNull();
});

test('it throws when two inboxes own one thread', () => {
  const ctx = setupTest();

  expect(() => findThreadInbox([ctx.main, ctx.main], 'main')).toThrowWithMessage(
    Error,
    /2 inboxes own the thread main/u,
  );
});
