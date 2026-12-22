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

// The host-kill scenario with the host up and every live guest killed at the point. The host stops
// each guest as its request ends, before it stores the answer, so from K4 on no guest lives to kill
// and the guest-kill states of the design's K4 to K8 cannot exist.
test.each([
  {
    row: 'K1, the guest dying as it starts',
    point: 'loop.request.stored',
    arrival: 2,
    cut: 'close_at_start' as const,
    liveGuests: 0,
    errors: ['guest'],
    requests: 4,
    frames: 4,
    isResent: false,
    ends: ['failed:guest uncounted'],
    repeated: 1,
  },
  {
    row: 'K2, the guest killed with its answer held',
    point: 'loop.request.sent',
    arrival: 2,
    cut: 'held' as const,
    liveGuests: 1,
    errors: ['guest'],
    requests: 4,
    frames: 5,
    isResent: true,
    ends: ['failed:guest uncounted'],
    repeated: 1,
  },
  {
    row: 'K4, no guest alive since the host stopped it as the answer ended the request',
    point: 'loop.answer.arrived',
    arrival: 2,
    cut: 'none' as const,
    liveGuests: 0,
    errors: [],
    requests: 3,
    frames: 4,
    isResent: false,
    ends: [],
    repeated: 0,
  },
  {
    row: 'K5, no guest alive since the host stopped it as the answer ended the request',
    point: 'loop.message.stored',
    arrival: 1,
    cut: 'none' as const,
    liveGuests: 0,
    errors: [],
    requests: 3,
    frames: 4,
    isResent: false,
    ends: [],
    repeated: 0,
  },
  {
    row: 'K6, no guest alive while the first clock read runs',
    point: 'time.now.running',
    arrival: 1,
    cut: 'none' as const,
    liveGuests: 0,
    errors: [],
    requests: 3,
    frames: 4,
    isResent: false,
    ends: [],
    repeated: 0,
  },
  {
    row: "K7, no guest alive before the first clock read's result is stored",
    point: 'loop.result.before',
    arrival: 1,
    cut: 'none' as const,
    liveGuests: 0,
    errors: [],
    requests: 3,
    frames: 4,
    isResent: false,
    ends: [],
    repeated: 0,
  },
  {
    row: "K8, no guest alive while the second clock read runs beside the first one's result",
    point: 'time.now.running',
    arrival: 2,
    cut: 'none' as const,
    liveGuests: 0,
    errors: [],
    requests: 3,
    frames: 4,
    isResent: false,
    ends: [],
    repeated: 0,
  },
  {
    row: 'K9, no guest alive once every result is stored',
    point: 'loop.round.settled',
    arrival: 1,
    cut: 'none' as const,
    liveGuests: 0,
    errors: [],
    requests: 3,
    frames: 4,
    isResent: false,
    ends: [],
    repeated: 0,
  },
  {
    row: 'K9b, no guest alive after the step commit',
    point: 'step.commit.after',
    workID: 'conversation',
    arrival: 1,
    cut: 'none' as const,
    liveGuests: 0,
    errors: [],
    requests: 3,
    frames: 4,
    isResent: false,
    ends: [],
    repeated: 0,
  },
])(
  'it ends the turn on the final text, runs each call once, stores each call once and keeps each reply when the test kills every live guest at $row',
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

    const cutAnswer = {
      kind: 'answer' as const,
      when: 'on_release' as const,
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

    const cuts = {
      none: [],
      close_at_start: [{ kind: 'close' as const, at: 'start' as const }],
      held: [cutAnswer],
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

    const nixie = ctx.nixie.harness.start();

    await nixie.ready;

    await ctx.nixie.waitForQueueCheck();
    await ctx.nixie.markKnownPlace('team');

    ctx.nixie.provider.addReplies(
      { kind: 'success', result: { sent: 'the bed notes' } },
      { kind: 'success', result: { sent: 'the harvest summary' } },
    );

    await nixie.request('arm', {
      point: row.point,
      times: row.arrival,
      ...('workID' in row ? { workID: row.workID } : {}),
    });

    await nixie.request('addLoopReplies', {
      replies: [roundAnswer, ...cuts[row.cut], sendAnswer, textAnswer, laterAnswer],
    });

    ignoreRejection(
      nixie.request('sendMessage', { thread: 'conversation', text: 'Send the bed notes.' }),
      'a failed send never starts the turn that the test waits for',
    );

    const released = { count: 0 };

    while (released.count < row.arrival - 1) {
      const arrival = await nixie.waitForArrival(row.point);

      nixie.release(arrival);

      released.count += 1;
    }

    const killed = await nixie.waitForArrival(row.point);
    const readBefore = await nixie.request('readLoopInputs', null);

    const sentBefore = ctx.inputsSchema.parse(readBefore);

    const liveGuests = await nixie.request('killLoopGuests', null);

    nixie.release(killed);

    const turnEnded = await ctx.nixie.advanceUntilRecord(
      10_000,
      6,
      (record) => record.kind === 'model.turn_ended' && record.thread === 'conversation',
    );

    const readAfter = await nixie.request('readLoopInputs', null);

    const sentAfter = ctx.inputsSchema.parse(readAfter).slice(sentBefore.length);

    await nixie.request('forgetNoteBeside', null);

    await ctx.nixie.advanceUntilRecord(
      10_000,
      6,
      (record) => record.kind === 'model.session_invalidated' && record.thread === 'conversation',
    );

    ignoreRejection(
      nixie.request('sendMessage', { thread: 'conversation', text: 'What did you send?' }),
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

    const readLater = await nixie.request('readLoopInputs', null);

    const laterInputs = ctx.inputsSchema.parse(readLater);
    const laterInput = JSON.stringify(laterInputs.at(-1)?.messages ?? []);

    await nixie.kill();

    const allRecords = await ctx.nixie.readRecords();
    const allActions = await ctx.nixie.readActions();

    const records = allRecords.filter((record) => record.thread === 'conversation');
    const actions = allActions.filter((action) => action.taskID === 'conversation');
    const lastSent = sentBefore.at(-1);
    const firstAfter = sentAfter.at(0);
    const sentPrefix = serializeInput(lastSent?.messages ?? []).slice(0, -1);
    const lastInput = JSON.stringify(ctx.inputsSchema.parse(readAfter).at(-1)?.messages ?? []);
    const firstAfterBytes = serializeInput(firstAfter?.messages ?? []);

    expect({
      liveGuests,
      errors: records
        .filter((record) => record.kind === 'task.step_errored')
        .map((record) => record.payload['reason']),
      facts: collectLoopFacts(records, actions),
      frames: laterInputs.length,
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
      liveGuests: row.liveGuests,
      errors: [...row.errors],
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
      unknown: 0,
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
