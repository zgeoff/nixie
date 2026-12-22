import { expect, test } from 'bun:test';
import { startE2ENixie } from '@heynixie/server/test-utils';
import { ignoreRejection } from '@zgeoff/std';
import { z } from 'zod';

async function setupTest() {
  const nixie = await startE2ENixie({ isLoopGuestScripted: true, isLoopToolSearch: true });

  const toolSchema = z.object({ name: z.string(), isDeferred: z.literal(true).optional() });
  const loadsSchema = z.array(z.string()).optional();
  const messageSchema = z.object({ role: z.string(), loads: loadsSchema }).loose();
  const inputSchema = z.object({ tools: z.array(toolSchema), messages: z.array(messageSchema) });

  return { nixie, inputsSchema: z.array(inputSchema) };
}

test("it keeps a search's loads, runs the search once and the loaded send once after a host kill between the search's result and the next request", async () => {
  const ctx = await setupTest();

  const usage = {
    uncachedInputTokens: 300,
    cacheReadTokens: 0,
    cacheWrite5mTokens: 0,
    cacheWrite1hTokens: 0,
    outputTokens: 20,
  };

  const source = { provider: 'anthropic', api: 'anthropic-messages', model: 'claude-test-1' };

  const searchAnswer = {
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
            name: 'mcp__nixie__tool_search',
            input: { query: 'test send', limit: 3 },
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
            name: 'mcp__nixie__test_send',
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
        content: [{ type: 'text' as const, text: 'The bed notes are queued.' }],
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

  await first.request('arm', { point: 'loop.result.stored', times: 1 });
  await first.request('addLoopReplies', { replies: [searchAnswer] });

  ignoreRejection(
    first.request('sendMessage', { thread: 'conversation', text: 'Send the bed notes.' }),
    'the test kills nixie, which can end the request with no answer',
  );

  await first.waitForArrival('loop.result.stored');
  await first.kill();

  const second = ctx.nixie.harness.start();

  await second.ready;

  await second.request('addLoopReplies', { replies: [sendAnswer, textAnswer] });

  await ctx.nixie.advanceUntilRecord(
    10_000,
    6,
    (record) => record.kind === 'model.turn_ended' && record.thread === 'conversation',
  );

  const read = await second.request('readLoopInputs', null);

  const sent = ctx.inputsSchema.parse(read);

  await second.kill();

  const allRecords = await ctx.nixie.readRecords();

  const records = allRecords.filter((record) => record.thread === 'conversation');
  const resumed = sent.at(0);
  const tools = resumed?.tools ?? [];

  expect({
    searches: records.filter(
      (record) => record.kind === 'tool_called' && record.payload['tool'] === 'tool.search',
    ).length,
    sends: ctx.nixie.provider.calls.map((call) => call.body),
    isSendDeferred: tools.some(
      (tool) => tool.name === 'mcp__nixie__test_send' && tool.isDeferred === true,
    ),
    lastTool: tools.at(-1)?.name,
    loads: resumed?.messages.flatMap((message) => message.loads ?? []),
    ended: records
      .filter((record) => record.kind === 'model.turn_ended')
      .map((record) => record.payload['outcome']),
  }).toStrictEqual({
    searches: 1,
    sends: [{ to: 'team', body: 'The bed notes.' }],
    isSendDeferred: true,
    lastTool: 'mcp__nixie__tool_search',
    loads: [
      'mcp__nixie__test_send',
      'mcp__nixie__test_send_keyed',
      'mcp__nixie__test_send_checked',
    ],
    ended: ['finished'],
  });
});

test("it runs the search once and loads nothing after a host kill between the search's call and its result, so the send is refused", async () => {
  const ctx = await setupTest();

  const usage = {
    uncachedInputTokens: 300,
    cacheReadTokens: 0,
    cacheWrite5mTokens: 0,
    cacheWrite1hTokens: 0,
    outputTokens: 20,
  };

  const source = { provider: 'anthropic', api: 'anthropic-messages', model: 'claude-test-1' };

  const searchAnswer = {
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
            name: 'mcp__nixie__tool_search',
            input: { query: 'test send', limit: 3 },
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
            name: 'mcp__nixie__test_send',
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
        content: [{ type: 'text' as const, text: 'I will search again.' }],
        source,
      },
      usage,
    },
  };

  const first = ctx.nixie.harness.start();

  await first.ready;

  await ctx.nixie.waitForQueueCheck();
  await ctx.nixie.markKnownPlace('team');
  await first.request('arm', { point: 'loop.result.before', times: 1 });
  await first.request('addLoopReplies', { replies: [searchAnswer] });

  ignoreRejection(
    first.request('sendMessage', { thread: 'conversation', text: 'Send the bed notes.' }),
    'the test kills nixie, which can end the request with no answer',
  );

  await first.waitForArrival('loop.result.before');
  await first.kill();

  const second = ctx.nixie.harness.start();

  await second.ready;

  await second.request('addLoopReplies', { replies: [sendAnswer, textAnswer] });

  await ctx.nixie.advanceUntilRecord(
    10_000,
    6,
    (record) => record.kind === 'model.turn_ended' && record.thread === 'conversation',
  );

  const read = await second.request('readLoopInputs', null);

  const sent = ctx.inputsSchema.parse(read);

  await second.kill();

  const allRecords = await ctx.nixie.readRecords();

  const records = allRecords.filter((record) => record.thread === 'conversation');
  const lastInput = JSON.stringify(sent.at(-1)?.messages ?? []);

  expect({
    searches: records.filter(
      (record) => record.kind === 'tool_called' && record.payload['tool'] === 'tool.search',
    ).length,
    sends: ctx.nixie.provider.calls.length,
    loads: sent.flatMap((input) => input.messages.flatMap((message) => message.loads ?? [])),
    unknown: lastInput.includes('nixie does not know whether it ran'),
    refused: lastInput.includes('is a deferred tool that no search has loaded'),
    ended: records
      .filter((record) => record.kind === 'model.turn_ended')
      .map((record) => record.payload['outcome']),
  }).toStrictEqual({
    searches: 1,
    sends: 0,
    loads: [],
    unknown: true,
    refused: true,
    ended: ['finished'],
  });
});
