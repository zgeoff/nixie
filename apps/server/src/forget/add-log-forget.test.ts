import { expect, test } from 'bun:test';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { waitForCondition } from '@heynixie/testing';
import invariant from 'tiny-invariant';
import { createTestClient, sendClientMessage, startInProcessNixie } from '../test-utils';

function setupTest() {
  const options = {
    isGoogleOff: true,
    isDevicesOff: true,
    isMcpOff: true,
    isComputerOff: true,
    isCodeOff: true,
  };

  return {
    startAllowedForget: async () => {
      const nixie = await startInProcessNixie({
        ...options,
        hasStarterRules: false,
        beforeStart: async (files) => {
          const definitions = join(dirname(files.configPath), 'definitions');

          await writeFile(join(definitions, 'nixie.yaml'), 'format: 3\n');
          await mkdir(join(definitions, 'rules'));

          await writeFile(
            join(definitions, 'rules', 'start.yaml'),
            'allow-log-forget:\n  outcome: allow\n  tools: [forget.message]\n',
          );
        },
      });

      await nixie.waitForLogEvent('ready');

      const api = await createTestClient(nixie);

      nixie.guest.addReplies({ text: 'Noted.' });

      const sent = await sendClientMessage(
        api.client,
        { text: 'The shed key sits under the blue pot.' },
        'Noted.',
      );

      const target = sent.find((record) => record.kind === 'owner_message');

      invariant(target, 'the message is in the thread');

      return { nixie, api, target: target.sequence };
    },

    startStarterRulesForget: async () => {
      const nixie = await startInProcessNixie(options);
      const api = await createTestClient(nixie);

      nixie.guest.addReplies({ text: 'Noted.' });

      const sent = await sendClientMessage(
        api.client,
        { text: 'The shed key sits under the blue pot.' },
        'Noted.',
      );

      const target = sent.find((record) => record.kind === 'owner_message');

      invariant(target, 'the message is in the thread');

      return {
        nixie,
        api,
        target: target.sequence,
        readThread: async () => {
          const read = await api.client.conversation.read({ thread: 'conversation' });

          return read.records;
        },
      };
    },
  };
}

test('it removes the record with no approval when the rules allow the tool, and posts the notice', async () => {
  const base = setupTest();

  const ctx = await base.startAllowedForget();

  ctx.nixie.guest.addReplies(
    { toolUse: { name: 'forget.message', input: { record: String(ctx.target) } } },
    { text: 'Removed it.' },
  );

  await sendClientMessage(ctx.api.client, { text: 'Forget my first message.' }, 'Removed it.');

  const read = await ctx.api.client.conversation.read({ thread: 'conversation' });
  const listed = await ctx.api.client.approvals.listItems();

  expect(listed.items.filter((entry) => entry.body?.fields['kind'] !== undefined)).toStrictEqual(
    [],
  );

  expect(read.records.find((record) => record.sequence === ctx.target)?.isRemoved).toBe(true);

  expect(read.records.find((record) => record.removal !== undefined)?.removal).toStrictEqual({
    kind: 'owner_message',
    sequence: ctx.target,
    callSequence: expect.any(Number),
  });
});

test('it ends the turn that made the call, runs its step again on a rebuilt session, and forgets the record once', async () => {
  const base = setupTest();

  const ctx = await base.startAllowedForget();

  ctx.nixie.guest.addReplies(
    { toolUse: { name: 'forget.message', input: { record: String(ctx.target) } } },
    { text: 'Removed it.' },
  );

  await sendClientMessage(ctx.api.client, { text: 'Forget my first message.' }, 'Removed it.');

  const read = await ctx.api.client.conversation.read({ thread: 'conversation' });

  const kinds = read.records.map((record) => record.kind);
  const outcome = kinds.indexOf('action.outcome');
  const rebuilt = kinds.lastIndexOf('model.transcript_opened');
  const reply = kinds.lastIndexOf('model.reply');

  expect(kinds.filter((kind) => kind === 'erasure.started')).toHaveLength(1);
  expect(rebuilt).toBeGreaterThan(kinds.indexOf('erasure.finished'));
  expect(reply).toBeGreaterThan(rebuilt);
  expect(reply).toBeGreaterThan(outcome);
  expect(read.lastStepEnd?.kind).toBe('task.step_committed');
});

test('it asks first under the starter rules, with the record on the card, and removes it once you approve', async () => {
  const base = setupTest();

  const ctx = await base.startStarterRulesForget();

  ctx.nixie.guest.addReplies(
    { toolUse: { name: 'forget.message', input: { record: `#${String(ctx.target)}` } } },
    { text: 'I asked you first.' },
  );

  await sendClientMessage(
    ctx.api.client,
    { text: 'Forget my first message.' },
    'I asked you first.',
  );

  const listed = await ctx.api.client.approvals.listItems();

  const item = listed.items.find((entry) => entry.body?.fields['kind'] === 'owner_message');

  invariant(item, 'the call asks');

  await ctx.api.client.approvals.answerProposal({
    proposalID: item.proposal.proposalID,
    actionHash: item.proposal.actionHash,
    choice: 'approve',
    clientActionID: crypto.randomUUID(),
  });

  await waitForCondition(async () => {
    const records = await ctx.readThread();

    return records.some((record) => record.removal !== undefined);
  });

  const records = await ctx.readThread();

  expect(item.body?.fields).toStrictEqual({
    record: `#${String(ctx.target)}`,
    kind: 'owner_message',
    text: 'The shed key sits under the blue pot.',
    moments: '0',
    'memory items': '0',
  });

  expect(records.find((record) => record.sequence === ctx.target)).toStrictEqual({
    isRemoved: true,
    kind: 'owner_message',
    recordedAt: expect.toBeValidDate(),
    sequence: ctx.target,
    thread: 'conversation',
  });

  expect(
    records.filter((record) => record.forget !== undefined).map((record) => record.kind),
  ).toStrictEqual(['erasure.started', 'erasure.finished']);

  expect(records.find((record) => record.removal !== undefined)?.removal).toStrictEqual({
    kind: 'owner_message',
    sequence: ctx.target,
    callSequence: expect.any(Number),
  });
});
