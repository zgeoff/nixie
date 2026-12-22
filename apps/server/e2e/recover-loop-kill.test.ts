import { expect, test } from 'bun:test';
import { serializeInput } from '@heynixie/models';
import { collectLoopFacts, startE2ENixie } from '@heynixie/server/test-utils';
import { ignoreRejection } from '@zgeoff/std';
import { z } from 'zod';

async function setupTest() {
  const nixie = await startE2ENixie({ isLoopGuestScripted: true });

  const inputSchema = z.object({
    cacheKey: z.string(),
    system: z.string(),
    tools: z.array(z.json()),
    messages: z.array(z.json()),
  });

  return { nixie, inputsSchema: z.array(inputSchema) };
}

test('it sends the same input again after a host kill between the first request of a turn and its send', async () => {
  const ctx = await setupTest();

  const textAnswer = {
    kind: 'answer' as const,
    answer: {
      type: 'answer' as const,
      stop: 'end' as const,
      message: {
        role: 'assistant' as const,
        content: [{ type: 'text' as const, text: 'Bed 3 holds kale.' }],
        source: { provider: 'anthropic', api: 'anthropic-messages', model: 'claude-test-1' },
      },
      usage: {
        uncachedInputTokens: 300,
        cacheReadTokens: 0,
        cacheWrite5mTokens: 0,
        cacheWrite1hTokens: 0,
        outputTokens: 20,
      },
    },
  };

  const first = ctx.nixie.harness.start();

  await first.ready;

  await first.request('arm', { point: 'loop.request.stored', times: 1 });
  await first.request('addLoopReplies', { replies: [textAnswer] });

  ignoreRejection(
    first.request('sendMessage', { thread: 'conversation', text: 'What grows in bed 3?' }),
    'the test kills nixie, which can end the request with no answer',
  );

  await first.waitForArrival('loop.request.stored');
  await first.kill();

  const second = ctx.nixie.harness.start();

  await second.ready;

  await second.request('addLoopReplies', { replies: [textAnswer] });

  await ctx.nixie.advanceUntilRecord(
    10_000,
    6,
    (record) => record.kind === 'model.turn_ended' && record.thread === 'conversation',
  );

  await second.kill();

  const allRecords = await ctx.nixie.readRecords();

  const records = allRecords.filter((record) => record.thread === 'conversation');

  expect({
    openings: records.filter((record) => record.kind === 'model.transcript_opened').length,
    inboxInputs: records.filter(
      (record) => record.kind === 'model.input_added' && record.payload['source'] === 'inbox',
    ).length,
    requests: records
      .filter((record) => record.kind === 'model.request_started')
      .map((record) => record.payload['inputHash']),
    requestEnds: records
      .filter((record) => record.kind === 'model.request_ended')
      .map((record) => record.payload['outcome']),
    ended: records
      .filter((record) => record.kind === 'model.turn_ended')
      .map((record) => record.payload['outcome']),
  }).toStrictEqual({
    openings: 1,
    inboxInputs: 1,
    requests: [
      expect.any(String),
      records.find((record) => record.kind === 'model.request_started')?.payload['inputHash'],
    ],
    requestEnds: ['interrupted'],
    ended: ['finished'],
  });
});

