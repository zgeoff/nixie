import { expect, onTestFinished, test } from 'bun:test';
import {
  connectTestGoogle,
  createTestClient,
  makeHasTool,
  runOracle,
  startE2ENixie,
  startFakeGoogleSite,
} from '@heynixie/server/test-utils';
import { ORPCError } from '@orpc/client';
import { waitFor } from '@zgeoff/testing';

interface SentMail {
  readonly text: string;
  readonly html?: string;
}

async function setupTest() {
  const google = await startFakeGoogleSite();

  onTestFinished(() => google.stop());

  const nixie = await startE2ENixie({
    googleURL: google.url,
    googleAPI: google.api,
    isCheckerScripted: true,
  });

  const isConversationTurn = makeHasTool('mcp__nixie__gmail_send');

  // a mail to a stranger that the user's words do not cover, so it waits on its card
  const askForSend = async (input: SentMail) => {
    const process = nixie.harness.start();

    const api = await createTestClient(process);

    await nixie.waitForQueueCheck();

    await connectTestGoogle(api);

    nixie.checkerModel.addReplies({
      toolUse: { name: 'StructuredOutput', input: { verdict: 'not_asserted', reason: 'No.' } },
    });

    nixie.model.addReplies(
      {
        when: isConversationTurn,
        toolUse: {
          name: 'mcp__nixie__gmail_send',
          input: { to: ['sam@example.org'], subject: 'Plum notes', ...input },
        },
      },
      { when: isConversationTurn, text: 'I asked first.' },
    );

    void process.request('sendMessage', {
      thread: 'conversation',
      text: 'Email sam@example.org the plum notes.',
    });

    const listed = await waitFor(async () => {
      const items = await api.client.approvals.listItems();

      expect(items.items).toHaveLength(1);

      return items.items;
    });

    const [item] = listed;

    if (item === undefined) {
      throw new Error('the send left no card');
    }

    return { process, api, item };
  };

  const waitForOutcome = () =>
    nixie.waitForRecord(
      (record) =>
        record.kind === 'action.outcome' &&
        record.thread === 'conversation' &&
        record.payload['tool'] === 'gmail.send',
    );

  return { google, nixie, askForSend, waitForOutcome, isConversationTurn };
}

test('it sends the subject and text that the user edited on the card and gives them back as edited', async () => {
  const ctx = await setupTest();
  const asked = await ctx.askForSend({ text: 'The notes are attached.' });

  ctx.nixie.model.addReplies({ when: ctx.isConversationTurn, text: 'It was sent.' });

  await asked.api.client.approvals.answerProposal({
    proposalID: asked.item.proposal.proposalID,
    actionHash: asked.item.proposal.actionHash,
    choice: 'approve',
    mail: { subject: 'Plum notes, revised', text: 'The revised notes are attached.' },
    clientActionID: crypto.randomUUID(),
  });

  const outcome = await ctx.waitForOutcome();

  const seen = await waitFor(() => {
    const bodies = ctx.nixie.model.requests.map((request) => JSON.stringify(request.body));

    expect(bodies).toSatisfyAny((body: string) => body.includes('Plum notes, revised'));

    return true;
  });

  const [sent] = ctx.google.gmail.sent;

  await ctx.nixie.waitForRecord((record) => record.stepKey === 'conversation:2');

  const records = await ctx.nixie.readRecords();

  await asked.process.kill();

  const oracle = await runOracle(ctx.nixie);

  expect({
    status: outcome.payload['status'],
    subject: sent?.headers.find(([name]) => name === 'Subject')?.[1],
    text: sent === undefined ? '' : new TextDecoder().decode(sent.root.bytes),
    count: ctx.google.gmail.sent.length,
    resultSeen: seen,
    card: { fields: asked.item.body.fields, mailEdit: asked.item.body.mailEdit },
    queuedCount: records.filter(
      (record) => record.kind === 'action.queued' && record.thread === 'conversation',
    ).length,
  }).toStrictEqual({
    status: 'done',
    subject: 'Plum notes, revised',
    text: 'The revised notes are attached.',
    count: 1,
    resultSeen: true,
    card: {
      fields: expect.objectContaining({ subject: 'Plum notes', text: 'The notes are attached.' }),
      mailEdit: { subject: true },
    },
    queuedCount: 1,
  });

  expect(oracle).toStrictEqual({
    repeatedStepKeys: [],
    repeatedActions: [],
    strayCalls: [],
    strayReplies: [],
    heldLeases: [],
    unreadyTasks: [],
    changedEndStates: [],
    projectionDrift: [],
  });
});

