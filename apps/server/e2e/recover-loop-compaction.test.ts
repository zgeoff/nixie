import { expect, test } from 'bun:test';
import {
  modelMessageCodec,
  modelRequestEndedCodec,
  modelSessionSummarizedCodec,
  modelTurnEndedCodec,
} from '@heynixie/models';
import { startE2ENixie } from '@heynixie/server/test-utils';

async function setupTest() {
  const nixie = await startE2ENixie({
    isLoopGuestScripted: true,
    conversationContextTokens: 100_000,
  });

  const source = { provider: 'anthropic', api: 'anthropic-messages', model: 'claude-test-1' };

  const buildAnswer = (text: string, uncachedInputTokens: number) => ({
    kind: 'answer' as const,
    answer: {
      type: 'answer' as const,
      stop: 'end' as const,
      message: { role: 'assistant' as const, content: [{ type: 'text' as const, text }], source },
      usage: {
        uncachedInputTokens,
        cacheReadTokens: 0,
        cacheWrite5mTokens: 0,
        cacheWrite1hTokens: 0,
        outputTokens: 20,
      },
    },
  });

  // a first answer past the threshold of the 100,000-token window, an overflow, a summary, a
  // summary the guest holds until the test releases it, and the final answer of a turn
  const replies = {
    large: buildAnswer('Bed 3 holds kale.', 90_000),
    overflow: {
      kind: 'answer' as const,
      answer: {
        type: 'failed' as const,
        error: 'overflow' as const,
        detail: 'the input passed the window',
      },
    },
    summary: buildAnswer('You asked what grows in bed 3, and it holds kale.', 4000),
    heldSummary: {
      ...buildAnswer('You asked what grows in bed 3, and it holds kale.', 4000),
      when: 'on_release' as const,
    },
    final: buildAnswer('Bed 4 holds leeks.', 600),
  };

  return { nixie, replies };
}

