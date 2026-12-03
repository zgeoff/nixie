import { expect, test } from 'bun:test';
import {
  createTestClient,
  runHostCommand,
  runOracle,
  startE2ENixie,
} from '@heynixie/server/test-utils';
import { z } from 'zod';

async function setupTest() {
  const nixie = await startE2ENixie();

  const askForSend = async () => {
    const process = nixie.harness.start();

    await process.ready;

    const api = await createTestClient(process);

    await nixie.waitForQueueCheck();

    nixie.model.addReplies(
      { toolUse: { name: 'mcp__nixie__test_send', input: { to: 'team', body: 'The summary.' } } },
      { text: 'I asked first.' },
    );

    void process.request('sendMessage', { thread: 'conversation', text: 'Send the summary.' });

    await nixie.waitForRecord((record) => record.stepKey === 'conversation:1');

    const listed = await api.client.approvals.listItems();

    const item = listed.items.find((candidate) => candidate.proposal.kind === 'action');

    if (item === undefined) {
      throw new Error('the ask left no proposal that waits for an answer');
    }

    return { process, api, proposal: item.proposal };
  };

  // a started task that asks to send, so the task waits on its proposal
  const askFromTask = async () => {
    const process = nixie.harness.start();

    await process.ready;

    const api = await createTestClient(process);

    await nixie.waitForQueueCheck();

    nixie.model.addReplies(
      {
        toolUse: {
          name: 'mcp__nixie__task_start',
          input: {
            name: 'Weekly summary',
            brief: 'Send the weekly summary to the team.',
            tools: ['test.send'],
          },
        },
      },
      { text: 'Noted.' },
      { text: 'Noted.' },
    );

    void process.request('sendMessage', { thread: 'conversation', text: 'Send the summary.' });

    const created = await nixie.waitForRecord(
      (record) => record.kind === 'task.created' && record.payload['startedBy'] === 'conversation',
    );

    const taskID = String(created.payload['taskID']);

    await nixie.waitForRecord((record) => record.stepKey === `${taskID}:1`);
    await nixie.waitForRecord((record) => record.stepKey === 'conversation:1');

    nixie.model.addReplies(
      { toolUse: { name: 'mcp__nixie__test_send', input: { to: 'team', body: 'The summary.' } } },
      { text: 'I asked first.' },
    );

    void process.request('sendMessage', { thread: taskID, text: 'Send it now.' });

    await nixie.waitForRecord((record) => record.stepKey === `${taskID}:2`);

    const listed = await api.client.approvals.listItems();

    const item = listed.items.find((candidate) => candidate.proposal.kind === 'action');

    if (item === undefined) {
      throw new Error('the ask left no proposal that waits for an answer');
    }

    return { process, api, taskID, proposal: item.proposal };
  };

  return { nixie, askForSend, askFromTask };
}

