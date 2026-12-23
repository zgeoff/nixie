import { expect, test } from 'bun:test';
import { nixieSchema } from '@heynixie/db/migration';
import { withWriteTransaction, writeRecords } from '@heynixie/log/records';
import type { RecordInput } from '@heynixie/log/records';
import { startTestLog } from '@heynixie/log/test-utils';
import { buildMockSharedProposal } from '@heynixie/proposals/test-utils';
import invariant from 'tiny-invariant';
import { buildActionHash } from './build-action-hash';
import { buildActionProposalInput } from './build-action-proposal-input';
import type { ApprovedActionFacts, HeldActionFacts } from './make-action-proposal-handler';
import { makeActionProposalHandler } from './make-action-proposal-handler';

interface MailApproval {
  readonly mail: { readonly subject?: string; readonly text?: string };
  readonly tool?: string;
}

async function setupTest() {
  const started = await startTestLog();

  const queuedTools: string[] = [];
  const queued: ApprovedActionFacts[] = [];
  const answeredRecords: RecordInput[] = [];
  const held: { current: HeldActionFacts | null } = { current: null };

  const handler = makeActionProposalHandler({
    log: started.log,
    definitions: () => ({ snapshotHash: 'snapshot-1' }),
    readBodyFields: (_db, request) => {
      if (request.tool !== 'memory.retopic') {
        return Promise.resolve({ status: 'none' });
      }

      return Promise.resolve({
        status: 'fields',
        sentence: 'self/lines → self/diary, 2 items',
        fields: { items: '[ab12] tent poles' },
      });
    },
    buildEditedInput: (request) => {
      if (request.tool !== 'test.mail') {
        return { status: 'none' };
      }

      if (request.mail.text === '') {
        return { status: 'refused', reason: 'mail_edit_invalid' };
      }

      if (request.mail.text === request.input['text']) {
        return { status: 'unchanged' };
      }

      return {
        status: 'edited',
        input: {
          ...request.input,
          subject:
            request.mail.subject ??
            (typeof request.input['subject'] === 'string' ? request.input['subject'] : ''),
          text:
            request.mail.text ??
            (typeof request.input['text'] === 'string' ? request.input['text'] : ''),
          edited: true,
        },
      };
    },
    writeThreadRecord: (_tx, input) => {
      answeredRecords.push(input);

      return Promise.resolve();
    },
    writeRule: () => Promise.resolve(),
    queueApproved: (_tx, approved) => {
      queuedTools.push(approved.tool);
      queued.push(approved);

      return Promise.resolve('action-1');
    },
    readHeldAction: () => Promise.resolve(held.current),
    failHeld: () => Promise.resolve(),
    runAfterRule: () => Promise.resolve(),
    writeSuggestedRuleDecline: () => Promise.resolve(),
    runSuggestedRuleCheck: () => Promise.resolve(),
  });

  return {
    ...started,
    queuedTools,
    queued,
    answeredRecords,
    writeBrowserCard: async (tool: string, input: Record<string, string | boolean>) => {
      const proposed = buildActionProposalInput({
        definitions: { snapshotHash: 'snapshot-1' },
        thread: 'conversation',
        callSequence: 1,
        tool,
        effects: ['send'],
        cause: 'no_rule',
        input,
        destinations: [{ value: 'studio.test' }],
      });

      const [stored] = await writeRecords(started.log, [
        {
          ...proposed.record,
          kind: 'policy.action_proposed',
          payload: {
            ...proposed.record.payload,
            rule: { hash: 'old-hash' },
            groupHash: 'old-group',
          },
          erasable: {
            ...proposed.record.erasable,
            ruleSentence: 'Run this control again.',
            ruleID: 'old-rule',
            rule: { outcome: 'allow', tools: [tool], destinations: ['studio.test'] },
          },
        },
      ]);

      invariant(stored);

      return buildMockSharedProposal({
        id: proposed.proposalID,
        thread: 'conversation',
        createdSequence: stored.sequence,
        actionHash: proposed.actionHash,
        ruleHash: 'old-hash',
      });
    },
    handler,
    approveMail: async (request: MailApproval) => {
      const input = {
        to: 'sam@example.org',
        subject: 'Q3',
        text: 'Hi Sam.',
        html: '<p>Hi Sam.</p>',
      };

      const tool = request.tool ?? 'test.mail';
      const actionHash = buildActionHash({ tool, input, destinations: ['sam@example.org'] });

      const proposed = buildActionProposalInput({
        definitions: { snapshotHash: 'snapshot-1' },
        thread: 'conversation',
        callSequence: 1,
        tool,
        actionHash,
        effects: ['send'],
        cause: 'no_rule',
        input,
        destinations: [{ value: 'sam@example.org' }],
      });

      const [stored] = await writeRecords(started.log, [proposed.record]);

      const row = buildMockSharedProposal({
        id: proposed.proposalID,
        thread: 'conversation',
        createdSequence: stored?.sequence ?? 0,
        actionHash,
      });

      const outcome = await withWriteTransaction(started.writer, (tx) =>
        handler.approve(
          { tx, guard: () => Promise.resolve(), settle: () => Promise.resolve() },
          row,
          {
            proposalID: row.id,
            actionHash,
            choice: 'approve',
            identityID: 'identity-1',
            mail: request.mail,
          },
        ),
      );

      return { outcome, input, tool, actionHash };
    },
    approveCall: async (
      tool: string,
      input: Record<string, string>,
      effect: 'coding_start' | 'delete' | 'fetch' | 'send' | 'write',
      recorded: { readonly pinHash?: string; readonly runsInStep?: boolean } = {},
    ) => {
      const [called] = await writeRecords(started.log, [
        {
          kind: 'tool_called',
          definitions: { snapshotHash: 'snapshot-1' },
          thread: 'conversation',
          payload: {
            tool,
            callID: 'call',
            runID: 'run',
            toolUseID: null,
            ...(recorded.pinHash === undefined ? {} : { pinHash: recorded.pinHash }),
          },
        },
      ]);

      invariant(called);

      // the call hashes by the tool's own name, and the proposal names the variant it picked
      const actionHash = buildActionHash({
        tool: tool.split('/')[0] ?? tool,
        input,
        destinations: [],
      });

      const proposed = buildActionProposalInput({
        definitions: { snapshotHash: 'snapshot-1' },
        thread: 'conversation',
        callSequence: called.sequence,
        tool,
        actionHash,
        effects: [effect],
        cause: 'ask_rule',
        input,
        destinations: [],
        ...(recorded.runsInStep === undefined ? {} : { runsInStep: recorded.runsInStep }),
      });

      const [written] = await writeRecords(started.log, [proposed.record]);

      const row = buildMockSharedProposal({
        id: proposed.proposalID,
        thread: 'conversation',
        createdSequence: written?.sequence ?? 0,
        actionHash,
      });

      return withWriteTransaction(started.writer, (tx) =>
        handler.approve(
          { tx, guard: () => Promise.resolve(), settle: () => Promise.resolve() },
          row,
          {
            proposalID: row.id,
            actionHash,
            choice: 'approve',
            identityID: 'identity-1',
          },
        ),
      );
    },
    approveAfterRename: async () => {
      const input = { name: 'weather' };

      // the call hashed its tool by the name of the release before
      const actionHash = buildActionHash({ tool: 'device.addPackage', input, destinations: [] });

      const proposed = buildActionProposalInput({
        definitions: { snapshotHash: 'snapshot-1' },
        thread: 'conversation',
        callSequence: 1,
        tool: 'device.addPackage',
        actionHash,
        effects: ['coding_start'],
        cause: 'ask_rule',
        input,
        destinations: [],
      });

      const [written] = await writeRecords(started.log, [proposed.record]);

      const migration = nixieSchema.migrations.find(
        (candidate) => candidate.name === 'store tool names in one style',
      );

      invariant(migration);

      await withWriteTransaction(started.writer, (tx) => migration.up(tx));

      const row = buildMockSharedProposal({
        id: proposed.proposalID,
        thread: 'conversation',
        createdSequence: written?.sequence ?? 0,
        actionHash,
      });

      return withWriteTransaction(started.writer, (tx) =>
        handler.approve(
          { tx, guard: () => Promise.resolve(), settle: () => Promise.resolve() },
          row,
          { proposalID: row.id, actionHash, choice: 'approve', identityID: 'identity-1' },
        ),
      );
    },
    approveReopened: async (heldAction: HeldActionFacts | null) => {
      held.current = heldAction;

      const input = { name: 'Fix the login test', brief: 'Find why it fails.' };

      // a runner hashes its action by its own parts, which the ask keeps
      const actionHash = 'sha256:runner-spawn';

      const proposed = buildActionProposalInput({
        definitions: { snapshotHash: 'snapshot-1' },
        thread: 'conversation',
        callSequence: 1,
        tool: 'coding.spawn',
        actionHash,
        effects: ['coding_start'],
        cause: 'ask_rule',
        input,
        destinations: [],
        reopen: { proposalID: crypto.randomUUID(), actionID: 'action-1' },
      });

      const [written] = await writeRecords(started.log, [proposed.record]);

      const row = buildMockSharedProposal({
        id: proposed.proposalID,
        thread: 'conversation',
        createdSequence: written?.sequence ?? 0,
        actionHash,
      });

      return withWriteTransaction(started.writer, (tx) =>
        handler.approve(
          { tx, guard: () => Promise.resolve(), settle: () => Promise.resolve() },
          row,
          { proposalID: row.id, actionHash, choice: 'approve', identityID: 'identity-1' },
        ),
      );
    },
    approveBoundClick: async () => {
      const input = { x: 10, y: 20 };
      const expectWindow = { id: '0x1', picture: 'sha256:picture-1' };

      const actionHash = buildActionHash({
        tool: 'computer.screen_click',
        input,
        destinations: ['site.test'],
        expectWindow,
      });

      const proposed = buildActionProposalInput({
        definitions: { snapshotHash: 'snapshot-1' },
        thread: 'conversation',
        callSequence: 1,
        tool: 'computer.screen_click',
        actionHash,
        expectWindow,
        effects: ['send'],
        cause: 'ask_rule',
        input,
        destinations: [{ value: 'site.test' }],
      });

      const [written] = await writeRecords(started.log, [proposed.record]);

      const row = buildMockSharedProposal({
        id: proposed.proposalID,
        thread: 'conversation',
        createdSequence: written?.sequence ?? 0,
        actionHash,
      });

      return withWriteTransaction(started.writer, (tx) =>
        handler.approve(
          { tx, guard: () => Promise.resolve(), settle: () => Promise.resolve() },
          row,
          {
            proposalID: row.id,
            actionHash,
            choice: 'approve',
            identityID: 'identity-1',
          },
        ),
      );
    },
    readRetopicBody: async () => {
      const proposed = buildActionProposalInput({
        definitions: { snapshotHash: 'snapshot-1' },
        thread: 'conversation',
        callSequence: 1,
        tool: 'memory.retopic',
        effects: ['memory_write'],
        cause: 'no_rule',
        input: { items: ['ab12'], to: { topic: 'diary', subject: 'self' } },
        destinations: [],
      });

      const [written] = await writeRecords(started.log, [proposed.record]);

      const row = buildMockSharedProposal({
        id: proposed.proposalID,
        thread: 'conversation',
        createdSequence: written?.sequence ?? 0,
      });

      const bodies = await handler.readBodies(started.writer.db, [row]);

      return bodies.get(row.id);
    },
    readBody: async (budgetReached?: string) => {
      const proposed = buildActionProposalInput({
        definitions: { snapshotHash: 'snapshot-1' },
        thread: 'conversation',
        callSequence: 1,
        tool: 'test.buy',
        effects: ['spend'],
        cause: 'always_ask',
        input: { amount: 6 },
        destinations: [],
      });

      // a record written before lifts went holds the sentence, which no code writes now
      const record =
        budgetReached === undefined
          ? proposed.record
          : { ...proposed.record, payload: { ...proposed.record.payload, budgetReached } };

      const [written] = await writeRecords(started.log, [record]);

      const row = buildMockSharedProposal({
        id: proposed.proposalID,
        thread: 'conversation',
        createdSequence: written?.sequence ?? 0,
      });

      const bodies = await handler.readBodies(started.writer.db, [row]);

      return bodies.get(row.id);
    },
  };
}

