import { expect, test } from 'bun:test';
import { collectLoopFacts, runHostCommand, startE2ENixie } from '@heynixie/server/test-utils';
import { ignoreRejection } from '@zgeoff/std';
import { z } from 'zod';

async function setupTest() {
  const nixie = await startE2ENixie({
    isLoopGuestScripted: true,
    extraConfig: [
      'phone:',
      '  number: deployment:phone_number',
      '  twilio:',
      '    account_sid: deployment:twilio_account_sid',
      '    api_key_sid: deployment:twilio_key_sid',
      '    credential: deployment:twilio',
      '    api_url: https://api.twilio.test',
    ],
    extraSecrets: [
      'connector_credentials:',
      '  twilio: twilio-key',
      'settings:',
      '  phone_number: "+61411111111"',
      '  twilio_account_sid: AC00000000000000000000000000000000',
      '  twilio_key_sid: SK00000000000000000000000000000000',
    ],
  });

  const inputSchema = z.object({ messages: z.array(z.json()) });

  return { nixie, inputsSchema: z.array(inputSchema) };
}

test("it shreds the conversation's transcript that a tool copied a text into, and opens a new one, when a forget of the text that names no session finishes", async () => {
  const ctx = await setupTest();

  const usage = {
    uncachedInputTokens: 300,
    cacheReadTokens: 0,
    cacheWrite5mTokens: 0,
    cacheWrite1hTokens: 0,
    outputTokens: 20,
  };

  const source = { provider: 'anthropic', api: 'anthropic-messages', model: 'claude-test-1' };
  const first = ctx.nixie.harness.start();

  await first.ready;

  await first.request('deliverText', {
    from: '+61400000001',
    body: 'The side gate code is 4471.',
  });

  const received = await ctx.nixie.advanceUntilRecord(
    10_000,
    6,
    (record) => record.kind === 'phone.text_received',
  );

  const textID = String(received.payload['shortID']);

  const readAnswer = {
    kind: 'answer' as const,
    answer: {
      type: 'answer' as const,
      stop: 'calls' as const,
      message: {
        role: 'assistant' as const,
        content: [
          { type: 'call' as const, id: 'toolu_1', name: 'phone.read', input: { text: textID } },
        ],
        source,
      },
      usage,
    },
  };

  const forgetAnswer = {
    kind: 'answer' as const,
    answer: {
      type: 'answer' as const,
      stop: 'calls' as const,
      message: {
        role: 'assistant' as const,
        content: [
          { type: 'call' as const, id: 'toolu_2', name: 'phone.forget', input: { text: textID } },
        ],
        source,
      },
      usage,
    },
  };

  const textAnswer = {
    kind: 'answer' as const,
    answer: {
      type: 'answer' as const,
      stop: 'end' as const,
      message: {
        role: 'assistant' as const,
        content: [{ type: 'text' as const, text: 'Done.' }],
        source,
      },
      usage,
    },
  };

  await first.request('addLoopReplies', { replies: [readAnswer, textAnswer] });

  ignoreRejection(
    first.request('sendMessage', { thread: 'conversation', text: 'Read my newest text.' }),
    'a failed send never starts the turn that the test waits for',
  );

  const readEnded = await ctx.nixie.advanceUntilRecord(
    10_000,
    6,
    (record) => record.kind === 'model.turn_ended' && record.thread === 'conversation',
  );

  await first.request('addLoopReplies', { replies: [forgetAnswer, textAnswer] });

  ignoreRejection(
    first.request('sendMessage', { thread: 'conversation', text: 'Forget that text.' }),
    'a failed send never starts the turn that the test waits for',
  );

  const forgetEnded = await ctx.nixie.advanceUntilRecord(
    10_000,
    6,
    (record) =>
      record.kind === 'model.turn_ended' &&
      record.thread === 'conversation' &&
      record.sequence > readEnded.sequence,
  );

  const finished = await ctx.nixie.waitForRecord(
    (record) => record.kind === 'erasure.finished' && record.payload['kind'] === 'text',
  );

  const readBefore = await first.request('readLoopInputs', null);

  await first.kill();

  const atForget = await first.waitForExit();

  const second = ctx.nixie.harness.start();

  await second.ready;

  await second.request('addLoopReplies', { replies: [textAnswer] });

  ignoreRejection(
    second.request('sendMessage', { thread: 'conversation', text: 'What did my text say?' }),
    'a failed send never starts the turn that the test waits for',
  );

  await ctx.nixie.advanceUntilRecord(
    10_000,
    6,
    (record) =>
      record.kind === 'model.turn_ended' &&
      record.thread === 'conversation' &&
      record.sequence > forgetEnded.sequence,
  );

  const readAfter = await second.request('readLoopInputs', null);

  await second.kill();

  const allRecords = await ctx.nixie.readRecords();

  const records = allRecords.filter((record) => record.thread === 'conversation');

  const transcript = atForget.records.filter(
    (record) =>
      record.thread === 'conversation' &&
      record.sequence < finished.sequence &&
      [
        'model.transcript_opened',
        'model.input_added',
        'model.message',
        'model.request_ended',
      ].includes(record.kind),
  );

  // each request the guest took is one frame, and the cut step sent none
  const framesBefore = records.filter(
    (record) => record.kind === 'model.request_started' && record.sequence < finished.sequence,
  ).length;

  const sentAfter = [
    ...ctx.inputsSchema.parse(readBefore).slice(framesBefore),
    ...ctx.inputsSchema.parse(readAfter),
  ];

  const copies = transcript.filter(
    (record) => record.kind === 'model.input_added' && record.payload['source'] === 'tool',
  );

  expect({
    copies: copies.map((record) => record.erasable.status),
    readable: transcript.filter((record) => record.erasable.status === 'readable').length,
    invalidations: records
      .filter((record) => record.kind === 'model.session_invalidated')
      .map((record) => [record.payload, record.sequence < finished.sequence]),
    openings: records
      .filter((record) => record.kind === 'model.transcript_opened')
      .map((record) => record.payload['reason']),
    turnEnds: records
      .filter((record) => record.kind === 'model.turn_ended')
      .map((record) => record.payload['outcome']),
    framesAfter: sentAfter.length,
    sentAfter: JSON.stringify(sentAfter).includes('4471'),
  }).toStrictEqual({
    framesAfter: 2,
    copies: ['shredded', 'shredded'],
    readable: 0,
    invalidations: [[{ scope: 'transcript' }, true]],
    openings: ['first', 'forget'],
    turnEnds: ['finished', 'finished', 'finished'],
    sentAfter: false,
  });
});

