import { expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readTableRows } from '@heynixie/store-sqlite/test-utils';
import { registerTestCleanup } from '@zgeoff/testing';
import { THREAD_APPROVALS_STORY } from './thread-approvals-story.ts';
import { writeStory } from './write-story.ts';

async function setupTest() {
  const folder = await mkdtemp(join(tmpdir(), 'nixie-thread-approval-story-'));

  registerTestCleanup(() => rm(folder, { recursive: true, force: true }));

  return { storyFolder: join(folder, 'story') };
}

test('it saves approval, replies, and membership changes in the same thread', async () => {
  const ctx = await setupTest();
  const story = await writeStory(ctx.storyFolder, THREAD_APPROVALS_STORY);

  const history = story.saved.reads.find((read) => read.operation === 'conversation.read-thread');
  const result = story.saved.reads.find((read) => read.operation === 'kernel.result');
  const beforeApproval = expect.stringContaining('The bulbs are on the top shelf.');
  const afterApproval = expect.stringContaining('I saved the count.');

  const replies = [
    expect.objectContaining({ text: beforeApproval }),
    expect.objectContaining({ text: afterApproval }),
  ];

  const kinds = readTableRows(story.dataPath, 'events_log').map((event) => event['kind']);

  const membershipEvents = [...new Set(kinds)]
    .filter(
      (kind) => kind === 'conversation.membership-closed' || kind === 'conversation.message-shared',
    )
    .toSorted();

  expect({ history: history?.output, result: result?.output, membershipEvents }).toStrictEqual({
    history: expect.objectContaining({ messages: expect.arrayContaining(replies) }),
    result: expect.objectContaining({ result: expect.objectContaining({ kind: 'done' }) }),
    membershipEvents: ['conversation.membership-closed', 'conversation.message-shared'],
  });
});
