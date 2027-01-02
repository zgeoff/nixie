import { expect, test } from 'bun:test';
import type { NixieClient } from '@heynixie/contract';
import { createTempDir } from '@zgeoff/testing/fs';
import invariant from 'tiny-invariant';
import { postTestMessage } from '../src/test-utils/post-test-message.ts';
import { createFaultNixie } from '../src/test-utils/recover/create-fault-nixie.ts';
import { readAnsweredTurn } from '../src/test-utils/recover/read-answered-turn.ts';
import { startTurnModel } from '../src/test-utils/recover/start-turn-model.ts';
import { waitForKill } from '../src/test-utils/recover/wait-for-kill.ts';

async function setupTest() {
  const folder = createTempDir('recover-script').path;

  const model = await startTurnModel(
    folder,
    {
      name: 'execute',
      input: {
        code: `let count = 0;
          for (const length of [17, 2, 2]) {
            const read = await Promise.all(Array.from({ length }, () => nixie.time.now({})));
            count += read.length;
          }
          return 'read ' + count + ' times';`,
      },
    },
    'It is noon.',
  );

  const nixie = await createFaultNixie(folder, model.env);

  return {
    model,
    nixie,
    post: (you: NixieClient) => postTestMessage(you, { message: 'What time is it?' }),

    // How many reads nixie did, and how each script ended.
    readWork: async (you: NixieClient) => {
      const counts = { reads: 0, scripts: 0, hasSeveralPages: false };
      let afterSeq = 0;
      let hasMore = true;

      while (hasMore) {
        const page = await you.act('kernel.activity', { afterSeq, limit: 5 });

        invariant(page.kind === 'done', `the activity read ended ${page.kind}`);

        const operations = page.value.records.map((record) => record.operation);

        counts.reads += operations.filter((operation) => operation === 'time.now').length;
        counts.scripts += operations.filter((operation) => operation === 'scripts.run').length;
        counts.hasSeveralPages ||= page.value.hasMore;
        afterSeq = page.value.nextAfterSeq ?? afterSeq;
        hasMore = page.value.hasMore;
      }

      return counts;
    },
  };
}

test('it finishes queued reads after a kill, keeping one activity record per call', async () => {
  // Of the first 17 calls, one waits while 16 can run. Kill nixie after it keeps the first answers.
  const faultPoint = 'after-commit:scripts.heard';

  const ctx = await setupTest();

  await using first = await ctx.nixie.start(faultPoint);

  const token = await ctx.nixie.enrol(first);

  // the kill can cut the post too, and its own failure names the fault point
  const posting = Promise.allSettled([ctx.post(ctx.nixie.connect(first, token))]);

  await waitForKill(first, faultPoint);
  await posting;

  await using second = await ctx.nixie.start(null);

  const you = ctx.nixie.connect(second, token);

  const turn = await readAnsweredTurn(you);
  const work = await ctx.readWork(you);

  expect({ turn, work, told: JSON.stringify(ctx.model.requests.at(-1)) }).toStrictEqual({
    turn: { texts: ['What time is it?', 'It is noon.'], toolUses: ['done'] },
    work: { reads: 21, scripts: 1, hasSeveralPages: true },
    told: expect.stringContaining('read 21 times'),
  });
});