test.each(['computer.browser_click', 'computer.browser_fill'])(
  'it keeps the place offer without the obsolete rule on an older %s card',
  async (tool) => {
    const ctx = await setupTest();
    const row = await ctx.writeBrowserCard(tool, { tab: 't7', element: 'E6' });
    const cards = await ctx.handler.readBodies(ctx.writer.db, [row]);

    expect(cards.get(row.id)).toStrictEqual({
      fields: { tab: 't7', element: 'E6' },
      sentence: `Run ${tool} to studio.test (send).`,
      approveLabel: `Run ${tool} to studio.test`,
      ruleSentence: null,
      place: { words: 'studio.test', hash: expect.any(String) },
    });
  },
);

test('it refuses a standing rule offered by an earlier browser card', async () => {
  const ctx = await setupTest();
  const row = await ctx.writeBrowserCard('computer.browser_click', { tab: 't7', element: 'E6' });

  const outcome = await withWriteTransaction(ctx.writer, (tx) =>
    ctx.handler.approve(
      { tx, guard: () => Promise.resolve(), settle: () => Promise.resolve() },
      row,
      {
        proposalID: row.id,
        actionHash: row.actionHash,
        choice: 'always_allow',
        ruleHash: 'old-hash',
        identityID: 'identity-1',
      },
    ),
  );

  expect(outcome).toStrictEqual({
    status: 'refused',
    refusal: { error: 'NOT_ALLOWED', reason: 'rule_gone' },
  });

  expect(ctx.queuedTools).toStrictEqual([]);
});