test('it asks once when nixie dies after the ask commits and the rerun makes the same call', async () => {
  const ctx = await setupTest();

  const first = ctx.nixie.harness.start();

  await first.ready;

  await ctx.nixie.waitForQueueCheck();

  await first.request('arm', {
    point: 'proposal.commit.after',
    kind: 'task',
    workID: 'conversation',
  });

  ctx.nixie.model.addReplies({
    toolUse: { name: 'mcp__nixie__test_send', input: { to: 'team', body: 'The summary.' } },
  });

  void first.request('sendMessage', { thread: 'conversation', text: 'Send the summary.' });

  await first.waitForArrival('proposal.commit.after', 'conversation');
  await first.kill();

  ctx.nixie.model.addReplies(
    { toolUse: { name: 'mcp__nixie__test_send', input: { to: 'team', body: 'The summary.' } } },
    { text: 'I asked.' },
  );

  const second = ctx.nixie.harness.start();

  await second.ready;

  await ctx.nixie.waitForRecord((record) => record.stepKey === 'conversation:1');
  await second.kill();

  const records = await ctx.nixie.readRecords();
  const oracle = await runOracle(ctx.nixie);

  const proposed = records.filter(
    (record) => record.kind === 'proposals.proposed' && record.thread === 'conversation',
  );

  const shortID = proposed[0]?.payload['shortID'];

  expect(proposed).toHaveLength(1);
  expect(typeof shortID).toBe('string');

  // the model's reply after the repeated call holds the original ask's short ID in its result
  const blocks = (ctx.nixie.model.requests.at(-1)?.body?.messages ?? []).flatMap((message) =>
    Array.isArray(message.content)
      ? z
          .array(z.looseObject({ type: z.string(), is_error: z.boolean().optional() }))
          .parse(message.content)
      : [],
  );

  const results = blocks.filter((block) => block.type === 'tool_result');

  expect(results).toHaveLength(1);
  expect(JSON.stringify(results[0])).toContain(`Waiting for approval as \`${String(shortID)}\``);
  expect(results[0]?.is_error).not.toBe(true);
  expect(ctx.nixie.provider.calls).toStrictEqual([]);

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

test('it leaves an approval unconsumed when nixie dies before the answer commits, and consumes it once on the retry', async () => {
  const ctx = await setupTest();
  const asked = await ctx.askForSend();

  // The point fires inside the transaction that also writes the client action row, so the kill
  // rolls both back and no state after the restart tells the hook's position apart. The ordering
  // test in `run-approval-answer.test.ts` guards that the hook comes after `writeClientAction`.
  await asked.process.request('arm', {
    point: 'consume.commit.before',
    kind: 'proposal',
    workID: asked.proposal.proposalID,
  });

  const clientActionID = crypto.randomUUID();

  const answering = asked.api.client.approvals.answerProposal({
    proposalID: asked.proposal.proposalID,
    actionHash: asked.proposal.actionHash,
    choice: 'approve',
    clientActionID,
  });

  void Promise.allSettled([answering]);

  await asked.process.waitForArrival('consume.commit.before', asked.proposal.proposalID);
  await asked.process.kill();

  ctx.nixie.model.addReplies({ text: 'It was sent.' });
  ctx.nixie.provider.addReplies({ kind: 'success', result: { delivered: true } });

  const second = ctx.nixie.harness.start();

  await second.ready;

  const api = await createTestClient(second, { token: asked.api.token });
  const afterRestart = await api.client.approvals.listItems();
  const recordsAfterRestart = await ctx.nixie.readRecords();

  await api.client.approvals.answerProposal({
    proposalID: asked.proposal.proposalID,
    actionHash: asked.proposal.actionHash,
    choice: 'approve',
    clientActionID,
  });

  await ctx.nixie.waitForRecord(
    (record) => record.kind === 'action.outcome' && record.thread === 'conversation',
  );

  await second.kill();

  const records = await ctx.nixie.readRecords();
  const oracle = await runOracle(ctx.nixie);

  expect(afterRestart.items.map((item) => item.proposal.state)).toStrictEqual(['pending']);

  expect(
    recordsAfterRestart.filter(
      (record) => record.kind === 'action.queued' && record.thread === 'conversation',
    ),
  ).toStrictEqual([]);

  expect(
    records.filter((record) => record.kind === 'action.queued' && record.thread === 'conversation'),
  ).toHaveLength(1);

  expect(ctx.nixie.provider.calls).toHaveLength(1);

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

test('it keeps a deferred proposal across a crash after the defer commits, and returns it once', async () => {
  const ctx = await setupTest();
  const asked = await ctx.askForSend();

  await asked.process.request('arm', {
    point: 'defer.commit.after',
    kind: 'proposal',
    workID: asked.proposal.proposalID,
  });

  const answering = asked.api.client.approvals.answerProposal({
    proposalID: asked.proposal.proposalID,
    actionHash: asked.proposal.actionHash,
    choice: 'defer',
    deferUntil: new Date(ctx.nixie.harness.now() + 3_600_000),
    clientActionID: crypto.randomUUID(),
  });

  void Promise.allSettled([answering]);

  await asked.process.waitForArrival('defer.commit.after', asked.proposal.proposalID);
  await asked.process.kill();

  const second = ctx.nixie.harness.start();

  await second.ready;

  const api = await createTestClient(second, { token: asked.api.token });
  const afterRestart = await api.client.approvals.listItems();

  await ctx.nixie.advanceUntilRecord(900_000, 8, (record) => record.kind === 'proposals.returned');
  await ctx.nixie.harness.advance(900_000, { settle: true, settleTimeoutMs: 10_000 });
  await second.kill();

  const records = await ctx.nixie.readRecords();
  const oracle = await runOracle(ctx.nixie);

  expect(
    afterRestart.items.map((item) => [item.proposal.state, item.proposal.deferGeneration]),
  ).toStrictEqual([['deferred', 1]]);

  expect(records.filter((record) => record.kind === 'proposals.deferred')).toHaveLength(1);

  expect(
    records
      .filter((record) => record.kind === 'proposals.returned')
      .map((record) => record.payload['generation']),
  ).toStrictEqual([1]);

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

test('it holds a retried action once when nixie dies after the policy recheck asks', async () => {
  const ctx = await setupTest();

  const first = ctx.nixie.harness.start();

  await first.ready;

  await ctx.nixie.waitForQueueCheck();

  const marked = await runHostCommand(ctx.nixie.configPath, ['places', 'mark-known', 'team']);

  const placeID = z.object({ placeID: z.coerce.string() }).parse(JSON.parse(marked.stdout)).placeID;

  ctx.nixie.model.addReplies(
    { toolUse: { name: 'mcp__nixie__test_send', input: { to: 'team', body: 'The summary.' } } },
    { text: 'Queued.' },
  );

  ctx.nixie.provider.addReplies({ kind: 'refused_retryable', reason: 'rate limited' });
  void first.request('sendMessage', { thread: 'conversation', text: 'Send the summary.' });

  const retry = await ctx.nixie.waitForRecord((record) => record.kind === 'action.retry_scheduled');

  await ctx.nixie.advanceUntilRecord(10_000, 2, (record) => record.stepKey === 'conversation:1');

  const actionID = String(retry.payload['actionID']);

  await first.request('arm', { point: 'policy.recheck.after', kind: 'action', workID: actionID });

  await runHostCommand(ctx.nixie.configPath, ['places', 'unmark', placeID]);

  await ctx.nixie.advanceUntilArrival(first, 'policy.recheck.after', {
    stepMs: 10_000,
    maxSteps: 6,
  });

  await first.kill();

  const second = ctx.nixie.harness.start();

  await second.ready;

  await ctx.nixie.harness.advance(600_000, { settle: true, settleTimeoutMs: 10_000 });
  await second.kill();

  const records = await ctx.nixie.readRecords();
  const oracle = await runOracle(ctx.nixie);

  expect(records.filter((record) => record.kind === 'action.held')).toHaveLength(1);

  expect(
    records.filter(
      (record) => record.kind === 'proposals.proposed' && record.thread === 'conversation',
    ),
  ).toHaveLength(1);

  expect(ctx.nixie.provider.calls).toHaveLength(1);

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

test('it leaves a proposal open when nixie dies before the lapse sweep commits, and lapses it once on the next start', async () => {
  const ctx = await setupTest();
  const asked = await ctx.askFromTask();

  ctx.nixie.model.addReplies({ text: 'It lapsed.' });

  await asked.process.kill();
  await ctx.nixie.harness.advance(4 * 86_400_000);

  const second = ctx.nixie.harness.start([{ point: 'proposal.lapse.before' }]);

  await second.ready;

  await ctx.nixie.advanceUntilArrival(second, 'proposal.lapse.before', {
    stepMs: 3_600_000,
    maxSteps: 3,
  });

  await second.kill();

  const recordsAfterKill = await ctx.nixie.readRecords();

  const third = ctx.nixie.harness.start();

  await third.ready;

  await ctx.nixie.advanceUntilRecord(3_600_000, 3, (record) => record.kind === 'proposals.settled');
  await ctx.nixie.waitForRecord((record) => record.stepKey === `${asked.taskID}:3`);
  await ctx.nixie.harness.advance(3_600_000, { settle: true, settleTimeoutMs: 10_000 });
  await third.kill();

  const records = await ctx.nixie.readRecords();
  const oracle = await runOracle(ctx.nixie);

  const lapses = records.filter(
    (record) => record.kind === 'proposals.settled' && record.payload['outcome'] === 'lapsed',
  );

  expect(recordsAfterKill.filter((record) => record.kind === 'proposals.settled')).toStrictEqual(
    [],
  );

  expect(lapses.map((record) => record.payload['proposalID'])).toStrictEqual([
    asked.proposal.proposalID,
  ]);

  expect(lapses.map((record) => record.thread)).toStrictEqual([asked.taskID]);

  expect(
    records
      .filter((record) => record.kind === 'task.step_committed' && record.thread === asked.taskID)
      .map((record) => record.stepKey),
  ).toStrictEqual([`${asked.taskID}:1`, `${asked.taskID}:2`, `${asked.taskID}:3`]);

  expect(ctx.nixie.provider.calls).toStrictEqual([]);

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

// The lapse is a sweep, not a timer, so the crashed timer belongs to a separate task. It falls due
// while the proposal is still open, and the lapse follows later on its own.
test('it fires a due timer once and lapses a proposal once when nixie dies before the timer fires', async () => {
  const ctx = await setupTest();
  const asked = await ctx.askFromTask();
  const created = await asked.process.request('createTask', { brief: 'Wait an hour.' });

  const taskID = String(created);

  await ctx.nixie.waitForRecord((record) => record.stepKey === `${taskID}:1`);

  ctx.nixie.model.addReplies({ text: 'It lapsed.' });

  await asked.process.kill();
  await ctx.nixie.harness.advance(2 * 3_600_000);

  const second = ctx.nixie.harness.start([{ point: 'timer.fire.before', workID: taskID }]);

  await second.waitForArrival('timer.fire.before', taskID);
  await second.kill();

  const recordsAfterCrash = await ctx.nixie.readRecords();

  const third = ctx.nixie.harness.start();

  await third.ready;

  await ctx.nixie.waitForRecord((record) => record.stepKey === `${taskID}:2`);
  await third.kill();

  const recordsAfterTimer = await ctx.nixie.readRecords();

  await ctx.nixie.harness.advance(4 * 86_400_000);

  const fourth = ctx.nixie.harness.start();

  await fourth.ready;

  await ctx.nixie.advanceUntilRecord(3_600_000, 3, (record) => record.kind === 'proposals.settled');
  await ctx.nixie.waitForRecord((record) => record.stepKey === `${asked.taskID}:3`);
  await ctx.nixie.harness.advance(3_600_000, { settle: true, settleTimeoutMs: 10_000 });
  await fourth.kill();

  const records = await ctx.nixie.readRecords();
  const oracle = await runOracle(ctx.nixie);

  expect(recordsAfterCrash.filter((record) => record.kind === 'timer.fired')).toStrictEqual([]);
  expect(recordsAfterTimer.filter((record) => record.kind === 'timer.fired')).toHaveLength(1);

  expect(recordsAfterTimer.filter((record) => record.kind === 'proposals.settled')).toStrictEqual(
    [],
  );

  expect(
    records
      .filter(
        (record) => record.kind === 'proposals.settled' && record.payload['outcome'] === 'lapsed',
      )
      .map((record) => record.payload['proposalID']),
  ).toStrictEqual([asked.proposal.proposalID]);

  expect(
    records
      .filter((record) => record.kind === 'task.step_committed' && record.thread === asked.taskID)
      .map((record) => record.stepKey),
  ).toStrictEqual([`${asked.taskID}:1`, `${asked.taskID}:2`, `${asked.taskID}:3`]);

  expect(records.filter((record) => record.kind === 'timer.fired')).toHaveLength(1);
  expect(ctx.nixie.provider.calls).toStrictEqual([]);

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

test('it suppresses the return of an older defer generation after a crash, and returns the current generation once', async () => {
  const ctx = await setupTest();
  const asked = await ctx.askForSend();

  await asked.process.request('arm', {
    point: 'defer.commit.after',
    kind: 'proposal',
    workID: asked.proposal.proposalID,
  });

  const answering = asked.api.client.approvals.answerProposal({
    proposalID: asked.proposal.proposalID,
    actionHash: asked.proposal.actionHash,
    choice: 'defer',
    deferUntil: new Date(ctx.nixie.harness.now() + 3_600_000),
    clientActionID: crypto.randomUUID(),
  });

  void Promise.allSettled([answering]);

  await asked.process.waitForArrival('defer.commit.after', asked.proposal.proposalID);
  await asked.process.kill();

  const second = ctx.nixie.harness.start();

  await second.ready;

  const api = await createTestClient(second, { token: asked.api.token });

  await api.client.approvals.answerProposal({
    proposalID: asked.proposal.proposalID,
    actionHash: asked.proposal.actionHash,
    choice: 'defer',
    deferUntil: new Date(ctx.nixie.harness.now() + 7_200_000),
    clientActionID: crypto.randomUUID(),
  });

  const afterRedefer = await api.client.approvals.listItems();

  await ctx.nixie.harness.advance(3_600_000, { settle: true, settleTimeoutMs: 10_000 });

  const recordsAfterFirstReturn = await ctx.nixie.readRecords();

  await second.request('returnProposal', {
    proposalID: asked.proposal.proposalID,
    shortID: asked.proposal.shortID,
    generation: 1,
    thread: 'conversation',
  });

  const afterStaleReturn = await api.client.approvals.listItems();

  await ctx.nixie.advanceUntilRecord(
    900_000,
    8,
    (record) => record.kind === 'proposals.returned' && record.payload['generation'] === 2,
  );

  await ctx.nixie.harness.advance(900_000, { settle: true, settleTimeoutMs: 10_000 });

  const afterCurrentReturn = await api.client.approvals.listItems();

  await second.kill();

  const records = await ctx.nixie.readRecords();
  const oracle = await runOracle(ctx.nixie);

  expect(
    afterRedefer.items.map((item) => [item.proposal.state, item.proposal.deferGeneration]),
  ).toStrictEqual([['deferred', 2]]);

  expect(
    recordsAfterFirstReturn.filter((record) => record.kind === 'proposals.returned'),
  ).toStrictEqual([]);

  expect(
    afterStaleReturn.items.map((item) => [item.proposal.state, item.proposal.deferGeneration]),
  ).toStrictEqual([['deferred', 2]]);

  expect(afterCurrentReturn.items.map((item) => item.proposal.state)).toStrictEqual(['pending']);

  expect(
    records
      .filter((record) => record.kind === 'proposals.returned')
      .map((record) => record.payload['generation']),
  ).toStrictEqual([1, 2]);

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
