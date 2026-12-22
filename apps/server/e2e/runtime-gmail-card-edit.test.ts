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
import { ignoreRejection } from '@zgeoff/std';
import { waitFor } from '@zgeoff/testing';
import { readModelRequest } from '../src/test-utils/read-model-request';

interface SentMail {
  readonly text: string;
  readonly html?: string;
}

interface AskedCall {
  readonly tool: string;
  readonly input: (connection: string) => Record<string, unknown>;
}

async function setupTest() {
  const google = await startFakeGoogleSite();

  onTestFinished(() => google.stop());

  const nixie = await startE2ENixie({
    googleURL: google.url,
    googleAPI: google.api,
  });

  const isConversationTurn = makeHasTool('mcp__nixie__gmail_send');

  // a call that no rule allows, so it waits on its card
  const askFor = async (call: AskedCall) => {
    const process = nixie.harness.start();

    const api = await createTestClient(process);

    await nixie.waitForQueueCheck();

    const connected = await connectTestGoogle(api, nixie);

    const isCallTurn = makeHasTool(call.tool);

    nixie.model.addReplies(
      {
        when: isCallTurn,
        toolUse: { name: call.tool, input: call.input(connected.connection) },
      },
      { when: isCallTurn, text: 'I asked first.' },
    );

    ignoreRejection(
      process.request('sendMessage', {
        thread: 'conversation',
        text: 'Email sam@example.org the plum notes.',
      }),
      'a failed send never starts the turn that the test waits for',
    );

    const listed = await waitFor(async () => {
      const items = await api.client.approvals.listItems();

      expect(items.items).toHaveLength(1);

      return items.items;
    });

    const [item] = listed;

    if (item === undefined) {
      throw new Error('the call left no card');
    }

    return { process, api, item, connection: connected.connection };
  };

  const askForSend = (input: SentMail) =>
    askFor({
      tool: 'mcp__nixie__gmail_send',
      input: () => ({ to: ['sam@example.org'], subject: 'Plum notes', ...input }),
    });

  // The result that the assistant read of the settled send, from the model request that holds it.
  const readSentResult = () =>
    waitFor(() => {
      const results = nixie.model.requests
        .map((request) => readModelRequest(request.body).readSettledResult('gmail.send'))
        .filter((result) => result !== null);

      expect(results).not.toHaveLength(0);

      return results.at(-1);
    });

  const waitForOutcome = () =>
    nixie.waitForRecord(
      (record) =>
        record.kind === 'action.outcome' &&
        record.thread === 'conversation' &&
        record.payload['tool'] === 'gmail.send',
    );

  return { google, nixie, askFor, askForSend, readSentResult, waitForOutcome, isConversationTurn };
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
  const result = await ctx.readSentResult();

  const [sent] = ctx.google.gmail.sent;

  // the call and the reply that follows it take a step each, and the step that reads the result
  // comes third
  await ctx.nixie.waitForRecord((record) => record.stepKey === 'conversation:3');

  const records = await ctx.nixie.readRecords();

  await asked.process.kill();

  const oracle = await runOracle(ctx.nixie);

  expect({
    status: outcome.payload['status'],
    subject: sent?.headers.find(([name]) => name === 'Subject')?.[1],
    text: sent === undefined ? '' : new TextDecoder().decode(sent.root.bytes),
    count: ctx.google.gmail.sent.length,
    result,
    card: { fields: asked.item.body.fields, mailEdit: asked.item.body.mailEdit },
    queuedCount: records.filter(
      (record) => record.kind === 'action.queued' && record.thread === 'conversation',
    ).length,
  }).toStrictEqual({
    status: 'done',
    subject: 'Plum notes, revised',
    text: 'The revised notes are attached.',
    count: 1,
    result: {
      message: expect.any(String),
      thread: expect.any(String),
      replyRule: expect.any(String),
      edited: { subject: 'Plum notes, revised', text: 'The revised notes are attached.' },
    },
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

test('it records the hash of the edited call, apart from the hash that the action queued under, and gives back only the part that changed', async () => {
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

  const result = await ctx.readSentResult();
  const records = await ctx.nixie.readRecords();

  const answered = records.find((record) => record.kind === 'policy.action_answered');

  const queued = records.find(
    (record) => record.kind === 'action.queued' && record.thread === 'conversation',
  );

  expect({
    editedHash: answered?.payload['editedActionHash'],
    queuedHash: queued?.payload['actionHash'],
    edited: result?.['edited'],
  }).toStrictEqual({
    editedHash: expect.stringMatching(/^[0-9a-f]{64}$/u),
    queuedHash: asked.item.proposal.actionHash,
    edited: { subject: null, text: 'Shorter notes.' },
  });
});

test('it sends only the approved mail once when nixie dies after Gmail took it and before the outcome commits', async () => {
  const ctx = await setupTest();
  const asked = await ctx.askForSend({ text: 'The notes are attached.' });

  // a kill before the reply that follows the call commits reruns that step, and the rerun takes
  // the reply scripted for the step that reads the result
  await ctx.nixie.waitForRecord((record) => record.stepKey === 'conversation:2');
  await asked.process.request('arm', { point: 'attempt.result.before' });

  const answering = asked.api.client.approvals.answerProposal({
    proposalID: asked.item.proposal.proposalID,
    actionHash: asked.item.proposal.actionHash,
    choice: 'approve',
    mail: { subject: 'Plum notes, revised', text: 'The revised notes are attached.' },
    clientActionID: crypto.randomUUID(),
  });

  ignoreRejection(answering, 'the test kills nixie, which can end the request with no answer');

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

  const result = await ctx.readSentResult();

  // the step that reads the result commits before the process stops
  await ctx.nixie.waitForRecord((record) => record.stepKey === 'conversation:3');
  await second.kill();

  const records = await ctx.nixie.readRecords();
  const oracle = await runOracle(ctx.nixie);

  expect({
    status: outcome.payload['status'],
    mails: ctx.google.gmail.sent.map((mail) => ({
      subject: mail.headers.find(([name]) => name === 'Subject')?.[1],
      text: new TextDecoder().decode(mail.root.bytes),
    })),
    queued: records.filter(
      (record) => record.kind === 'action.queued' && record.thread === 'conversation',
    ).length,
    result,
  }).toStrictEqual({
    status: 'done',
    mails: [{ subject: 'Plum notes, revised', text: 'The revised notes are attached.' }],
    queued: 1,
    result: {
      message: expect.any(String),
      thread: expect.any(String),
      replyRule: expect.any(String),
      edited: { subject: 'Plum notes, revised', text: 'The revised notes are attached.' },
    },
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
    cardHtml: asked.item.body.html,
    fieldsHoldHtml: 'html' in asked.item.body.fields,
  }).toStrictEqual({
    mimeType: 'text/plain',
    cardHtml: '<p>The notes.</p>',
    fieldsHoldHtml: false,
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

  const result = await ctx.readSentResult();
  const records = await ctx.nixie.readRecords();

  const answered = records.find((record) => record.kind === 'policy.action_answered');

  expect({
    mimeType: ctx.google.gmail.sent[0]?.root.mimeType,
    subject: ctx.google.gmail.sent[0]?.headers.find(([name]) => name === 'Subject')?.[1],
    editedHash: answered?.payload['editedActionHash'],
    result,
  }).toStrictEqual({
    mimeType: 'multipart/alternative',
    subject: 'Plum notes',
    editedHash: undefined,
    result: {
      message: expect.any(String),
      thread: expect.any(String),
      replyRule: expect.any(String),
      edited: null,
    },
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
    refusals: settled.map((entry) => {
      if (entry.status !== 'rejected' || !(entry.reason instanceof ORPCError)) {
        return null;
      }

      const code: unknown = entry.reason.code;
      const data: unknown = entry.reason.data;

      return { code, data };
    }),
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

test('it refuses an edit of the subject of a reply, and queues nothing', async () => {
  const ctx = await setupTest();

  const [messageID] = [...ctx.google.gmail.messages.keys()];

  const asked = await ctx.askFor({
    tool: 'mcp__nixie__gmail_reply',
    input: (connection) => ({ message: `${connection}.${String(messageID)}`, text: 'Thanks.' }),
  });

  const settled = await Promise.allSettled([
    asked.api.client.approvals.answerProposal({
      proposalID: asked.item.proposal.proposalID,
      actionHash: asked.item.proposal.actionHash,
      choice: 'approve',
      mail: { subject: 'A new subject', text: 'Thanks a lot.' },
      clientActionID: crypto.randomUUID(),
    }),
  ]);

  const records = await ctx.nixie.readRecords();

  expect({
    card: { mailEdit: asked.item.body.mailEdit },
    refusals: settled.map((entry) => {
      if (entry.status !== 'rejected' || !(entry.reason instanceof ORPCError)) {
        return null;
      }

      const code: unknown = entry.reason.code;
      const data: unknown = entry.reason.data;

      return { code, data };
    }),
    queued: records.filter(
      (record) => record.kind === 'action.queued' && record.thread === 'conversation',
    ),
    sent: ctx.google.gmail.sent,
  }).toStrictEqual({
    card: { mailEdit: { subject: false } },
    refusals: [{ code: 'NOT_ALLOWED', data: { reason: 'mail_reply_subject' } }],
    queued: [],
    sent: [],
  });
});

test('it refuses any edit of the card of a stored draft, and queues nothing', async () => {
  const ctx = await setupTest();

  const seeded = ctx.google.gmail.seed({
    from: 'verify@example.test',
    to: ['sam@example.org'],
    subject: 'Plum notes',
    text: 'The notes are attached.',
  });

  const stored = ctx.google.gmail.messages.get(seeded.id);

  if (stored === undefined) {
    throw new Error('the draft message was not seeded');
  }

  ctx.google.gmail.drafts.set('r-1', { ...stored, id: 'r-1-m' });

  const asked = await ctx.askFor({
    tool: 'mcp__nixie__gmail_send_draft',
    input: (connection) => ({ draft: `${connection}.r-1` }),
  });

  const settled = await Promise.allSettled([
    asked.api.client.approvals.answerProposal({
      proposalID: asked.item.proposal.proposalID,
      actionHash: asked.item.proposal.actionHash,
      choice: 'approve',
      mail: { text: 'Other notes.' },
      clientActionID: crypto.randomUUID(),
    }),
  ]);

  const records = await ctx.nixie.readRecords();

  expect({
    card: { mailEdit: asked.item.body.mailEdit },
    refusals: settled.map((entry) => {
      if (entry.status !== 'rejected' || !(entry.reason instanceof ORPCError)) {
        return null;
      }

      const code: unknown = entry.reason.code;
      const data: unknown = entry.reason.data;

      return { code, data };
    }),
    queued: records.filter(
      (record) => record.kind === 'action.queued' && record.thread === 'conversation',
    ),
    sent: ctx.google.gmail.sent,
  }).toStrictEqual({
    card: { mailEdit: undefined },
    refusals: [{ code: 'NOT_ALLOWED', data: { reason: 'mail_not_editable' } }],
    queued: [],
    sent: [],
  });
});