test('it queues a one-time approval of an earlier browser card without counting it towards a suggestion', async () => {
  const ctx = await setupTest();
  const row = await ctx.writeBrowserCard('computer.browser_click', { tab: 't7', element: 'E6' });

  const outcome = await withWriteTransaction(ctx.writer, (tx) =>
    ctx.handler.approve(
      { tx, guard: () => Promise.resolve(), settle: () => Promise.resolve() },
      row,
      {
        proposalID: row.id,
        actionHash: row.actionHash,
        choice: 'approve',
        identityID: 'identity-1',
      },
    ),
  );

  expect(outcome).toStrictEqual({
    status: 'done',
    result: { proposalID: row.id, state: 'approved' },
    usedBy: 'action-1',
    detail: null,
    otherStakes: [],
    afterCommit: expect.any(Function),
  });

  expect(ctx.queuedTools).toStrictEqual(['computer.browser_click']);
  expect(ctx.answeredRecords[0]?.payload?.['groupHash']).toBeUndefined();
});

test('it names the budget that caused the question and its reset on the card', async () => {
  const ctx = await setupTest();

  const body = await ctx.readBody(
    'budget reached: groceries ($6.00 of $10.00). Resets at midnight.',
  );

  expect(body).toStrictEqual({
    sentence:
      'Run test.buy (spend). Budget reached: groceries ($6.00 of $10.00). Resets at midnight.',
    fields: { amount: '6' },
    ruleSentence: null,
    approveLabel: 'Run test.buy',
  });
});