// The kill lands in the compaction at the start of the second turn, which the first turn's context
// put past the threshold.
test.each([
  {
    row: 'C1, before the request',
    point: 'loop.compaction.before',
    first: ['large'],
    second: ['summary', 'final'],
  },
  {
    row: 'C2, the request in flight with its answer held',
    point: 'loop.compaction.sent',
    first: ['large', 'heldSummary'],
    second: ['summary', 'final'],
  },
  {
    row: 'C3, the answer arrived and not stored',
    point: 'loop.compaction.arrived',
    first: ['large', 'summary'],
    second: ['summary', 'final'],
  },
  {
    row: 'C4, the records stored with the keys before them held',
    point: 'loop.compaction.stored',
    first: ['large', 'summary'],
    second: ['final'],
  },
  {
    row: 'C5, the records stored with the keys before them removed',
    point: 'loop.compaction.keys_removed',
    first: ['large', 'summary'],
    second: ['final'],
  },
] as const)(
  'it stores the threshold compaction whole, ends the turn on one answer, keeps no key before the new transcript and counts each request once after a host kill at $row',
  async (row) => {
    const ctx = await setupTest();

    const first = ctx.nixie.harness.start();

    await first.ready;

    await first.request('addLoopReplies', { replies: row.first.map((name) => ctx.replies[name]) });

    void first.request('sendMessage', { thread: 'conversation', text: 'What grows in bed 3?' });

    const firstEnd = await ctx.nixie.waitForRecord(
      (record) => record.kind === 'model.turn_ended' && record.thread === 'conversation',
    );

    await first.request('arm', { point: row.point, times: 1 });

    void first.request('sendMessage', { thread: 'conversation', text: 'And bed 4?' });

    await first.waitForArrival(row.point);
    await first.kill();

    const second = ctx.nixie.harness.start();

    await second.ready;

    await second.request('addLoopReplies', {
      replies: row.second.map((name) => ctx.replies[name]),
    });

    await ctx.nixie.advanceUntilRecord(
      10_000,
      6,
      (record) =>
        record.kind === 'model.turn_ended' &&
        record.thread === 'conversation' &&
        record.sequence > firstEnd.sequence,
    );

    await second.kill();

    const exit = await second.waitForExit();

    const records = exit.records.filter((record) => record.thread === 'conversation');
    const summaries = records.filter((record) => record.kind === 'model.session_summarized');
    const openings = records.filter((record) => record.kind === 'model.transcript_opened');
    const newest = openings.at(-1)?.sequence ?? 0;

    const compactions = new Set(
      records
        .filter(
          (record) =>
            record.kind === 'model.request_started' && record.payload['purpose'] === 'compaction',
        )
        .map((record) => record.sequence),
    );

    const messages = records
      .filter((record) => record.kind === 'model.message')
      .map((record) => modelMessageCodec.decode(record.payload));

    const ends = records
      .filter((record) => record.kind === 'model.request_ended')
      .map((record) => modelRequestEndedCodec.decode(record.payload));

    const turnEnds = records
      .filter((record) => record.kind === 'model.turn_ended')
      .map((record) => modelTurnEndedCodec.decode(record.payload));

    expect({
      compactionMessages: messages.filter((message) => compactions.has(message.request)).length,
      summaries: summaries.map((record) => record.payload['trigger']),
      compactionOpenings: openings
        .filter((record) => record.payload['reason'] === 'compaction')
        .map((record) => record.payload['summary']),
      turnEnds: turnEnds.map((payload) => payload.outcome),
      replies: records.filter((record) => record.kind === 'model.reply').length,
      keptBeforeOpening: records.filter(
        (record) =>
          record.sequence < newest &&
          ['model.transcript_opened', 'model.input_added', 'model.message'].includes(record.kind) &&
          record.erasable.status === 'readable',
      ).length,
      countedInputTokens:
        turnEnds.reduce((total, payload) => total + payload.inputTokens, 0) +
        summaries.reduce(
          (total, record) =>
            total + (modelSessionSummarizedCodec.decode(record.payload).usage?.inputTokens ?? 0),
          0,
        ),
      countedMicros: Math.round(
        (turnEnds.reduce((total, payload) => total + (payload.dollars ?? 0), 0) +
          summaries.reduce(
            (total, record) =>
              total + (modelSessionSummarizedCodec.decode(record.payload).dollars ?? 0),
            0,
          )) *
          1e6,
      ),
    }).toStrictEqual({
      compactionMessages: 1,
      summaries: ['threshold'],
      compactionOpenings: summaries.map((record) => record.sequence),
      turnEnds: ['finished', 'finished'],
      replies: 2,
      keptBeforeOpening: 0,
      countedInputTokens: [...messages, ...ends].reduce(
        (total, payload) => total + (payload.usage?.uncachedInputTokens ?? 0),
        0,
      ),

      // the scripted profile's prices: 1 micro-dollar per input token and 4 per output token
      countedMicros: [...messages, ...ends].reduce(
        (total, payload) =>
          total +
          (payload.usage?.uncachedInputTokens ?? 0) +
          (payload.usage?.outputTokens ?? 0) * 4,
        0,
      ),
    });
  },
);

