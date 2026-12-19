// This file runs inside a checkout of nixie v1, against v1's packages, and never in this workspace.
// `bun run comparison:record-v1` copies it to apps/server/src/ there as a test file, runs it, and
// renders the requests it writes.
import { expect, onTestFinished, spyOn, test } from 'bun:test';
import { writeFile } from 'node:fs/promises';
// @boundaries-ignore a v1 package, which v1's server lists
import { setShortIDDrawer } from '@heynixie/db/database';
// @boundaries-ignore a v1 package, which v1's server lists
import { waitForCondition } from '@heynixie/testing';
// @boundaries-ignore a v1 package, which v1's server lists
import { loopHostFrameSchema } from '@heynixie/wire/loop';
// @boundaries-ignore v1's server lists it
import { createFakeClock } from '@zgeoff/testing/clock';
import invariant from 'tiny-invariant';
import { createTestClient } from './test-utils/create-test-client';
import { sendClientMessage } from './test-utils/send-client-message';
import { startInProcessNixie } from './test-utils/start-in-process-nixie';

// Two pictures of one pixel each, in two colours.
const SHELF_PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==';

const TRAY_PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

const PASTED = 'Broad beans: sow 5 cm deep, 15 cm apart.';
const TYPED = 'Here is the packet, and the shelf and the tray. ';

// The window is v1's default of 10,000,000 tokens, so this usage puts the next turn past the
// threshold, and the turn compacts first.
const OVER_THRESHOLD = {
  uncachedInputTokens: 9_000_000,
  cacheReadTokens: 0,
  cacheWrite5mTokens: 0,
  cacheWrite1hTokens: 0,
  outputTokens: 20,
};

