import { expect, test } from 'bun:test';
import { waitForCondition } from '@heynixie/testing';
import { createTestClient, sendClientMessage, startInProcessNixie } from '../test-utils';
import type { InProcessNixieOptions } from '../test-utils/start-in-process-nixie';

async function setupTest(options: Pick<InProcessNixieOptions, 'taskDefinitions'> = {}) {
  const nixie = await startInProcessNixie({
    isGoogleOff: true,
    isMcpOff: true,
    isDevicesOff: true,
    isComputerOff: true,
    isCodeOff: true,
    hasStarterRules: false,
    ...options,
  });

  await nixie.waitForLogEvent('ready');

  const api = await createTestClient(nixie);

  const countOutcomes = async () => {
    const read = await api.client.conversation.read({ thread: 'conversation' });

    return read.records.filter((record) => record.kind === 'action.outcome').length;
  };

  const readTurnTexts = () =>
    nixie.guest.received.flatMap((received) =>
      received.frame.type === 'turn'
        ? [received.frame.input.map((message) => message.text).join('\n')]
        : [],
    );

  return { nixie, api, countOutcomes, readTurnTexts };
}

test('it shows the owner an approved task.define that the define refused as failed', async () => {
  const ctx = await setupTest();

  const trigger = {
    schedule: { repeat: { frequency: 'weekly', byDay: ['fri'], at: ['08:00'] }, zone: 'owner' },
  };

  ctx.nixie.guest.addReplies(
    {
      toolUses: [
        {
          name: 'task.define',
          input: { name: 'Water the tomatoes', brief: 'Water them.', trigger },
        },
        {
          name: 'task.define',
          input: { name: 'Water the tomatoes', brief: 'Water them well.', trigger },
        },
      ],
    },
    { text: 'I asked you first.' },
    { text: 'Done.' },
  );

  await sendClientMessage(ctx.api.client, { text: 'Hello there.' }, 'I asked you first.');

  const listed = await ctx.api.client.approvals.listItems();

  const proposalIDs = listed.items.map((item) => item.proposal.proposalID);

  await ctx.api.client.approvals.answerProposals({
    answers: listed.items.map((item) => ({
      proposalID: item.proposal.proposalID,
      actionHash: item.proposal.actionHash,
      choice: 'approve' as const,
      clientActionID: crypto.randomUUID(),
    })),
  });

  await waitForCondition(async () => (await ctx.countOutcomes()) === 2);

  const read = await ctx.api.client.approvals.readProposals({ proposalIDs });

  expect(read.proposals.map((proposal) => proposal.call)).toStrictEqual([
    { state: 'applied', reason: null },
    { state: 'failed', reason: 'the tool refused the call: ID_TAKEN' },
  ]);
});

test('it tells the next turn that the approved task.define failed, with the refusal it returned', async () => {
  const ctx = await setupTest({
    taskDefinitions: [
      {
        id: 'feed-the-cat',
        yaml: [
          'name: Feed the cat',
          'brief: Feed her.',
          'enabled: false',
          'trigger:',
          '  schedule:',
          '    every:',
          '      minutes: 1440',
          '',
        ].join('\n'),
        instructions: 'Check the water bowl.\n',
      },
    ],
  });

  const trigger = {
    schedule: { repeat: { frequency: 'weekly', byDay: ['fri'], at: ['08:00'] }, zone: 'owner' },
  };

  ctx.nixie.guest.addReplies(
    {
      toolUse: {
        name: 'task.define',
        input: { name: 'Feed the cat', brief: 'Feed her twice.', trigger },
      },
    },
    { text: 'I asked you first.' },
    { text: 'It was refused.' },
  );

  await sendClientMessage(ctx.api.client, { text: 'Hello there.' }, 'I asked you first.');

  const listed = await ctx.api.client.approvals.listItems();

  await ctx.api.client.approvals.answerProposals({
    answers: listed.items.map((item) => ({
      proposalID: item.proposal.proposalID,
      actionHash: item.proposal.actionHash,
      choice: 'approve' as const,
      clientActionID: crypto.randomUUID(),
    })),
  });

  await waitForCondition(() => ctx.readTurnTexts().length >= 2);

  const turn = ctx.readTurnTexts().at(1) ?? '';

  expect(turn).toIncludeMultiple([
    'failed: the call was refused.',
    'the tool refused the call: ID_TAKEN',
    '{"refused":{"code":"ID_TAKEN"}}',
  ]);
});