test("it holds the turn's step in flight when the forget.message call of its own tool round is approved and finishes, and ends the turn on a new transcript with each call run once", async () => {
  const ctx = await setupTest();

  const usage = {
    uncachedInputTokens: 300,
    cacheReadTokens: 0,
    cacheWrite5mTokens: 0,
    cacheWrite1hTokens: 0,
    outputTokens: 20,
  };

  const source = { provider: 'anthropic', api: 'anthropic-messages', model: 'claude-test-1' };

  const textAnswer = {
    kind: 'answer' as const,
    answer: {
      type: 'answer' as const,
      stop: 'end' as const,
      message: {
        role: 'assistant' as const,
        content: [{ type: 'text' as const, text: 'Done.' }],
        source,
      },
      usage,
    },
  };

  const first = ctx.nixie.harness.start();

  await first.ready;

  await first.request('addLoopReplies', { replies: [textAnswer] });

  const toldSequence = await first.request('sendMessage', {
    thread: 'conversation',
    text: 'The shed code is 9182.',
  });

  const told = Number(toldSequence);

  const toldEnded = await ctx.nixie.advanceUntilRecord(
    10_000,
    6,
    (record) => record.kind === 'model.turn_ended' && record.thread === 'conversation',
  );

  const forgetAnswer = {
    kind: 'answer' as const,
    answer: {
      type: 'answer' as const,
      stop: 'calls' as const,
      message: {
        role: 'assistant' as const,
        content: [
          {
            type: 'call' as const,
            id: 'toolu_1',
            name: 'forget.message',
            input: { record: String(told) },
          },
          { type: 'call' as const, id: 'toolu_2', name: 'time.now', input: {} },
        ],
        source,
      },
      usage,
    },
  };

  const heldAnswer = {
    kind: 'answer' as const,
    when: 'on_abort' as const,
    answer: {
      type: 'answer' as const,
      stop: 'end' as const,
      message: {
        role: 'assistant' as const,
        content: [{ type: 'text' as const, text: 'Cut answer.' }],
        source,
      },
      usage,
    },
  };

  await first.request('addLoopReplies', { replies: [forgetAnswer, heldAnswer, textAnswer] });

  ignoreRejection(
    first.request('sendMessage', { thread: 'conversation', text: 'Forget the shed code.' }),
    'a failed send never starts the turn that the test waits for',
  );

  const proposed = await ctx.nixie.waitForRecord(
    (record) => record.kind === 'policy.action_proposed',
  );

  // the answer of the turn's next request goes out only when the host aborts the request, so the
  // approval lands while that step is in flight
  await ctx.nixie.waitForRecord(
    (record) =>
      record.kind === 'model.request_started' &&
      record.thread === 'conversation' &&
      record.sequence > proposed.sequence,
  );

  const approved = await runHostCommand(ctx.nixie.configPath, [
    'proposals',
    'approve',
    String(proposed.payload['shortID']),
  ]);

  await ctx.nixie.advanceUntilRecord(
    10_000,
    6,
    (record) =>
      record.kind === 'model.turn_ended' &&
      record.thread === 'conversation' &&
      record.sequence > toldEnded.sequence,
  );

  const finished = await ctx.nixie.waitForRecord(
    (record) => record.kind === 'erasure.finished' && record.payload['kind'] === 'record',
  );

  await first.kill();

  const allRecords = await ctx.nixie.readRecords();
  const allActions = await ctx.nixie.readActions();

  const records = allRecords.filter((record) => record.thread === 'conversation');
  const actions = allActions.filter((action) => action.taskID === 'conversation');

  expect({
    approved: approved.exitCode,
    finished: finished.payload['targetID'],
    facts: collectLoopFacts(records, actions),
    actions: actions.map((action) => action.tool),
    outcomes: records
      .filter((record) => record.kind === 'action.outcome')
      .map((record) => record.payload['status']),
    errored: records.filter((record) => record.kind === 'task.step_errored').length,
    interrupted: [
      ...new Set(
        records
          .filter((record) => record.kind === 'task.step_interrupted')
          .map((record) => record.payload['isHeld']),
      ),
    ],
    openings: records
      .filter((record) => record.kind === 'model.transcript_opened')
      .map((record) => record.payload['reason']),
    repliesAfter: records.filter(
      (record) => record.kind === 'model.reply' && record.sequence > finished.sequence,
    ).length,
  }).toStrictEqual({
    approved: 0,
    finished: String(told),
    facts: {
      calls: [
        {
          callKey: expect.any(String),
          tool: 'forget.message',
          outcomes: ['queued'],
          inputs: 1,
          actions: [null],
        },
        {
          callKey: expect.any(String),
          tool: 'time.now',
          outcomes: ['result'],
          inputs: 1,
          actions: [null],
        },
      ],
      strayResults: 0,
      strayInputs: 0,
      missingActions: 0,
      requests: 4,
      repeatedRequests: 0,
      messages: 3,
      requestEnds: ['interrupted uncounted'],
      turnEnds: ['finished', 'finished'],
      keptReplies: 2,
      voidedKeptReplies: 0,
    },
    actions: ['forget.message'],
    outcomes: ['done'],
    errored: 0,
    interrupted: [true],
    openings: ['first', 'forget'],
    repliesAfter: 1,
  });
});

