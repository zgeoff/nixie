import { expect, test } from 'bun:test';
import { serializeInput } from '@heynixie/models';
import { collectLoopFacts, startE2ENixie } from '@heynixie/server/test-utils';
import { z } from 'zod';

async function setupTest() {
  const nixie = await startE2ENixie({ isLoopHarness: true });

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

  void first.request('sendMessage', { thread: 'conversation', text: 'What grows in bed 3?' });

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
      .map((record) => [record.payload['inputHash'], record.payload['inputBytes']]),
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
      [expect.any(String), expect.any(Number)],
      [
        records.find((record) => record.kind === 'model.request_started')?.payload['inputHash'],
        records.find((record) => record.kind === 'model.request_started')?.payload['inputBytes'],
      ],
    ],
    requestEnds: ['interrupted'],
    ended: ['finished'],
  });
});

// 2 clock reads beside a queued send, then a send alone, then text. The step runs calls one at a
// time, so K8 kills the second clock read once the first one's result is stored. `isResent` marks
// a row whose first frame after the kill holds the exact input of the cut request's frame.
test.each([
  {
    row: 'K1',
    point: 'loop.request.stored',
    arrival: 2,
    cutWhen: 'at_once' as const,
    requests: 4,
    frames: 4,
    isResent: false,
    ends: ['interrupted estimated'],
    repeated: 1,
    unknown: 0,
  },
  {
    row: 'K2',
    point: 'loop.request.sent',
    arrival: 2,
    cutWhen: 'on_abort' as const,
    requests: 4,
    frames: 5,
    isResent: true,
    ends: ['interrupted estimated'],
    repeated: 1,
    unknown: 0,
  },
  {
    row: 'K4',
    point: 'loop.answer.arrived',
    arrival: 2,
    cutWhen: 'at_once' as const,
    requests: 4,
    frames: 5,
    isResent: true,
    ends: ['interrupted estimated'],
    repeated: 1,
    unknown: 0,
  },
  {
    row: 'K5',
    point: 'loop.message.stored',
    arrival: 1,
    cutWhen: 'at_once' as const,
    requests: 3,
    frames: 4,
    isResent: false,
    ends: [],
    repeated: 0,
    unknown: 0,
  },
  {
    row: 'K6 at a direct call',
    point: 'time.now.running',
    arrival: 1,
    cutWhen: 'at_once' as const,
    requests: 3,
    frames: 4,
    isResent: false,
    ends: [],
    repeated: 0,
    unknown: 1,
  },
  {
    row: 'K6 at a queued call',
    point: 'queue.commit.after',
    arrival: 1,
    cutWhen: 'at_once' as const,
    requests: 3,
    frames: 4,
    isResent: false,
    ends: [],
    repeated: 0,
    unknown: 0,
  },
  {
    row: 'K7 at a direct call',
    point: 'loop.result.before',
    arrival: 1,
    cutWhen: 'at_once' as const,
    requests: 3,
    frames: 4,
    isResent: false,
    ends: [],
    repeated: 0,
    unknown: 1,
  },
  {
    row: 'K7 at a queued call',
    point: 'loop.result.before',
    arrival: 3,
    cutWhen: 'at_once' as const,
    requests: 3,
    frames: 4,
    isResent: false,
    ends: [],
    repeated: 0,
    unknown: 0,
  },
  {
    row: 'K8',
    point: 'time.now.running',
    arrival: 2,
    cutWhen: 'at_once' as const,
    requests: 3,
    frames: 4,
    isResent: false,
    ends: [],
    repeated: 0,
    unknown: 1,
  },
  {
    row: 'K9',
    point: 'loop.round.settled',
    arrival: 1,
    cutWhen: 'at_once' as const,
    requests: 3,
    frames: 4,
    isResent: false,
    ends: [],
    repeated: 0,
    unknown: 0,
  },
  {
    row: 'K9b',
    point: 'step.commit.after',
    workID: 'conversation',
    arrival: 1,
    cutWhen: 'at_once' as const,
    requests: 3,
    frames: 4,
    isResent: false,
    ends: [],
    repeated: 0,
    unknown: 0,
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

    void first.request('sendMessage', { thread: 'conversation', text: 'Send the bed notes.' });
    const released = { count: 0 };

    while (released.count < row.arrival - 1) {
      const arrival = await first.waitForArrival(row.point);

      first.release(arrival);

      released.count += 1;
    }

    await first.waitForArrival(row.point);

    const readBefore = await first.request('readLoopInputs', null);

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

    void second.request('sendMessage', { thread: 'conversation', text: 'What did you send?' });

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
    const actions = await ctx.nixie.readActions();

    const records = allRecords.filter((record) => record.thread === 'conversation');
    const lastSent = sentBefore.at(-1);
    const firstAfter = sentAfter.at(0);
    const sentPrefix = serializeInput(lastSent?.messages ?? []).slice(0, -1);
    const lastInput = JSON.stringify(sentAfter.at(-1)?.messages ?? []);
    const firstAfterBytes = serializeInput(firstAfter?.messages ?? []);

    expect({
      facts: collectLoopFacts(records, actions),
      frames: sentBefore.length + laterInputs.length,
      isResent: firstAfterBytes === serializeInput(lastSent?.messages ?? []),
      cutInInput: JSON.stringify(laterInputs).includes('toolu_cut'),
      sends: ctx.nixie.provider.calls.map((call) => call.body),
      actions: actions
        .filter((action) => action.taskID === 'conversation')
        .map((action) => action.tool),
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
      facts: {
        calls: [
          {
            callKey: expect.any(String),
            tool: 'time.now',
            results: 1,
            inputs: 1,
            hasAction: false,
          },
          {
            callKey: expect.any(String),
            tool: 'time.now',
            results: 1,
            inputs: 1,
            hasAction: false,
          },
          {
            callKey: expect.any(String),
            tool: 'test.send',
            results: 1,
            inputs: 1,
            hasAction: true,
          },
          {
            callKey: expect.any(String),
            tool: 'test.send',
            results: 1,
            inputs: 1,
            hasAction: true,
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
      unknown: row.unknown,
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
