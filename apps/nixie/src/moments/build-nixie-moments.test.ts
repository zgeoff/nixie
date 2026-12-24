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

    // The first match in the newest result of a tool of each pattern, by its id group.
    readShown: (tool: string, ...patterns: readonly RegExp[]) => {
      const result = readMessages().findLast((one) => one.role === 'result' && one.name === tool);

      invariant(result?.role === 'result', `the model read a result of ${tool}`);

      return patterns.map((pattern) => pattern.exec(result.text)?.groups?.['id'] ?? null);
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

  const [first = null, last = null] = ctx.readShown(
    'log_read',
    /(?<id>msg_[a-z0-9]{4})/u,
    /msg_[a-z0-9]{4}.*?(?<id>msg_[a-z0-9]{4})/su,
  );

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

test('it keeps a stretch that ends at a tool use, and shows a gap for a message of it that you forget', async () => {
  const ctx = await setupTest();

  const messageID = await ctx.turn(
    'The beans want shade.',
    { name: 'memory_remember', input: { subject: 'owner', text: 'The beans want shade.' } },
    'Noted.',
  );

  await ctx.turn('Find it.', { name: 'actions_list', input: {} }, 'One moment.');

  const [last = null] = ctx.readShown(
    'actions_list',
    /"shortID":"(?<id>act_[a-z0-9]{4})","operation":"memory\.remember"/u,
  );

  await ctx.turn('And the start.', { name: 'log_read', input: {} }, 'Nearly.');

  const [first = null] = ctx.readShown('log_read', /(?<id>msg_[a-z0-9]{4})/u);

  await ctx.turn(
    'Keep that.',
    { name: 'moments_keep', input: { first, last, title: 'The shady bed' } },
    'Kept.',
  );

  await ctx.you.act('conversation.forget', { messageID });

  const moment = await ctx.readOnlyMoment();

  expect(moment).toMatchObject({
    title: 'The shady bed',
    recordCount: 2,
    last: { subject: { type: 'kernel.action' } },
    entries: [
      { messageID, who: 'user', text: null },
      { name: 'memory_remember', outcome: 'done' },
    ],
  });
});
