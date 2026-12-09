import { expect, test } from 'bun:test';
import { startE2ENixie } from '@heynixie/server/test-utils';
import { z } from 'zod';

async function setupTest() {
  const nixie = await startE2ENixie({ isLoopHarness: true });

  const messagesSchema = z.array(z.unknown());

  return { nixie, inputsSchema: z.array(z.object({ messages: messagesSchema })) };
}

// 2 clock reads, safe to repeat, beside a queued send that is not, then a send alone, then text.
// A kill at K1 comes before the first request leaves, so the model answers it again. `arrival` is
// the arrival at the point the kill lands on: the first clock read or the first send, at K7.
test.each([
  {
    row: 'K1',
    point: 'loop.request.stored',
    arrival: 1,
    roundsAnsweredAgain: 1,
    requests: 4,
    unknown: 0,
  },
  {
    row: 'K5',
    point: 'loop.message.stored',
    arrival: 1,
    roundsAnsweredAgain: 0,
    requests: 3,
    unknown: 0,
  },
  {
    row: 'K7 at a direct call',
    point: 'loop.result.before',
    arrival: 1,
    roundsAnsweredAgain: 0,
    requests: 3,
    unknown: 1,
  },
  {
    row: 'K7 at a queued call',
    point: 'loop.result.before',
    arrival: 3,
    roundsAnsweredAgain: 0,
    requests: 3,
    unknown: 0,
  },
  {
    row: 'K9',
    point: 'loop.round.settled',
    arrival: 1,
    roundsAnsweredAgain: 0,
    requests: 3,
    unknown: 0,
  },
])(
  'it ends the turn on the final text, runs each send once and stores each call once after a host kill at $row',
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

    const first = ctx.nixie.harness.start();

    await first.ready;

    await ctx.nixie.waitForQueueCheck();
    await ctx.nixie.markKnownPlace('team');

    ctx.nixie.provider.addReplies(
      { kind: 'success', result: { sent: 'the bed notes' } },
      { kind: 'success', result: { sent: 'the harvest summary' } },
    );

    await first.request('arm', { point: row.point, times: row.arrival });
    await first.request('addLoopReplies', { replies: [roundAnswer, sendAnswer, textAnswer] });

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

    const repeated = Array.from({ length: row.roundsAnsweredAgain }, () => roundAnswer);

    await second.request('addLoopReplies', { replies: [...repeated, sendAnswer, textAnswer] });

    await ctx.nixie.advanceUntilRecord(
      10_000,
      6,
      (record) => record.kind === 'model.turn_ended' && record.thread === 'conversation',
    );

    const readAfter = await second.request('readLoopInputs', null);

    const sentAfter = ctx.inputsSchema.parse(readAfter);

    await second.kill();

    const allRecords = await ctx.nixie.readRecords();

    const records = allRecords.filter((record) => record.thread === 'conversation');
    const called = records.filter((record) => record.kind === 'tool_called');
    const callKeys = called.map((record) => String(record.payload['callKey']));

    const sendCalls = new Set(
      called
        .filter((record) => record.payload['tool'] === 'test.send')
        .map((record) => record.payload['callID']),
    );

    const lastSent = sentBefore.at(-1)?.messages ?? [];
    const firstAfter = sentAfter.at(0)?.messages ?? [];
    const lastInput = JSON.stringify(sentAfter.at(-1)?.messages ?? []);

    expect({
      ended: records
        .filter((record) => record.kind === 'model.turn_ended')
        .map((record) => record.payload['outcome']),
      sends: ctx.nixie.provider.calls.map((call) => call.body),
      calls: callKeys.length,
      callKeys: new Set(callKeys).size,
      results: records.filter((record) => record.kind === 'tool_result').length,
      sendResultsWithAction: records
        .filter(
          (record) => record.kind === 'tool_result' && sendCalls.has(record.payload['callID']),
        )
        .map((record) => typeof record.payload['actionID'] === 'string'),
      unknown: lastInput.split('nixie does not know whether it ran').length - 1,
      requests: records.filter((record) => record.kind === 'model.request_started').length,
      keptReplies: records.filter(
        (record) => record.kind === 'model.reply' && record.payload['isKept'] === true,
      ).length,
      voids: records.filter((record) => record.kind === 'model.reply_voided').length,
      resumedPrefix: firstAfter.slice(0, lastSent.length),
    }).toStrictEqual({
      ended: ['finished'],
      sends: [
        { to: 'team', body: 'The bed notes.' },
        { to: 'team', body: 'The harvest summary.' },
      ],
      calls: 4,
      callKeys: 4,
      results: 4,
      sendResultsWithAction: [true, true],
      unknown: row.unknown,
      requests: row.requests,
      keptReplies: 2,
      voids: 0,
      resumedPrefix: lastSent,
    });
  },
);