test('it records every request that v1 sends the model through the comparison conversation', async () => {
  const frames: unknown[] = [];

  // Where each step of the script starts, as the number of requests sent before it, so the
  // comparison lines up v1's requests with v2's step by step.
  const steps: { readonly name: string; readonly firstRequest: number }[] = [];

  const startStep = (name: string) => {
    steps.push({
      name,
      firstRequest: frames.filter(
        (frame) =>
          typeof frame === 'object' &&
          frame !== null &&
          'type' in frame &&
          frame.type === 'request',
      ).length,
    });
  };

  const parseFrame = loopHostFrameSchema.parse.bind(loopHostFrameSchema);

  // The stand-in guest parses each frame the host sends it, so every request passes through here.
  spyOn(loopHostFrameSchema, 'parse').mockImplementation((value: unknown) => {
    frames.push(value);

    return parseFrame(value);
  });

  // Short IDs that count up in a shape the masker finds. UUIDs stay random, because v1's store
  // refuses some that count up, and the masker finds those too.
  const draws = { count: 0 };

  setShortIDDrawer(() => {
    draws.count += 1;

    return `zq${String(draws.count).padStart(8, '0')}`;
  });

  onTestFinished(() => {
    setShortIDDrawer(null);
  });

  const clock = createFakeClock({ startMs: Date.parse('2027-05-08T07:00:00Z') });

  const nixie = await startInProcessNixie({
    clock,
    features: ['code'],
    extraRulesText: 'ask-memory-writes:\n  outcome: ask\n  effects: [memory_write]\n',
  });

  const api = await createTestClient(nixie);

  const addConversationReplies = (...replies: Parameters<typeof nixie.guest.addReplies>) => {
    nixie.guest.addKindReplies('conversation', ...replies);
  };

  const waitForReply = (text: string) =>
    waitForCondition(async () => {
      const read = await api.client.conversation.read({ thread: 'conversation' });

      return read.records.some(
        (record) => record.kind === 'model.reply' && record.message?.text === text,
      );
    });

  const readPendingProposal = async () => {
    const listed = await api.client.approvals.listItems();

    const pending = listed.items.find((item) => item.proposal.state === 'pending');

    invariant(pending, 'a proposal waits');

    return pending.proposal;
  };

  // A memory write cites the message by the number the model reads, which is the same on every
  // run of one v1 commit.
  startStep('a pasted text and pictures, and a memory write that asks');

  addConversationReplies(
    {
      toolUse: {
        name: 'memory.remember',
        input: {
          gist: 'Broad beans go 5 cm deep',
          topic: 'garden',
          text: 'Broad beans are sown 5 cm deep and 15 cm apart.',
          eventIDs: ['11'],
        },
      },
    },
    { text: 'I asked you before I keep the depth.' },
  );

  const first = await api.client.conversation.send({
    clientMessageId: crypto.randomUUID(),
    spans: [
      { start: 0, end: TYPED.length, source: 'typed' },
      { start: TYPED.length, end: TYPED.length + PASTED.length, source: 'pasted' },
    ],
    text: `${TYPED}${PASTED}`,
    thread: 'conversation',
    images: [
      new File([Buffer.from(SHELF_PNG, 'base64')], 'shelf.png', { type: 'image/png' }),
      new File([Buffer.from(TRAY_PNG, 'base64')], 'tray.png', { type: 'image/png' }),
    ],
  });

  await waitForReply('I asked you before I keep the depth.');

  startStep('a late answer');

  const asked = await readPendingProposal();

  addConversationReplies({ text: 'The depth is kept.' });

  await api.client.approvals.answerProposal({
    proposalID: asked.proposalID,
    actionHash: asked.actionHash,
    choice: 'approve',
    clientActionID: crypto.randomUUID(),
  });

  await waitForReply('The depth is kept.');

  startStep('a reminder');

  addConversationReplies(
    {
      toolUse: {
        name: 'reminder.set',
        input: {
          name: 'Water the beans',
          note: 'Water the broad beans.',
          trigger: { at: '2027-05-08T08:00:00Z' },
        },
      },
    },
    { text: 'I will remind you at six.' },
  );

  await sendClientMessage(
    api.client,
    { text: 'Remind me to water the beans at six.' },
    'I will remind you at six.',
  );

  startStep('a search');

  addConversationReplies(
    { toolUse: { name: 'memory.recall', input: { query: 'broad beans' } } },
    { text: 'Five centimetres.' },
  );

  await sendClientMessage(api.client, { text: 'How deep do the beans go?' }, 'Five centimetres.');

  startStep('a question put off');

  addConversationReplies(
    {
      toolUse: {
        name: 'memory.remember',
        input: {
          gist: 'The shed key is under the blue pot',
          topic: 'home',
          text: 'The shed key is kept under the blue pot by the door.',
          eventIDs: ['87'],
        },
      },
    },
    { text: 'I asked you before I keep where the key is.' },
  );

  await sendClientMessage(
    api.client,
    { text: 'The shed key is under the blue pot.' },
    'I asked you before I keep where the key is.',
  );

  const putOff = await readPendingProposal();

  await api.client.approvals.answerProposal({
    proposalID: putOff.proposalID,
    actionHash: putOff.actionHash,
    choice: 'defer',
    deferUntil: new Date(Date.parse('2027-05-08T21:00:00Z')),
    clientActionID: crypto.randomUUID(),
  });

  startStep('a task, whose report wakes the conversation');

  addConversationReplies(
    {
      toolUse: {
        name: 'task.start',
        input: { name: 'Seed count', brief: 'Count the seed packets on the shelf.' },
      },
    },
    { text: 'Passed to the Seed count task.' },
    { text: 'The shelf holds twelve packets.' },
  );

  nixie.guest.addKindReplies(
    'worker',
    {
      toolUse: {
        name: 'task.message',
        input: { to: 'conversation', kind: 'report', body: 'The shelf holds 12 packets.' },
      },
    },
    { text: 'Reported.' },
  );

  await sendClientMessage(
    api.client,
    { text: 'How many seed packets are on the shelf?' },
    'Passed to the Seed count task.',
  );

  await waitForReply('The shelf holds twelve packets.');

  startStep('the reminder rings');
  addConversationReplies({ text: 'Time to water the beans.' });

  clock.advance(60 * 60_000);

  await waitForReply('Time to water the beans.');

  startStep('a forget of the first message');

  await api.client.conversation.forget({
    clientActionID: crypto.randomUUID(),
    sequence: first.sequence,
    thread: 'conversation',
  });

  startStep('a turn that puts the next one past the threshold');
  addConversationReplies({ text: 'Watered.', usage: OVER_THRESHOLD });

  await sendClientMessage(api.client, { text: 'I watered them.' }, 'Watered.');

  startStep("a compaction, then the turn's answer");

  addConversationReplies(
    { text: 'You asked about broad beans, the shed key and the seed packets.' },
    { text: 'Tomorrow is dry.' },
  );

  await sendClientMessage(api.client, { text: 'Will it rain tomorrow?' }, 'Tomorrow is dry.');

  const out = process.env['NIXIE_COMPARISON_OUT'];

  invariant(out, 'NIXIE_COMPARISON_OUT names the file for the frames');

  await writeFile(out, JSON.stringify({ steps, frames }));

  expect(frames.length).toBeGreaterThan(0);
});
