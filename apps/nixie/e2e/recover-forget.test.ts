import { expect, test } from 'bun:test';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { EVENTS_OWNER } from '@heynixie/events';
import { openSqliteStore } from '@heynixie/store-sqlite';
import { createTempDir } from '@zgeoff/testing/fs';
import invariant from 'tiny-invariant';
import { createFaultNixie } from '../src/test-utils/recover/create-fault-nixie.ts';
import { waitForKill } from '../src/test-utils/recover/wait-for-kill.ts';

async function setupTest() {
  const folder = createTempDir('recover-forget').path;
  const dataPath = join(folder, 'nixie.db');

  return {
    nixie: await createFaultNixie(folder),

    // Reads the sealed payload of the message's event from the store of a nixie that has stopped.
    readSealedMessage: async (messageID: string) => {
      const opened = await openSqliteStore(dataPath, { onCommitHookError: () => {} });

      invariant(opened.kind === 'opened', `the store did not open: ${opened.kind}`);

      const event = await opened.store.withReadTransaction((tx) =>
        EVENTS_OWNER.toTables(tx)
          .selectFrom('events_log')
          .select('payload')
          .where('kind', '=', 'threads.delivered')
          .where('subject_id', '=', messageID)
          .executeTakeFirstOrThrow(),
      );

      await opened.store.close();

      invariant(event.payload !== null, 'the message has no sealed payload');

      return Buffer.from(event.payload);
    },

    // Looks in the data file and its log as they are on disk, since opening the store changes both.
    readHoldsBytes: (bytes: Buffer) =>
      [dataPath, `${dataPath}-wal`]
        .filter((path) => existsSync(path))
        .some((path) => readFileSync(path).includes(bytes)),
  };
}

test('it clears the sealed bytes of a message you forgot right before a kill, once it serves again', async () => {
  const ctx = await setupTest();

  const faultPoint = 'after-commit:events.erased';

  await using first = await ctx.nixie.start(null);

  const token = await ctx.nixie.enrol(first);

  const posted = await ctx.nixie
    .connect(first, token)
    .act('conversation.post', { text: 'Water the ferns.', key: 'ferns' });

  invariant(posted.kind === 'done', `nixie took no message: ${JSON.stringify(posted)}`);

  const messageID = posted.value.messageID;

  await first.stop();

  const sealed = await ctx.readSealedMessage(messageID);

  await using second = await ctx.nixie.start(faultPoint);

  // not awaited yet, so a nixie that never answers still meets the kill's own deadline
  const forgetting = Promise.allSettled([
    ctx.nixie.connect(second, token).act('conversation.forget', { messageID }),
  ]);

  await waitForKill(second, faultPoint);

  const [cut] = await forgetting;

  expect({ cut: cut.status, holdsSealed: ctx.readHoldsBytes(sealed) }).toStrictEqual({
    cut: 'rejected',
    holdsSealed: true,
  });

  await using third = await ctx.nixie.start(null);

  const holdsSealed = ctx.readHoldsBytes(sealed);

  const read = await ctx.nixie.connect(third, token).act('conversation.read', { messageID });

  invariant(read.kind === 'done', `nixie read no conversation: ${JSON.stringify(read)}`);

  expect({ holdsSealed, messages: read.value }).toStrictEqual({
    holdsSealed: false,
    messages: [
      { messageID, atMs: expect.any(Number), author: expect.any(Object), state: 'forgotten' },
    ],
  });
});