test('it holds a step whose tool round a forget cut between 2 calls, and the next step settles the running call, drops the unstarted one and opens a new transcript', async () => {
  const ctx = await setupTest();

  const usage = {
    uncachedInputTokens: 300,
    cacheReadTokens: 0,
    cacheWrite5mTokens: 0,
    cacheWrite1hTokens: 0,
    outputTokens: 20,
  };

  const source = { provider: 'anthropic', api: 'anthropic-messages', model: 'claude-test-1' };
  const first = ctx.nixie.harness.start();

  await first.ready;

  await ctx.nixie.waitForQueueCheck();
  await ctx.nixie.markKnownPlace('team');

  ctx.nixie.provider.addReplies({ kind: 'success', result: { sent: 'the bed notes' } });

  await first.request('deliverText', {
    from: '+61400000002',
    body: 'Your parcel is at the depot.',
  });

  const received = await ctx.nixie.advanceUntilRecord(
    10_000,
    6,
    (record) => record.kind === 'phone.text_received',
  );

  const forgetAnswer = {
    kind: 'answer' as const,
    answer: {
      type: 'answer' as const,
      stop: 'calls' as const,
      message: {
        role: 'assistant' as const,
        content: [
          {
            type: 'call' as const,
            id: 'toolu_1',
            name: 'phone.forget',
            input: { text: String(received.payload['shortID']) },
          },
        ],
        source,
      },
      usage,
    },
  };

  const roundAnswer = {
    kind: 'answer' as const,
    answer: {
      type: 'answer' as const,
      stop: 'calls' as const,
      message: {
        role: 'assistant' as const,
        content: [
          { type: 'text' as const, text: 'I will read the clock twice and send the bed notes.' },
          { type: 'call' as const, id: 'toolu_2', name: 'time.now', input: {} },
          { type: 'call' as const, id: 'toolu_3', name: 'time.now', input: {} },
          {
            type: 'call' as const,
            id: 'toolu_4',
            name: 'test.send',
            input: { to: 'team', body: 'The bed notes.' },
          },
        ],
        source,
      },
      usage,
    },
  };

  const textAnswer = {
    kind: 'answer' as const,
    answer: {
      type: 'answer' as const,
      stop: 'end' as const,
      message: {
        role: 'assistant' as const,
        content: [{ type: 'text' as const, text: 'Done.' }],
        source,
      },
      usage,
    },
  };

  await first.request('arm', { point: 'erasure.turn_inputs_removed', times: 1 });
  await first.request('addLoopReplies', { replies: [forgetAnswer, textAnswer] });

  ignoreRejection(
    first.request('sendMessage', { thread: 'conversation', text: 'Forget the parcel text.' }),
    'a failed send never starts the turn that the test waits for',
  );

  const forgetEnded = await ctx.nixie.advanceUntilRecord(
    10_000,
    6,
    (record) => record.kind === 'model.turn_ended' && record.thread === 'conversation',
  );

  const erasure = await first.waitForArrival('erasure.turn_inputs_removed');

  await first.request('arm', { point: 'time.now.running', times: 2 });
  await first.request('addLoopReplies', { replies: [roundAnswer, textAnswer] });

  ignoreRejection(
    first.request('sendMessage', { thread: 'conversation', text: 'Send the bed notes.' }),
    'a failed send never starts the turn that the test waits for',
  );

  const firstClock = await first.waitForArrival('time.now.running');

  first.release(firstClock);

  const running = await first.waitForArrival('time.now.running');

  first.release(erasure);

  const finished = await ctx.nixie.waitForRecord(
    (record) => record.kind === 'erasure.finished' && record.payload['kind'] === 'text',
  );

  first.release(running);

  const roundEnded = await ctx.nixie.advanceUntilRecord(
    10_000,
    6,
    (record) =>
      record.kind === 'model.turn_ended' &&
      record.thread === 'conversation' &&
      record.sequence > forgetEnded.sequence,
  );

  await first.kill();

  const allRecords = await ctx.nixie.readRecords();
  const allActions = await ctx.nixie.readActions();

  const records = allRecords.filter(
    (record) => record.thread === 'conversation' && record.sequence > forgetEnded.sequence,
  );

  const actions = allActions.filter((action) => action.taskID === 'conversation');
  const held = records.find((record) => record.kind === 'task.step_interrupted');

  // a commit names its step in the record's step key, and every other step record in its payload
  const heldStep = records.filter(
    (record) =>
      record.kind.startsWith('task.step_') &&
      (record.payload['stepKey'] ?? record.stepKey) === held?.payload['stepKey'],
  );

  expect({
    finishedInRound: finished.sequence < roundEnded.sequence,
    held: held?.payload['isHeld'],
    heldStep: heldStep.map((record) => record.kind),
    facts: collectLoopFacts(records, actions),
    actions: actions.map((action) => action.tool),
    sends: ctx.nixie.provider.calls.map((call) => call.body),
    openings: records
      .filter((record) => record.kind === 'model.transcript_opened')
      .map((record) => record.payload['reason']),
  }).toStrictEqual({
    finishedInRound: true,
    held: true,
    heldStep: [
      'task.step_started',
      'task.step_interrupted',
      'task.step_started',
      'task.step_committed',
    ],
    facts: {
      calls: [
        {
          callKey: expect.any(String),
          tool: 'time.now',
          outcomes: ['result'],
          inputs: 1,
          actions: [null],
        },
        {
          callKey: expect.any(String),
          tool: 'time.now',
          outcomes: ['error'],
          inputs: 1,
          actions: [null],
        },
      ],
      strayResults: 0,
      strayInputs: 0,
      missingActions: 0,
      requests: 2,
      repeatedRequests: 0,
      messages: 2,
      requestEnds: [],
      turnEnds: ['finished'],
      keptReplies: 2,
      voidedKeptReplies: 0,
    },
    actions: [],
    sends: [],
    openings: ['forget'],
  });
});