test('it shows the sentence and the fields that the tool reads for its own call on the card', async () => {
  const ctx = await setupTest();
  const body = await ctx.readRetopicBody();

  expect(body).toMatchObject({
    sentence: 'self/lines → self/diary, 2 items',
    fields: { items: '[ab12] tent poles' },
  });
});

test('it shows no budget sentence on the card of a call no budget refused', async () => {
  const ctx = await setupTest();
  const body = await ctx.readBody();

  expect(body?.sentence).toBe('Run test.buy (spend).');
});

test('it queues the approval of a click that its window and picture bind', async () => {
  const ctx = await setupTest();
  const outcome = await ctx.approveBoundClick();

  expect(outcome.status).toBe('done');
});

test.each([
  { tool: 'notebook.forget', field: 'id', inStep: true },
  { tool: 'phone.forget', field: 'text', inStep: true },
  { tool: 'image.forget', field: 'image', inStep: false },
  { tool: 'forget.message', field: 'record', inStep: false },
])('it preserves the execution order for $tool after approval', async (row) => {
  const ctx = await setupTest();
  const outcome = await ctx.approveCall(row.tool, { [row.field]: '981' }, 'delete');

  expect(outcome.status).toBe('done');
  expect(ctx.queued).toMatchObject([{ tool: row.tool, runsInStep: row.inStep }]);
});

test.each([
  { name: 'a pinned tool to the queue runner', recorded: { pinHash: 'pin-1' }, inStep: false },
  { name: 'the built-in to the task step', recorded: {}, inStep: true },
])('it hands an approved widget.publish of $name', async (row) => {
  const ctx = await setupTest();

  await ctx.approveCall('widget.publish', { widget: 'card' }, 'write', row.recorded);

  expect(ctx.queued).toMatchObject([{ tool: 'widget.publish', runsInStep: row.inStep }]);
});

test.each([
  { tool: 'image.draw', effect: 'send', runner: 'the task step', runsInStep: true },
  {
    tool: 'computer.browser_click',
    effect: 'fetch',
    runner: 'the queue runner',
    runsInStep: false,
  },
] as const)(
  'it hands an approved $tool with the effect $effect to $runner, as its proposal says',
  async (row) => {
    const ctx = await setupTest();

    await ctx.approveCall(row.tool, { prompt: 'a cove' }, row.effect, {
      runsInStep: row.runsInStep,
    });

    expect(ctx.queued).toMatchObject([{ tool: row.tool, runsInStep: row.runsInStep }]);
  },
);