// The kill lands in the compaction that the overflow of the turn's first request asks for.
test.each([
  {
    row: 'C1, before the request',
    point: 'loop.compaction.before',
    first: ['overflow'],
    second: ['summary', 'final'],
  },
  {
    row: 'C2, the request in flight with its answer held',
    point: 'loop.compaction.sent',
    first: ['overflow', 'heldSummary'],
    second: ['summary', 'final'],
  },
  {
    row: 'C3, the answer arrived and not stored',
    point: 'loop.compaction.arrived',
    first: ['overflow', 'summary'],
    second: ['summary', 'final'],
  },
  {
    row: 'C4, the records stored with the keys before them held',
    point: 'loop.compaction.stored',
    first: ['overflow', 'summary'],
    second: ['final'],
  },
  {
    row: 'C5, the records stored with the keys before them removed',
    point: 'loop.compaction.keys_removed',
    first: ['overflow', 'summary'],
    second: ['final'],
  },
] as const)(
  'it stores the overflow compaction whole, never sends the overflowed input again, ends the turn on one answer and counts each request once after a host kill at $row',
  async (row) => {
    const ctx = await setupTest();

    const first = ctx.nixie.harness.start();

    await first.ready;

    await first.request('addLoopReplies', { replies: row.first.map((name) => ctx.replies[name]) });
    await first.request('arm', { point: row.point, times: 1 });

    void first.request('sendMessage', { thread: 'conversation', text: 'What grows in bed 3?' });

    await first.waitForArrival(row.point);
    await first.kill();

    const second = ctx.nixie.harness.start();

    await second.ready;

    await second.request('addLoopReplies', {
      replies: row.second.map((name) => ctx.replies[name]),
    });

    await ctx.nixie.advanceUntilRecord(
      10_000,
      6,
      (record) => record.kind === 'model.turn_ended' && record.thread === 'conversation',
    );

    await second.kill();

    const exit = await second.waitForExit();

    const records = exit.records.filter((record) => record.thread === 'conversation');
    const summaries = records.filter((record) => record.kind === 'model.session_summarized');
    const openings = records.filter((record) => record.kind === 'model.transcript_opened');
    const newest = openings.at(-1)?.sequence ?? 0;
    const starts = records.filter((record) => record.kind === 'model.request_started');

    const compactions = new Set(
      starts
        .filter((record) => record.payload['purpose'] === 'compaction')
        .map((record) => record.sequence),
    );

    const messages = records
      .filter((record) => record.kind === 'model.message')
      .map((record) => modelMessageCodec.decode(record.payload));

    const ends = records
      .filter((record) => record.kind === 'model.request_ended')
      .map((record) => modelRequestEndedCodec.decode(record.payload));

    const overflowed = new Set(
      ends.filter((payload) => payload.error === 'overflow').map((payload) => payload.request),
    );

    const overflowedHashes = new Set(
      starts
        .filter((record) => overflowed.has(record.sequence))
        .map((record) => record.payload['inputHash']),
    );

    const turnEnds = records
      .filter((record) => record.kind === 'model.turn_ended')
      .map((record) => modelTurnEndedCodec.decode(record.payload));

    expect({
      overflowed: overflowed.size,
      resent: starts.filter(
        (record) =>
          !overflowed.has(record.sequence) && overflowedHashes.has(record.payload['inputHash']),
      ).length,
      compactionMessages: messages.filter((message) => compactions.has(message.request)).length,
      summaries: summaries.map((record) => record.payload['trigger']),
      compactionOpenings: openings
        .filter((record) => record.payload['reason'] === 'compaction')
        .map((record) => record.payload['summary']),
      turnEnds: turnEnds.map((payload) => payload.outcome),
      replies: records.filter((record) => record.kind === 'model.reply').length,
      keptBeforeOpening: records.filter(
        (record) =>
          record.sequence < newest &&
          ['model.transcript_opened', 'model.input_added', 'model.message'].includes(record.kind) &&
          record.erasable.status === 'readable',
      ).length,
      countedInputTokens:
        turnEnds.reduce((total, payload) => total + payload.inputTokens, 0) +
        summaries.reduce(
          (total, record) =>
            total + (modelSessionSummarizedCodec.decode(record.payload).usage?.inputTokens ?? 0),
          0,
        ),
      countedMicros: Math.round(
        (turnEnds.reduce((total, payload) => total + (payload.dollars ?? 0), 0) +
          summaries.reduce(
            (total, record) =>
              total + (modelSessionSummarizedCodec.decode(record.payload).dollars ?? 0),
            0,
          )) *
          1e6,
      ),
    }).toStrictEqual({
      overflowed: 1,
      resent: 0,
      compactionMessages: 1,
      summaries: ['overflow'],
      compactionOpenings: summaries.map((record) => record.sequence),
      turnEnds: ['finished'],
      replies: 1,
      keptBeforeOpening: 0,
      countedInputTokens: [...messages, ...ends].reduce(
        (total, payload) => total + (payload.usage?.uncachedInputTokens ?? 0),
        0,
      ),

      // the scripted profile's prices: 1 micro-dollar per input token and 4 per output token
      countedMicros: [...messages, ...ends].reduce(
        (total, payload) =>
          total +
          (payload.usage?.uncachedInputTokens ?? 0) +
          (payload.usage?.outputTokens ?? 0) * 4,
        0,
      ),
    });
  },
);

