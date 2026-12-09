import { expect, test } from 'bun:test';
import { startE2ENixie } from '@heynixie/server/test-utils';

async function setupTest() {
  const nixie = await startE2ENixie({ isLoopHarness: true });

  return { nixie };
}

// K1 kills the host before the request is sent, so the step after the restart sends it again and
// the model answers it with the call again. At each later point the stored message holds the call.
test.each([
  { row: 'K1', point: 'loop.request.stored', isCallAnsweredAgain: true, requests: 3 },
  { row: 'K5', point: 'loop.message.stored', isCallAnsweredAgain: false, requests: 2 },
  { row: 'K7', point: 'loop.result.before', isCallAnsweredAgain: false, requests: 2 },
  { row: 'K9', point: 'loop.round.settled', isCallAnsweredAgain: false, requests: 2 },
])(
  'it ends the turn on the final text with the call stored once after a host kill at $row',
  async (row) => {
    const ctx = await setupTest();

    const callAnswer = {
      kind: 'answer' as const,
      answer: {
        type: 'answer' as const,
        stop: 'calls' as const,
        message: {
          role: 'assistant' as const,
          content: [{ type: 'call' as const, id: 'toolu_1', name: 'time_now', input: {} }],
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

    const textAnswer = {
      kind: 'answer' as const,
      answer: {
        type: 'answer' as const,
        stop: 'end' as const,
        message: {
          role: 'assistant' as const,
          content: [{ type: 'text' as const, text: 'It is ten past nine.' }],
          source: { provider: 'anthropic', api: 'anthropic-messages', model: 'claude-test-1' },
        },
        usage: {
          uncachedInputTokens: 400,
          cacheReadTokens: 0,
          cacheWrite5mTokens: 0,
          cacheWrite1hTokens: 0,
          outputTokens: 10,
        },
      },
    };

    const first = ctx.nixie.harness.start();

    await first.ready;

    await ctx.nixie.waitForQueueCheck();
    await first.request('arm', { point: row.point });
    await first.request('addLoopReplies', { replies: [callAnswer] });

    void first.request('sendMessage', { thread: 'conversation', text: 'What time is it?' });

    await first.waitForArrival(row.point);
    await first.kill();

    const second = ctx.nixie.harness.start();

    await second.ready;

    const rerun = row.isCallAnsweredAgain ? [callAnswer, textAnswer] : [textAnswer];

    await second.request('addLoopReplies', { replies: rerun });

    await ctx.nixie.advanceUntilRecord(
      10_000,
      6,
      (record) => record.kind === 'model.turn_ended' && record.thread === 'conversation',
    );

    await second.kill();

    const allRecords = await ctx.nixie.readRecords();

    const records = allRecords.filter((record) => record.thread === 'conversation');
    const messages = records.filter((record) => record.kind === 'model.message');

    expect({
      calls: records.filter((record) => record.kind === 'tool_called').length,
      results: records.filter((record) => record.kind === 'tool_result').length,
      requests: records.filter((record) => record.kind === 'model.request_started').length,
      lastStop: messages.at(-1)?.payload['stop'],
      ended: records
        .filter((record) => record.kind === 'model.turn_ended')
        .map((record) => record.payload['outcome']),
    }).toStrictEqual({
      calls: 1,
      results: 1,
      requests: row.requests,
      lastStop: 'end',
      ended: ['finished'],
    });
  },
);
