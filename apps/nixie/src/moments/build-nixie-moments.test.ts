import { expect, test } from 'bun:test';
import type { ScriptedToolUse } from '@heynixie/agent/test-utils';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { startAssistantTestHost } from '../loop/test-utils/start-assistant-test-host.ts';

async function setupTest() {
  const testHost = await startAssistantTestHost([], { isStoreInMemory: true });

  const you = testHost.nixie.you;
  const scripted = testHost.scripted;
  const readMessages = () => scripted.requests.flatMap((request) => request.messages);

  return {
    you,
    advanceClock: testHost.advanceClock,
    readMessages,

    // The short IDs in the newest result of a tool, in order.
    readShortIDs: (tool: string, prefix: string) => {
      const result = readMessages().findLast((one) => one.role === 'result' && one.name === tool);

      invariant(result?.role === 'result', `the model read a result of ${tool}`);

      const shown = result.text.match(new RegExp(`${prefix}_[a-z0-9]{4}`, 'gu'));

      return [...new Set(shown)];
    },

    // One turn: your words, a tool that the model uses, and its reply. Returns your message's ID.
    turn: async (text: string, toolUse: ScriptedToolUse, reply: string) => {
      scripted.push({ toolUses: [toolUse] }, { text: reply });

      const posted = await you.act('conversation.post', { text });

      invariant(posted.kind === 'done', `your post ended ${posted.kind}`);

      await waitFor(async () => {
        const read = await you.act('conversation.read', {});

        const newest = read.kind === 'done' ? read.value.at(-1) : undefined;

        expect(newest).toMatchObject({ state: 'present', text: reply });
      });

      return posted.value.messageID;
    },
    readOnlyMoment: async () => {
      const found = await you.act('moments.find', {});

      invariant(found.kind === 'done', `the find ended ${found.kind}`);

      const [only] = found.value.moments;

      invariant(only !== undefined, 'the model kept a moment');

      const read = await you.act('moments.read', { momentID: only.momentID, include: 'all' });

      invariant(read.kind === 'done', `the read ended ${read.kind}`);

      return read.value;
    },
    readResultState: async (actionID: string) => {
      const read = await you.actByName('kernel.result', { actionID });

      return read.kind === 'done' ? JSON.stringify(read.value) : read.kind;
    },
  };
}

test('it keeps a stretch by the IDs that the model finds in the log, and still reads it whole after the results in it expired', async () => {
  const ctx = await setupTest();

  await ctx.turn(
    'The beans want shade.',
    { name: 'memory_remember', input: { subject: 'owner', text: 'The beans want shade.' } },
    'Noted.',
  );

  await ctx.turn('Keep that.', { name: 'log_read', input: {} }, 'One moment.');

  const [first = '', last = ''] = ctx.readShortIDs('log_read', 'msg');

  await ctx.turn(
    'Go on.',
    { name: 'moments_keep', input: { first, last, title: 'The beans want shade' } },
    'Kept.',
  );

  const before = await ctx.readOnlyMoment();

  ctx.advanceClock(400 * 24 * 60 * 60 * 1000);

  const [, toolUse] = before.entries;

  invariant(
    toolUse !== undefined && 'actionID' in toolUse && toolUse.actionID !== null,
    'a tool use',
  );

  const actionID = toolUse.actionID;

  await waitFor(async () => {
    const result = await ctx.readResultState(actionID);

    expect(result).toContain('expired');
  });

  const after = await ctx.readOnlyMoment();

  expect(before.entries).toMatchObject([
    { who: 'user', text: 'The beans want shade.' },
    { name: 'memory_remember', outcome: 'done', result: expect.stringContaining('mem_') },
    { who: 'assistant', text: 'Noted.' },
  ]);

  expect(after.entries).toStrictEqual(before.entries);
});