test('it queues the approval of a variant call under the tool that the call named', async () => {
  const ctx = await setupTest();

  const outcome = await ctx.approveCall(
    'task.start/atc',
    { name: 'Login fix', brief: 'Fix it.', runner: 'atc' },
    'coding_start',
  );

  expect({ status: outcome.status, queued: ctx.queuedTools }).toStrictEqual({
    status: 'done',
    queued: ['task.start'],
  });
});

test('it queues the approval of an ask that the migration moved to the new tool name, under the new name', async () => {
  const ctx = await setupTest();
  const outcome = await ctx.approveAfterRename();

  expect({ status: outcome.status, queued: ctx.queuedTools }).toStrictEqual({
    status: 'done',
    queued: ['device.add_package'],
  });
});

test('it queues the approval of a reopened ask under the hash its own queue gave the action', async () => {
  const ctx = await setupTest();

  const outcome = await ctx.approveReopened({
    actionHash: 'sha256:runner-spawn',
    arguments: { brief: 'Find why it fails.', name: 'Fix the login test' },
  });

  expect({ status: outcome.status, queued: ctx.queuedTools }).toStrictEqual({
    status: 'done',
    queued: ['coding.spawn'],
  });
});

test.each([
  {
    held: {
      actionHash: 'sha256:other',
      arguments: { name: 'Fix the login test', brief: 'Find why it fails.' },
    },
    reason: 'action_changed',
  },
  {
    held: {
      actionHash: 'sha256:runner-spawn',
      arguments: { name: 'Fix the login test', brief: 'Delete it.' },
    },
    reason: 'action_changed',
  },
  { held: { actionHash: 'sha256:runner-spawn', arguments: null }, reason: 'arguments_gone' },
  { held: null, reason: 'held_action_gone' },
])(
  'it refuses the approval of a reopened ask with $reason when the held action is $held',
  async (row) => {
    const ctx = await setupTest();
    const outcome = await ctx.approveReopened(row.held);

    expect({ outcome, queued: ctx.queuedTools }).toStrictEqual({
      outcome: { status: 'refused', refusal: { error: 'NOT_ALLOWED', reason: row.reason } },
      queued: [],
    });
  },
);

test('it queues the edited arguments under the hash of the card, and records the hash of the edit', async () => {
  const ctx = await setupTest();
  const approved = await ctx.approveMail({ mail: { subject: 'Q3 revised', text: 'Hello Sam.' } });

  const editedInput = {
    to: 'sam@example.org',
    subject: 'Q3 revised',
    text: 'Hello Sam.',
    html: '<p>Hi Sam.</p>',
    edited: true,
  };

  expect({
    status: approved.outcome.status,
    queued: ctx.queued.map((action) => [action.arguments, action.actionHash]),
    recordedHash: ctx.answeredRecords[0]?.payload?.['editedActionHash'],
    recordedArguments: ctx.answeredRecords[0]?.erasable,
  }).toStrictEqual({
    status: 'done',
    queued: [[editedInput, approved.actionHash]],
    recordedHash: buildActionHash({
      tool: 'test.mail',
      input: editedInput,
      destinations: ['sam@example.org'],
    }),
    recordedArguments: { arguments: editedInput },
  });
});

test('it queues the card as shown when the edit equals it', async () => {
  const ctx = await setupTest();
  const approved = await ctx.approveMail({ mail: { text: 'Hi Sam.' } });

  expect({
    queued: ctx.queued.map((action) => action.arguments),
    recordedHash: ctx.answeredRecords[0]?.payload?.['editedActionHash'],
    status: approved.outcome.status,
  }).toStrictEqual({
    queued: [{ to: 'sam@example.org', subject: 'Q3', text: 'Hi Sam.', html: '<p>Hi Sam.</p>' }],
    recordedHash: undefined,
    status: 'done',
  });
});

test.each([
  {
    name: 'a tool that takes no edit',
    request: { tool: 'test.buy', mail: { text: 'No.' } },
    reason: 'mail_not_editable',
  },
  {
    name: 'an edit the tool refuses',
    request: { mail: { text: '' } },
    reason: 'mail_edit_invalid',
  },
])('it refuses with $reason the edit of $name, and queues nothing', async (row) => {
  const ctx = await setupTest();
  const approved = await ctx.approveMail(row.request);

  expect({
    outcome: approved.outcome,
    queued: ctx.queued,
    answeredRecords: ctx.answeredRecords,
  }).toStrictEqual({
    outcome: { status: 'refused', refusal: { error: 'NOT_ALLOWED', reason: row.reason } },
    queued: [],
    answeredRecords: [],
  });
});