test('it queues no action from a step that a forget cut while its queued call waited to commit, and the step ends held', async () => {
  const ctx = await setupTest();

  const usage = {
    uncachedInputTokens: 300,
    cacheReadTokens: 0,
    cacheWrite5mTokens: 0,
    cacheWrite1hTokens: 0,
    outputTokens: 20,
  };

  const source = { provider: 'anthropic', api: 'anthropic-messages', model: 'claude-test-1' };
  const first = ctx.nixie.harness.start();

  await first.ready;

  await ctx.nixie.waitForQueueCheck();
  await ctx.nixie.markKnownPlace('team');

  ctx.nixie.provider.addReplies({ kind: 'success', result: { sent: 'the hedge notes' } });

  await first.request('deliverText', {
    from: '+61400000002',
    body: 'Your parcel is at the depot.',
  });

  const received = await ctx.nixie.advanceUntilRecord(
    10_000,
    6,
    (record) => record.kind === 'phone.text_received',
  );

  const forgetAnswer = {
    kind: 'answer' as const,
    answer: {
      type: 'answer' as const,
      stop: 'calls' as const,
      message: {
        role: 'assistant' as const,
        content: [
          {
            type: 'call' as const,
            id: 'toolu_1',
            name: 'phone.forget',
            input: { text: String(received.payload['shortID']) },
          },
        ],
        source,
      },
      usage,
    },
  };

  const sendAnswer = {
    kind: 'answer' as const,
    answer: {
      type: 'answer' as const,
      stop: 'calls' as const,
      message: {
        role: 'assistant' as const,
        content: [
          {
            type: 'call' as const,
            id: 'toolu_2',
            name: 'test.send',
            input: { to: 'team', body: 'The hedge notes.' },
          },
        ],
        source,
      },
      usage,
    },
  };

  const textAnswer = {
    kind: 'answer' as const,
    answer: {
      type: 'answer' as const,
      stop: 'end' as const,
      message: {
        role: 'assistant' as const,
        content: [{ type: 'text' as const, text: 'Done.' }],
        source,
      },
      usage,
    },
  };

  await first.request('arm', { point: 'erasure.turn_inputs_removed', times: 1 });
  await first.request('addLoopReplies', { replies: [forgetAnswer, textAnswer] });

  ignoreRejection(
    first.request('sendMessage', { thread: 'conversation', text: 'Forget the parcel text.' }),
    'a failed send never starts the turn that the test waits for',
  );

  const forgetEnded = await ctx.nixie.advanceUntilRecord(
    10_000,
    6,
    (record) => record.kind === 'model.turn_ended' && record.thread === 'conversation',
  );

  const erasure = await first.waitForArrival('erasure.turn_inputs_removed');

  await first.request('arm', { point: 'queue.commit.before', times: 1 });
  await first.request('addLoopReplies', { replies: [sendAnswer, textAnswer] });

  ignoreRejection(
    first.request('sendMessage', { thread: 'conversation', text: 'Send the hedge notes.' }),
    'a failed send never starts the turn that the test waits for',
  );

  const queuing = await first.waitForArrival('queue.commit.before');

  first.release(erasure);

  const finished = await ctx.nixie.waitForRecord(
    (record) => record.kind === 'erasure.finished' && record.payload['kind'] === 'text',
  );

  first.release(queuing);

  const sendEnded = await ctx.nixie.advanceUntilRecord(
    10_000,
    6,
    (record) =>
      record.kind === 'model.turn_ended' &&
      record.thread === 'conversation' &&
      record.sequence > forgetEnded.sequence,
  );

  await first.kill();

  const allRecords = await ctx.nixie.readRecords();
  const allActions = await ctx.nixie.readActions();

  const records = allRecords.filter(
    (record) => record.thread === 'conversation' && record.sequence > forgetEnded.sequence,
  );

  expect({
    finishedInTurn: finished.sequence < sendEnded.sequence,
    held: records
      .filter((record) => record.kind === 'task.step_interrupted')
      .map((record) => record.payload['isHeld']),
    actions: allActions.filter((action) => action.taskID === 'conversation').length,
    sends: ctx.nixie.provider.calls.length,
  }).toStrictEqual({ finishedInTurn: true, held: [true], actions: 0, sends: 0 });
});