// 2 clock reads beside a queued send, then a send alone, then text. The step runs calls one at a
// time, so no kill finds 2 calls running or 2 results unstored. `isResent` marks a row whose first
// frame after the kill holds the exact input of the cut request's frame.
test.each([
  {
    row: 'K1, the second request stored and not sent',
    point: 'loop.request.stored',
    arrival: 2,
    cutWhen: 'at_once' as const,
    atKill: { called: 3, stored: 3 },
    requests: 4,
    frames: 4,
    isResent: false,
    ends: ['interrupted uncounted'],
    repeated: 1,
    clocks: ['result', 'result'],
  },
  {
    row: 'K2, the second request in flight with its answer held',
    point: 'loop.request.sent',
    arrival: 2,
    cutWhen: 'on_release' as const,
    atKill: { called: 3, stored: 3 },
    requests: 4,
    frames: 5,
    isResent: true,
    ends: ['interrupted uncounted'],
    repeated: 1,
    clocks: ['result', 'result'],
  },
  {
    row: 'K4, the second answer arrived and not stored',
    point: 'loop.answer.arrived',
    arrival: 2,
    cutWhen: 'at_once' as const,
    atKill: { called: 3, stored: 3 },
    requests: 4,
    frames: 5,
    isResent: true,
    ends: ['interrupted uncounted'],
    repeated: 1,
    clocks: ['result', 'result'],
  },
  {
    row: 'K5, the first answer stored and none of its calls made',
    point: 'loop.message.stored',
    arrival: 1,
    cutWhen: 'at_once' as const,
    atKill: { called: 0, stored: 0 },
    requests: 3,
    frames: 4,
    isResent: false,
    ends: [],
    repeated: 0,
    clocks: ['result', 'result'],
  },
  {
    row: 'K6, the first clock read running as the one open call, since calls run one at a time',
    point: 'time.now.running',
    arrival: 1,
    cutWhen: 'at_once' as const,
    atKill: { called: 1, stored: 0 },
    requests: 3,
    frames: 4,
    isResent: false,
    ends: [],
    repeated: 0,
    clocks: ['error', 'result'],
  },
  {
    row: 'K7, the first clock read finished with no result stored and the later calls not made',
    point: 'loop.result.before',
    arrival: 1,
    cutWhen: 'at_once' as const,
    atKill: { called: 1, stored: 0 },
    requests: 3,
    frames: 4,
    isResent: false,
    ends: [],
    repeated: 0,
    clocks: ['error', 'result'],
  },
  {
    row: 'K7, the queued send finished with no result stored, after both clock reads stored theirs',
    point: 'loop.result.before',
    arrival: 3,
    cutWhen: 'at_once' as const,
    atKill: { called: 3, stored: 2 },
    requests: 3,
    frames: 4,
    isResent: false,
    ends: [],
    repeated: 0,
    clocks: ['result', 'result'],
  },
  {
    row: "K8, the second clock read running beside the first one's stored result, before the send",
    point: 'time.now.running',
    arrival: 2,
    cutWhen: 'at_once' as const,
    atKill: { called: 2, stored: 1 },
    requests: 3,
    frames: 4,
    isResent: false,
    ends: [],
    repeated: 0,
    clocks: ['result', 'error'],
  },
  {
    row: 'K9, every result stored and the step not committed',
    point: 'loop.round.settled',
    arrival: 1,
    cutWhen: 'at_once' as const,
    atKill: { called: 3, stored: 3 },
    requests: 3,
    frames: 4,
    isResent: false,
    ends: [],
    repeated: 0,
    clocks: ['result', 'result'],
  },
  {
    row: 'K9b, the step committed and the next step not started',
    point: 'step.commit.after',
    workID: 'conversation',
    arrival: 1,
    cutWhen: 'at_once' as const,
    atKill: { called: 3, stored: 3 },
    requests: 3,
    frames: 4,
    isResent: false,
    ends: [],
    repeated: 0,
    clocks: ['result', 'result'],
  },
])(
  'it ends the turn on the final text, runs each send once, stores each call once and keeps each reply after a host kill at $row',
  async (row) => {
    const ctx = await setupTest();

    const usage = {
      uncachedInputTokens: 300,
      cacheReadTokens: 0,
      cacheWrite5mTokens: 0,
      cacheWrite1hTokens: 0,
      outputTokens: 20,
    };

    const source = { provider: 'anthropic', api: 'anthropic-messages', model: 'claude-test-1' };

    const roundAnswer = {
      kind: 'answer' as const,
      answer: {
        type: 'answer' as const,
        stop: 'calls' as const,
        message: {
          role: 'assistant' as const,
          content: [
            { type: 'text' as const, text: 'I will read the clock twice and send the bed notes.' },
            { type: 'call' as const, id: 'toolu_1', name: 'time.now', input: {} },
            { type: 'call' as const, id: 'toolu_2', name: 'time.now', input: {} },
            {
              type: 'call' as const,
              id: 'toolu_3',
              name: 'test.send',
              input: { to: 'team', body: 'The bed notes.' },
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
              id: 'toolu_4',
              name: 'test.send',
              input: { to: 'team', body: 'The harvest summary.' },
            },
          ],
          source,
        },
        usage,
      },
    };

    const cutAnswer = {
      kind: 'answer' as const,
      when: row.cutWhen,
      answer: {
        type: 'answer' as const,
        stop: 'calls' as const,
        message: {
          role: 'assistant' as const,
          content: [
            {
              type: 'call' as const,
              id: 'toolu_cut',
              name: 'test.send',
              input: { to: 'team', body: 'The cut summary.' },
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
          content: [{ type: 'text' as const, text: 'Both are queued.' }],
          source,
        },
        usage,
      },
    };

    const laterAnswer = {
      kind: 'answer' as const,
      answer: {
        type: 'answer' as const,
        stop: 'end' as const,
        message: {
          role: 'assistant' as const,
          content: [{ type: 'text' as const, text: 'I sent the bed notes and the summary.' }],
          source,
        },
        usage,
      },
    };

    const first = ctx.nixie.harness.start();

    await first.ready;

    await ctx.nixie.waitForQueueCheck();
    await ctx.nixie.markKnownPlace('team');

    ctx.nixie.provider.addReplies(
      { kind: 'success', result: { sent: 'the bed notes' } },
      { kind: 'success', result: { sent: 'the harvest summary' } },
    );

    await first.request('arm', {
      point: row.point,
      times: row.arrival,
      ...('workID' in row ? { workID: row.workID } : {}),
    });

    await first.request('addLoopReplies', { replies: [roundAnswer, cutAnswer] });

    ignoreRejection(
      first.request('sendMessage', { thread: 'conversation', text: 'Send the bed notes.' }),
      'a failed send never starts the turn that the test waits for',
    );

    const released = { count: 0 };

    while (released.count < row.arrival - 1) {
      const arrival = await first.waitForArrival(row.point);

      first.release(arrival);

      released.count += 1;
    }

    await first.waitForArrival(row.point);

    const readBefore = await first.request('readLoopInputs', null);
    const recordsAtKill = await ctx.nixie.readRecords();

    const sentBefore = ctx.inputsSchema.parse(readBefore);

    await first.kill();

    const second = ctx.nixie.harness.start();

    await second.ready;

    await second.request('addLoopReplies', { replies: [sendAnswer, textAnswer, laterAnswer] });

    const turnEnded = await ctx.nixie.advanceUntilRecord(
      10_000,
      6,
      (record) => record.kind === 'model.turn_ended' && record.thread === 'conversation',
    );

    const readAfter = await second.request('readLoopInputs', null);

    const sentAfter = ctx.inputsSchema.parse(readAfter);

    await second.request('forgetNoteBeside', null);

    await ctx.nixie.advanceUntilRecord(
      10_000,
      6,
      (record) => record.kind === 'model.session_invalidated' && record.thread === 'conversation',
    );

    ignoreRejection(
      second.request('sendMessage', { thread: 'conversation', text: 'What did you send?' }),
      'a failed send never starts the turn that the test waits for',
    );

    await ctx.nixie.advanceUntilRecord(
      10_000,
      6,
      (record) =>
        record.kind === 'model.turn_ended' &&
        record.thread === 'conversation' &&
        record.sequence > turnEnded.sequence,
    );

    const readLater = await second.request('readLoopInputs', null);

    const laterInputs = ctx.inputsSchema.parse(readLater);
    const laterInput = JSON.stringify(laterInputs.at(-1)?.messages ?? []);

    await second.kill();

    const allRecords = await ctx.nixie.readRecords();
    const allActions = await ctx.nixie.readActions();

    const records = allRecords.filter((record) => record.thread === 'conversation');
    const actions = allActions.filter((action) => action.taskID === 'conversation');
    const threadAtKill = recordsAtKill.filter((record) => record.thread === 'conversation');
    const lastSent = sentBefore.at(-1);
    const firstAfter = sentAfter.at(0);
    const sentPrefix = serializeInput(lastSent?.messages ?? []).slice(0, -1);
    const lastInput = JSON.stringify(sentAfter.at(-1)?.messages ?? []);
    const firstAfterBytes = serializeInput(firstAfter?.messages ?? []);

    expect({
      atKill: {
        called: threadAtKill.filter((record) => record.kind === 'tool_called').length,
        stored: threadAtKill.filter((record) => record.kind === 'tool_result').length,
      },
      facts: collectLoopFacts(records, actions),
      frames: sentBefore.length + laterInputs.length,
      isResent: firstAfterBytes === serializeInput(lastSent?.messages ?? []),
      cutInInput: JSON.stringify(laterInputs).includes('toolu_cut'),
      sends: ctx.nixie.provider.calls.map((call) => call.body),
      actions: actions.map((action) => action.tool),
      unknown: lastInput.split('nixie does not know whether it ran').length - 1,
      sendCallsInInput: lastInput.split('toolu_4').length - 1,
      resumed: {
        sentBefore: sentPrefix.length > 1,
        prefix: serializeInput(firstAfter?.messages ?? []).startsWith(sentPrefix),
        frame: [firstAfter?.cacheKey, firstAfter?.system, serializeInput(firstAfter?.tools ?? [])],
      },
      openings: records
        .filter((record) => record.kind === 'model.transcript_opened')
        .map((record) => record.payload['reason']),
      laterHistory: [
        laterInput.includes('I will read the clock twice and send the bed notes.'),
        laterInput.includes('Both are queued.'),
      ],
    }).toStrictEqual({
      atKill: row.atKill,
      facts: {
        calls: [
          {
            callKey: expect.any(String),
            tool: 'time.now',
            outcomes: [row.clocks[0]],
            inputs: 1,
            actions: [null],
          },
          {
            callKey: expect.any(String),
            tool: 'time.now',
            outcomes: [row.clocks[1]],
            inputs: 1,
            actions: [null],
          },
          {
            callKey: expect.any(String),
            tool: 'test.send',
            outcomes: ['result'],
            inputs: 1,
            actions: [0],
          },
          {
            callKey: expect.any(String),
            tool: 'test.send',
            outcomes: ['result'],
            inputs: 1,
            actions: [1],
          },
        ],
        strayResults: 0,
        strayInputs: 0,
        missingActions: 0,
        requests: row.requests + 1,
        repeatedRequests: row.repeated,
        messages: 4,
        requestEnds: row.ends,
        turnEnds: ['finished', 'finished'],
        keptReplies: 3,
        voidedKeptReplies: 0,
      },
      frames: row.frames,
      isResent: row.isResent,
      cutInInput: false,
      sends: [
        { to: 'team', body: 'The bed notes.' },
        { to: 'team', body: 'The harvest summary.' },
      ],
      actions: ['test.send', 'test.send'],
      unknown: row.clocks.filter((outcome) => outcome === 'error').length,
      sendCallsInInput: 1,
      resumed: {
        sentBefore: true,
        prefix: true,
        frame: [lastSent?.cacheKey, lastSent?.system, serializeInput(lastSent?.tools ?? [])],
      },
      openings: ['first', 'forget'],
      laterHistory: [true, true],
    });
  },
);

test("it settles a queued send as its queue action after a host kill between the send's queue insert and its result, and queues nothing for the model's equal send after the kill", async () => {
  const ctx = await setupTest();

  const usage = {
    uncachedInputTokens: 300,
    cacheReadTokens: 0,
    cacheWrite5mTokens: 0,
    cacheWrite1hTokens: 0,
    outputTokens: 20,
  };

  const source = { provider: 'anthropic', api: 'anthropic-messages', model: 'claude-test-1' };

  const roundAnswer = {
    kind: 'answer' as const,
    answer: {
      type: 'answer' as const,
      stop: 'calls' as const,
      message: {
        role: 'assistant' as const,
        content: [
          { type: 'text' as const, text: 'I will read the clock twice and send the bed notes.' },
          { type: 'call' as const, id: 'toolu_1', name: 'time.now', input: {} },
          { type: 'call' as const, id: 'toolu_2', name: 'time.now', input: {} },
          {
            type: 'call' as const,
            id: 'toolu_3',
            name: 'test.send',
            input: { to: 'team', body: 'The bed notes.' },
          },
        ],
        source,
      },
      usage,
    },
  };

  const repeatAnswer = {
    kind: 'answer' as const,
    answer: {
      type: 'answer' as const,
      stop: 'calls' as const,
      message: {
        role: 'assistant' as const,
        content: [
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
        content: [{ type: 'text' as const, text: 'The bed notes are queued once.' }],
        source,
      },
      usage,
    },
  };

  const first = ctx.nixie.harness.start();

  await first.ready;

  await ctx.nixie.waitForQueueCheck();
  await ctx.nixie.markKnownPlace('team');

  ctx.nixie.provider.addReplies({ kind: 'success', result: { sent: 'the bed notes' } });

  await first.request('arm', { point: 'queue.commit.after', times: 1 });
  await first.request('addLoopReplies', { replies: [roundAnswer] });

  ignoreRejection(
    first.request('sendMessage', { thread: 'conversation', text: 'Send the bed notes.' }),
    'the test kills nixie, which can end the request with no answer',
  );

  await first.waitForArrival('queue.commit.after');

  const recordsAtKill = await ctx.nixie.readRecords();
  const actionsAtKill = await ctx.nixie.readActions();

  await first.kill();

  const second = ctx.nixie.harness.start();

  await second.ready;

  await second.request('addLoopReplies', { replies: [repeatAnswer, textAnswer] });

  await ctx.nixie.advanceUntilRecord(
    10_000,
    6,
    (record) => record.kind === 'model.turn_ended' && record.thread === 'conversation',
  );

  await ctx.nixie.waitForRecord(
    (record) => record.kind === 'action.outcome' && record.thread === 'conversation',
  );

  const readInputs = await second.request('readLoopInputs', null);

  await second.kill();

  const allRecords = await ctx.nixie.readRecords();
  const allActions = await ctx.nixie.readActions();

  const records = allRecords.filter((record) => record.thread === 'conversation');
  const actions = allActions.filter((action) => action.taskID === 'conversation');
  const threadAtKill = recordsAtKill.filter((record) => record.thread === 'conversation');
  const lastInput = JSON.stringify(ctx.inputsSchema.parse(readInputs).at(-1)?.messages ?? []);

  expect({
    atKill: {
      called: threadAtKill.filter((record) => record.kind === 'tool_called').length,
      stored: threadAtKill.filter((record) => record.kind === 'tool_result').length,
      queued: actionsAtKill.filter((action) => action.taskID === 'conversation').length,
    },
    facts: collectLoopFacts(records, actions),
    actions: actions.map((action) => action.tool),
    sends: ctx.nixie.provider.calls.map((call) => call.body),
    unknown: lastInput.split('nixie does not know whether it ran').length - 1,
  }).toStrictEqual({
    atKill: { called: 3, stored: 2, queued: 1 },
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
          outcomes: ['result'],
          inputs: 1,
          actions: [null],
        },
        {
          callKey: expect.any(String),
          tool: 'test.send',
          outcomes: ['result'],
          inputs: 1,
          actions: [0],
        },
        {
          callKey: expect.any(String),
          tool: 'test.send',
          outcomes: ['result'],
          inputs: 1,
          actions: [0],
        },
      ],
      strayResults: 0,
      strayInputs: 0,
      missingActions: 0,
      requests: 3,
      repeatedRequests: 0,
      messages: 3,
      requestEnds: [],
      turnEnds: ['finished'],
      keptReplies: 2,
      voidedKeptReplies: 0,
    },
    actions: ['test.send'],
    sends: [{ to: 'team', body: 'The bed notes.' }],
    unknown: 0,
  });
});