// The guest is alive only while its request is in flight, so C2 is the one point with a guest to
// kill. A threshold compaction whose guest died fails, and the turn goes on with no summary.
test('it stores no compaction and ends the turn on one answer when the test kills the guest of a threshold compaction in flight', async () => {
  const ctx = await setupTest();

  const nixie = ctx.nixie.harness.start();

  await nixie.ready;

  await nixie.request('addLoopReplies', {
    replies: [ctx.replies.large, ctx.replies.heldSummary, ctx.replies.final],
  });

  void nixie.request('sendMessage', { thread: 'conversation', text: 'What grows in bed 3?' });

  const firstEnd = await ctx.nixie.waitForRecord(
    (record) => record.kind === 'model.turn_ended' && record.thread === 'conversation',
  );

  await nixie.request('arm', { point: 'loop.compaction.sent', times: 1 });

  void nixie.request('sendMessage', { thread: 'conversation', text: 'And bed 4?' });

  const killed = await nixie.waitForArrival('loop.compaction.sent');
  const liveGuests = await nixie.request('killLoopGuests', null);

  nixie.release(killed);

  await ctx.nixie.advanceUntilRecord(
    10_000,
    6,
    (record) =>
      record.kind === 'model.turn_ended' &&
      record.thread === 'conversation' &&
      record.sequence > firstEnd.sequence,
  );

  await nixie.kill();

  const exit = await nixie.waitForExit();

  const records = exit.records.filter((record) => record.thread === 'conversation');

  expect({
    liveGuests,
    kinds: records
      .filter((record) =>
        [
          'model.session_summarized',
          'model.compaction_failed',
          'model.request_ended',
          'model.turn_ended',
        ].includes(record.kind),
      )
      .map((record) => [
        record.kind,
        record.payload['outcome'] ?? record.payload['trigger'] ?? null,
      ]),
  }).toStrictEqual({
    liveGuests: 1,
    kinds: [
      ['model.turn_ended', 'finished'],
      ['model.request_ended', 'failed'],
      ['model.compaction_failed', 'threshold'],
      ['model.turn_ended', 'finished'],
    ],
  });
});

test('it stores one whole compaction and ends the turn on one answer when the test kills the guest of an overflow compaction in flight', async () => {
  const ctx = await setupTest();

  const nixie = ctx.nixie.harness.start();

  await nixie.ready;

  await nixie.request('addLoopReplies', {
    replies: [
      ctx.replies.overflow,
      ctx.replies.heldSummary,
      ctx.replies.summary,
      ctx.replies.final,
    ],
  });

  await nixie.request('arm', { point: 'loop.compaction.sent', times: 1 });

  void nixie.request('sendMessage', { thread: 'conversation', text: 'What grows in bed 3?' });

  const killed = await nixie.waitForArrival('loop.compaction.sent');
  const liveGuests = await nixie.request('killLoopGuests', null);

  nixie.release(killed);

  await ctx.nixie.advanceUntilRecord(
    10_000,
    6,
    (record) => record.kind === 'model.turn_ended' && record.thread === 'conversation',
  );

  await nixie.kill();

  const exit = await nixie.waitForExit();

  const records = exit.records.filter((record) => record.thread === 'conversation');
  const summary = records.find((record) => record.kind === 'model.session_summarized');

  expect({
    liveGuests,
    kinds: records
      .filter((record) =>
        [
          'model.session_summarized',
          'model.compaction_failed',
          'model.transcript_opened',
          'model.turn_ended',
        ].includes(record.kind),
      )
      .map((record) => [
        record.kind,
        record.payload['reason'] ?? record.payload['outcome'] ?? record.payload['trigger'] ?? null,
      ]),
    openingSummary: records.findLast((record) => record.kind === 'model.transcript_opened')
      ?.payload['summary'],
  }).toStrictEqual({
    liveGuests: 1,
    kinds: [
      ['model.transcript_opened', 'first'],
      ['model.compaction_failed', 'overflow'],
      ['model.session_summarized', 'overflow'],
      ['model.transcript_opened', 'compaction'],
      ['model.turn_ended', 'finished'],
    ],
    openingSummary: summary?.sequence,
  });
});