test("it leaves only the session cleanup's unscoped invalidation on the conversation after a message forget, and the next step opens for the forget", async () => {
  const ctx = await setupTest();

  const usage = {
    uncachedInputTokens: 300,
    cacheReadTokens: 0,
    cacheWrite5mTokens: 0,
    cacheWrite1hTokens: 0,
    outputTokens: 20,
  };

  const source = { provider: 'anthropic', api: 'anthropic-messages', model: 'claude-test-1' };

  const textAnswer = {
    kind: 'answer' as const,
    answer: {
      type: 'answer' as const,
      stop: 'end' as const,
      message: {
        role: 'assistant' as const,
        content: [{ type: 'text' as const, text: 'Done.' }],
        source,
      },
      usage,
    },
  };

  const first = ctx.nixie.harness.start();

  await first.ready;

  await first.request('addLoopReplies', { replies: [textAnswer] });

  const toldSequence = await first.request('sendMessage', {
    thread: 'conversation',
    text: 'The kiln key is blue.',
  });

  const told = Number(toldSequence);

  const toldEnded = await ctx.nixie.advanceUntilRecord(
    10_000,
    6,
    (record) => record.kind === 'model.turn_ended' && record.thread === 'conversation',
  );

  const forgetAnswer = {
    kind: 'answer' as const,
    answer: {
      type: 'answer' as const,
      stop: 'calls' as const,
      message: {
        role: 'assistant' as const,
        content: [
          {
            type: 'call' as const,
            id: 'toolu_1',
            name: 'forget.message',
            input: { record: String(told) },
          },
        ],
        source,
      },
      usage,
    },
  };

  await first.request('addLoopReplies', { replies: [forgetAnswer, textAnswer] });

  ignoreRejection(
    first.request('sendMessage', { thread: 'conversation', text: 'Forget the kiln key.' }),
    'a failed send never starts the turn that the test waits for',
  );

  const proposed = await ctx.nixie.waitForRecord(
    (record) => record.kind === 'policy.action_proposed',
  );

  const forgetEnded = await ctx.nixie.advanceUntilRecord(
    10_000,
    6,
    (record) =>
      record.kind === 'model.turn_ended' &&
      record.thread === 'conversation' &&
      record.sequence > toldEnded.sequence,
  );

  await runHostCommand(ctx.nixie.configPath, [
    'proposals',
    'approve',
    String(proposed.payload['shortID']),
  ]);

  const finished = await ctx.nixie.waitForRecord(
    (record) => record.kind === 'erasure.finished' && record.payload['kind'] === 'record',
  );

  await first.request('addLoopReplies', { replies: [textAnswer] });

  ignoreRejection(
    first.request('sendMessage', { thread: 'conversation', text: 'Is the kiln on?' }),
    'a failed send never starts the turn that the test waits for',
  );

  await ctx.nixie.advanceUntilRecord(
    10_000,
    6,
    (record) =>
      record.kind === 'model.turn_ended' &&
      record.thread === 'conversation' &&
      record.sequence > Math.max(forgetEnded.sequence, finished.sequence),
  );

  await first.kill();

  const allRecords = await ctx.nixie.readRecords();

  const records = allRecords.filter((record) => record.thread === 'conversation');

  expect({
    invalidations: records
      .filter((record) => record.kind === 'model.session_invalidated')
      .map((record) => record.payload),
    openings: records
      .filter((record) => record.kind === 'model.transcript_opened')
      .map((record) => record.payload['reason']),
  }).toStrictEqual({
    invalidations: [{ recordSequence: told }],
    openings: ['first', 'forget'],
  });
});