test('it records the hash of the edited call, apart from the hash that the action queued under', async () => {
  const ctx = await setupTest();
  const asked = await ctx.askForSend({ text: 'The notes are attached.' });

  ctx.nixie.model.addReplies({ when: ctx.isConversationTurn, text: 'It was sent.' });

  await asked.api.client.approvals.answerProposal({
    proposalID: asked.item.proposal.proposalID,
    actionHash: asked.item.proposal.actionHash,
    choice: 'approve',
    mail: { text: 'Shorter notes.' },
    clientActionID: crypto.randomUUID(),
  });

  await ctx.waitForOutcome();

  const records = await ctx.nixie.readRecords();

  const answered = records.find((record) => record.kind === 'policy.action_answered');

  const queued = records.find(
    (record) => record.kind === 'action.queued' && record.thread === 'conversation',
  );

  expect({
    editedHash: answered?.payload['editedActionHash'],
    queuedHash: queued?.payload['actionHash'],
  }).toStrictEqual({
    editedHash: expect.stringMatching(/^[0-9a-f]{64}$/u),
    queuedHash: asked.item.proposal.actionHash,
  });
});

test('it sends only the approved mail once when nixie dies after Gmail took it and before the outcome commits', async () => {
  const ctx = await setupTest();
  const asked = await ctx.askForSend({ text: 'The notes are attached.' });

  await asked.process.request('arm', { point: 'attempt.result.before' });

  const answering = asked.api.client.approvals.answerProposal({
    proposalID: asked.item.proposal.proposalID,
    actionHash: asked.item.proposal.actionHash,
    choice: 'approve',
    mail: { subject: 'Plum notes, revised', text: 'The revised notes are attached.' },
    clientActionID: crypto.randomUUID(),
  });

  void Promise.allSettled([answering]);

  await asked.process.waitForArrival('attempt.result.before');
  await asked.process.kill();

  ctx.nixie.model.addReplies({ when: ctx.isConversationTurn, text: 'It was sent.' });

  const second = ctx.nixie.harness.start();

  await second.ready;

  await ctx.nixie.waitForQueueCheck();

  // the check of an unknown send runs once the connector's trust time of 5 minutes has passed
  const outcome = await ctx.nixie.advanceUntilRecord(
    60_000,
    8,
    (record) =>
      record.kind === 'action.outcome' &&
      record.thread === 'conversation' &&
      record.payload['tool'] === 'gmail.send',
  );

  await second.kill();

  const records = await ctx.nixie.readRecords();
  const oracle = await runOracle(ctx.nixie);

  expect({
    status: outcome.payload['status'],
    subjects: ctx.google.gmail.sent.map(
      (mail) => mail.headers.find(([name]) => name === 'Subject')?.[1],
    ),
    queued: records.filter(
      (record) => record.kind === 'action.queued' && record.thread === 'conversation',
    ).length,
  }).toStrictEqual({ status: 'done', subjects: ['Plum notes, revised'], queued: 1 });

  expect(oracle).toStrictEqual({
    repeatedStepKeys: [],
    repeatedActions: [],
    strayCalls: [],
    strayReplies: [],
    heldLeases: [],
    unreadyTasks: [],
    changedEndStates: [],
    projectionDrift: [],
  });
});

