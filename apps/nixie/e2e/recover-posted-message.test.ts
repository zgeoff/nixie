import { expect, test } from 'bun:test';
import { createTempDir } from '@zgeoff/testing/fs';
import invariant from 'tiny-invariant';
import { openTestThread } from '../src/test-utils/open-test-thread.ts';
import { readTestMessages } from '../src/test-utils/read-test-messages.ts';
import { createFaultNixie } from '../src/test-utils/recover/create-fault-nixie.ts';
import { waitForKill } from '../src/test-utils/recover/wait-for-kill.ts';

async function setupTest() {
  return { nixie: await createFaultNixie(createTempDir('recover-post').path) };
}

test.each([
  { faultPoint: 'before-commit:threads.delivered', kept: [] },
  { faultPoint: 'after-commit:threads.delivered', kept: ['Water the ferns.'] },
])(
  'it keeps a message once when nixie is killed at $faultPoint and the client sends it again',
  async (row) => {
    const ctx = await setupTest();

    await using opening = await ctx.nixie.start(null);

    const token = await ctx.nixie.enrol(opening);
    const thread = await openTestThread(ctx.nixie.connect(opening, token));

    await opening.stop();

    const message = {
      threadID: thread.threadID,
      membershipVersion: thread.membershipVersion,
      message: 'Water the ferns.',
    };

    await using first = await ctx.nixie.start(row.faultPoint);

    // not awaited yet, so a nixie that never answers still meets the kill's own deadline
    const sending = Promise.allSettled([
      ctx.nixie
        .connect(first, token)
        .act('conversation.send', message, { clientActionID: 'ferns' }),
    ]);

    await waitForKill(first, row.faultPoint);

    const [cut] = await sending;

    expect(cut.status).toBe('rejected');

    await using second = await ctx.nixie.start(null);

    const you = ctx.nixie.connect(second, token);

    const kept = await readTestMessages(you);

    expect(kept.value.map((entry) => entry.text)).toStrictEqual(['Good morning.', ...row.kept]);

    await you.act('conversation.send', message, { clientActionID: 'ferns' });

    const repeated = await readTestMessages(you);

    expect(repeated.value.map((entry) => entry.text)).toStrictEqual([
      'Good morning.',
      'Water the ferns.',
    ]);
  },
);

test.each([
  { faultPoint: 'before-commit:threads.delivered', kept: 0 },
  { faultPoint: 'after-commit:threads.delivered', kept: 1 },
])(
  'it opens a thread once when nixie is killed at $faultPoint and the client opens it again',
  async (row) => {
    const ctx = await setupTest();

    const message = { message: 'Water the ferns.' };

    await using first = await ctx.nixie.start(row.faultPoint);

    const token = await ctx.nixie.enrol(first);

    const opening = Promise.allSettled([
      ctx.nixie
        .connect(first, token)
        .act('conversation.create-thread', message, { clientActionID: 'ferns' }),
    ]);

    await waitForKill(first, row.faultPoint);

    const [cut] = await opening;

    expect(cut.status).toBe('rejected');

    await using second = await ctx.nixie.start(null);

    const you = ctx.nixie.connect(second, token);

    const before = await you.act('conversation.list', {});

    await you.act('conversation.create-thread', message, { clientActionID: 'ferns' });

    const after = await you.act('conversation.list', {});
    const read = await readTestMessages(you);

    invariant(before.kind === 'done' && after.kind === 'done', 'nixie lists its threads');

    expect({
      before: before.value.items.length,
      after: after.value.items.length,
      texts: read.value.map((entry) => entry.text),
    }).toStrictEqual({ before: row.kept, after: 1, texts: ['Water the ferns.'] });
  },
);
