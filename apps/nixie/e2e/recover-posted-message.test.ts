import { expect, test } from 'bun:test';
import type { NixieClient } from '@heynixie/contract';
import { createTempDir } from '@zgeoff/testing/fs';
import invariant from 'tiny-invariant';
import { postTestMessage } from '../src/test-utils/post-test-message.ts';
import { readTestMessages } from '../src/test-utils/read-test-messages.ts';
import { createFaultNixie } from '../src/test-utils/recover/create-fault-nixie.ts';
import { waitForKill } from '../src/test-utils/recover/wait-for-kill.ts';

async function setupTest() {
  return {
    nixie: await createFaultNixie(createTempDir('recover-post').path),
    post: (you: NixieClient) =>
      postTestMessage(you, { message: 'Water the ferns.' }, { clientActionID: 'ferns' }),
    readTexts: async (you: NixieClient) => {
      const read = await readTestMessages(you);

      invariant(read.kind === 'done', `nixie read no conversation: ${JSON.stringify(read)}`);

      return read.value.map((message) => message.text);
    },
  };
}

test.each([
  { faultPoint: 'before-commit:threads.delivered', kept: [] },
  { faultPoint: 'after-commit:threads.delivered', kept: ['Water the ferns.'] },
])(
  'it keeps a message once when nixie is killed at $faultPoint and the client posts it again',
  async (row) => {
    const ctx = await setupTest();

    await using first = await ctx.nixie.start(row.faultPoint);

    const token = await ctx.nixie.enrol(first);

    // not awaited yet, so a nixie that never answers still meets the kill's own deadline
    const posting = Promise.allSettled([ctx.post(ctx.nixie.connect(first, token))]);

    await waitForKill(first, row.faultPoint);

    const [cut] = await posting;

    expect(cut.status).toBe('rejected');

    await using second = await ctx.nixie.start(null);

    const you = ctx.nixie.connect(second, token);

    const kept = await ctx.readTexts(you);

    expect(kept).toStrictEqual([...row.kept]);

    await ctx.post(you);

    const repeated = await ctx.readTexts(you);

    expect(repeated).toStrictEqual(['Water the ferns.']);
  },
);