test('it drops the HTML body of a mail whose text the user edited', async () => {
  const ctx = await setupTest();
  const asked = await ctx.askForSend({ text: 'The notes.', html: '<p>The notes.</p>' });

  ctx.nixie.model.addReplies({ when: ctx.isConversationTurn, text: 'It was sent.' });

  await asked.api.client.approvals.answerProposal({
    proposalID: asked.item.proposal.proposalID,
    actionHash: asked.item.proposal.actionHash,
    choice: 'approve',
    mail: { text: 'Shorter notes.' },
    clientActionID: crypto.randomUUID(),
  });

  await ctx.waitForOutcome();

  expect({
    mimeType: ctx.google.gmail.sent[0]?.root.mimeType,
    card: { html: asked.item.body.html, fields: asked.item.body.fields },
  }).toStrictEqual({
    mimeType: 'text/plain',
    card: {
      html: '<p>The notes.</p>',
      fields: expect.not.objectContaining({ html: expect.anything() }),
    },
  });
});

test('it sends the mail as written when the edit equals the card, and gives edited as null', async () => {
  const ctx = await setupTest();
  const asked = await ctx.askForSend({ text: 'The notes.', html: '<p>The notes.</p>' });

  ctx.nixie.model.addReplies({ when: ctx.isConversationTurn, text: 'It was sent.' });

  await asked.api.client.approvals.answerProposal({
    proposalID: asked.item.proposal.proposalID,
    actionHash: asked.item.proposal.actionHash,
    choice: 'approve',
    mail: { subject: 'Plum notes', text: 'The notes.' },
    clientActionID: crypto.randomUUID(),
  });

  await ctx.waitForOutcome();

  const records = await ctx.nixie.readRecords();

  const answered = records.find((record) => record.kind === 'policy.action_answered');

  expect({
    mimeType: ctx.google.gmail.sent[0]?.root.mimeType,
    subject: ctx.google.gmail.sent[0]?.headers.find(([name]) => name === 'Subject')?.[1],
    editedHash: answered?.payload['editedActionHash'],
  }).toStrictEqual({
    mimeType: 'multipart/alternative',
    subject: 'Plum notes',
    editedHash: undefined,
  });
});

test('it queues nothing for an edit that the limits, a decline or a stale card refuse', async () => {
  const ctx = await setupTest();
  const asked = await ctx.askForSend({ text: 'The notes.' });

  const proposalID = asked.item.proposal.proposalID;
  const actionHash = asked.item.proposal.actionHash;
  const answer = { proposalID, actionHash, clientActionID: crypto.randomUUID() };

  const settled = await Promise.allSettled([
    asked.api.client.approvals.answerProposal({
      ...answer,
      choice: 'approve',
      mail: { text: '' },
    }),
    asked.api.client.approvals.answerProposal({
      ...answer,
      clientActionID: crypto.randomUUID(),
      choice: 'approve',
      mail: { text: 'x'.repeat(100_001) },
    }),
    asked.api.client.approvals.answerProposal({
      ...answer,
      clientActionID: crypto.randomUUID(),
      choice: 'decline',
      mail: { text: 'Hello.' },
    }),
    asked.api.client.approvals.answerProposal({
      ...answer,
      clientActionID: crypto.randomUUID(),
      actionHash: 'sha256:stale',
      choice: 'approve',
      mail: { text: 'Hello.' },
    }),
  ]);

  const records = await ctx.nixie.readRecords();

  expect({
    refusals: settled.map((entry) =>
      entry.status === 'rejected' && entry.reason instanceof ORPCError
        ? { code: entry.reason.code, data: entry.reason.data }
        : null,
    ),
    queued: records.filter(
      (record) => record.kind === 'action.queued' && record.thread === 'conversation',
    ),
    sent: ctx.google.gmail.sent,
  }).toStrictEqual({
    refusals: [
      { code: 'NOT_ALLOWED', data: { reason: 'mail_edit_invalid' } },
      { code: 'NOT_ALLOWED', data: { reason: 'mail_edit_invalid' } },
      { code: 'NOT_ALLOWED', data: { reason: 'mail' } },
      { code: 'CONFLICT', data: expect.anything() },
    ],
    queued: [],
    sent: [],
  });
});
