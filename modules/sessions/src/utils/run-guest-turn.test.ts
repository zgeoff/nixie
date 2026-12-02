import { expect, mock, test } from 'bun:test';
import { once } from 'node:events';
import { bindHarness } from '@heynixie/models';
import { buildMockCodexProfile, buildMockModelProfile } from '@heynixie/models/test-utils';
import { buildMockSandboxSpec, buildStubSandboxes } from '@heynixie/sandbox/test-utils';
import { waitForCondition } from '@heynixie/testing';
import { harnessCapabilities } from '@heynixie/wire/guest';
import { buildMockTurnFrame } from '@heynixie/wire/test-utils';
import invariant from 'tiny-invariant';
import type { LiveInboxMessage } from '../types';
import { runGuestTurn } from './run-guest-turn';

function setupTest() {
  return {
    stub: buildStubSandboxes(),
    harness: bindHarness(buildMockModelProfile()),
    ended: {
      type: 'ended' as const,
      boundary: {
        harness: 'agent-sdk' as const,
        sessionID: '5d2b1e0c-7f3a-4e8b-9c6d-2a1b3c4d5e6f',
        messageID: '0b4f4c8e-3d0a-4c39-9a51-6f1f1f2b8c01',
      },
      outcome: 'finished' as const,
      stopReason: 'end_turn',
      turns: 1,
      usage: { inputTokens: 10, outputTokens: 5, cacheReadTokens: 0, cacheWriteTokens: 0 },
    },
  };
}

test('it collects the frames the guest sent for the turn', async () => {
  const ctx = setupTest();

  const sandbox = await ctx.stub.adapter.create(buildMockSandboxSpec({ kind: 'conversation' }));

  const turn = await runGuestTurn({
    harness: ctx.harness,
    sandbox,
    command: { argv: ['guest'], env: {} },
    turn: buildMockTurnFrame({
      input: [{ uuid: '6e697869-0000-8000-8000-000000000002', text: 'Hi.' }],
    }),
    messages: [],
    signal: new AbortController().signal,
  });

  expect(turn).toStrictEqual({
    assistants: [
      { type: 'assistant', messageID: expect.toBeString(), text: 'Hello.', toolUses: [] },
    ],
    read: ['6e697869-0000-8000-8000-000000000002'],
    ended: [expect.objectContaining({ type: 'ended', outcome: 'finished' })],
    failure: null,
    written: [],
    settledWritten: 0,
  });
});

test.each([
  ['900000 milliseconds', 900_000],
  ['null', null],
])('it sends the guest a tool call wait of %s unchanged', async (_case, toolCallWaitMs) => {
  const ctx = setupTest();

  const sandbox = await ctx.stub.adapter.create(buildMockSandboxSpec({ kind: 'conversation' }));

  await runGuestTurn({
    harness: ctx.harness,
    sandbox,
    command: { argv: ['guest'], env: {} },
    turn: buildMockTurnFrame({ limits: { toolCallWaitMs } }),
    messages: [],
    signal: new AbortController().signal,
  });

  expect(ctx.stub.turns[0]?.limits).toStrictEqual({ modelCalls: null, toolCallWaitMs });
});

test("it hands the tool uses and compactions the guest reports to the turn's place, apart from the turn's frames", async () => {
  const ctx = setupTest();

  const sandbox = await ctx.stub.adapter.create(buildMockSandboxSpec({ kind: 'conversation' }));

  ctx.stub.setGuestScript(() =>
    Promise.resolve([
      { type: 'tool_use', responseID: 'msg_01', toolUseID: 'toolu_a' },
      { type: 'tool_use', responseID: 'msg_01', toolUseID: 'toolu_b' },
      { type: 'context_reset' },
      { type: 'tool_use', responseID: 'msg_02', toolUseID: 'toolu_c' },
      ctx.ended,
    ]),
  );

  const noted: unknown[] = [];

  const turn = await runGuestTurn({
    harness: ctx.harness,
    sandbox,
    command: { argv: ['guest'], env: {} },
    turn: buildMockTurnFrame({
      input: [{ uuid: '6e697869-0000-8000-8000-000000000002', text: 'Hi.' }],
    }),
    messages: [],
    signal: new AbortController().signal,
    place: {
      noteToolUse: (use) => {
        noted.push(use);
      },
      noteContextReset: () => {
        noted.push('reset');
      },
    },
  });

  expect(noted).toStrictEqual([
    { responseID: 'msg_01', toolUseID: 'toolu_a' },
    { responseID: 'msg_01', toolUseID: 'toolu_b' },
    'reset',
    { responseID: 'msg_02', toolUseID: 'toolu_c' },
  ]);

  expect(turn).toStrictEqual({
    assistants: [],
    read: [],
    ended: [ctx.ended],
    failure: null,
    written: [],
    settledWritten: 0,
  });
});

test('it drops the reads and replies a guest sent after its last result when it dies before the next', async () => {
  const ctx = setupTest();

  const sandbox = await ctx.stub.adapter.create(buildMockSandboxSpec({ kind: 'conversation' }));

  const replyID = '0b4f4c8e-3d0a-4c39-9a51-6f1f1f2b8c01';

  ctx.stub.setGuestScript(() => [
    { type: 'read', uuids: ['6e697869-0000-8000-8000-000000000002'] },
    { type: 'assistant', messageID: replyID, text: 'Hello.', toolUses: [] },
    {
      type: 'ended',
      boundary: {
        harness: 'agent-sdk',
        sessionID: '5d2b1e0c-7f3a-4e8b-9c6d-2a1b3c4d5e6f',
        messageID: replyID,
      },
      outcome: 'finished',
      stopReason: 'end_turn',
      turns: 1,
      usage: { inputTokens: 10, outputTokens: 5, cacheReadTokens: 0, cacheWriteTokens: 0 },
    },
    { type: 'read', uuids: ['6e697869-0000-8000-8000-000000000003'] },
    { type: 'assistant', messageID: crypto.randomUUID(), text: 'And eggs.', toolUses: [] },
  ]);

  const turn = await runGuestTurn({
    harness: ctx.harness,
    sandbox,
    command: { argv: ['guest'], env: {} },
    turn: buildMockTurnFrame({
      input: [{ uuid: '6e697869-0000-8000-8000-000000000002', text: 'Hi.' }],
    }),
    messages: [],
    signal: new AbortController().signal,
  });

  expect(turn).toStrictEqual({
    assistants: [{ type: 'assistant', messageID: replyID, text: 'Hello.', toolUses: [] }],
    read: ['6e697869-0000-8000-8000-000000000002'],
    ended: [expect.objectContaining({ type: 'ended', turns: 1 })],
    failure: null,
    written: [],
    settledWritten: 0,
  });
});

test('it keeps every reply of a turn that failed after its last result', async () => {
  const ctx = setupTest();

  const sandbox = await ctx.stub.adapter.create(buildMockSandboxSpec({ kind: 'conversation' }));

  ctx.stub.setGuestScript(() => [
    { type: 'read', uuids: ['6e697869-0000-8000-8000-000000000002'] },
    {
      type: 'assistant',
      messageID: '0b4f4c8e-3d0a-4c39-9a51-6f1f1f2b8c01',
      text: 'Let me check the calendar.',
      toolUses: [],
    },
    {
      type: 'failed',
      reason: 'model_api',
      error: 'quota',
      detail: 'API Error: Request rejected (429) · Weekly allowance used up',
    },
  ]);

  const turn = await runGuestTurn({
    harness: ctx.harness,
    sandbox,
    command: { argv: ['guest'], env: {} },
    turn: buildMockTurnFrame({
      input: [{ uuid: '6e697869-0000-8000-8000-000000000002', text: 'Hi.' }],
    }),
    messages: [],
    signal: new AbortController().signal,
  });

  expect(turn).toStrictEqual({
    assistants: [
      {
        type: 'assistant',
        messageID: '0b4f4c8e-3d0a-4c39-9a51-6f1f1f2b8c01',
        text: 'Let me check the calendar.',
        toolUses: [],
      },
    ],
    read: [],
    ended: [],
    failure: {
      type: 'failed',
      reason: 'model_api',
      error: 'quota',
      detail: 'API Error: Request rejected (429) · Weekly allowance used up',
    },
    written: [],
    settledWritten: 0,
  });
});

test('it reports the mark it read at the last result, before a guest that died sent more', async () => {
  const ctx = setupTest();

  const sandbox = await ctx.stub.adapter.create(buildMockSandboxSpec({ kind: 'conversation' }));

  const replyID = '0b4f4c8e-3d0a-4c39-9a51-6f1f1f2b8c01';
  const readRecallMark = mock(() => Promise.resolve(0)).mockResolvedValueOnce(42);

  ctx.stub.setGuestScript(() => [
    { type: 'assistant', messageID: replyID, text: 'Hello.', toolUses: [] },
    {
      type: 'ended',
      boundary: {
        harness: 'agent-sdk',
        sessionID: '5d2b1e0c-7f3a-4e8b-9c6d-2a1b3c4d5e6f',
        messageID: replyID,
      },
      outcome: 'finished',
      stopReason: 'end_turn',
      turns: 1,
      usage: { inputTokens: 10, outputTokens: 5, cacheReadTokens: 0, cacheWriteTokens: 0 },
    },
    { type: 'assistant', messageID: crypto.randomUUID(), text: 'And eggs.', toolUses: [] },
  ]);

  const turn = await runGuestTurn({
    harness: ctx.harness,
    sandbox,
    command: { argv: ['guest'], env: {} },
    turn: buildMockTurnFrame(),
    messages: [],
    signal: new AbortController().signal,
    readRecallMark,
  });

  expect(turn.endedMark).toBe(42);
  expect(readRecallMark).toHaveBeenCalledOnce();
});

test('it passes each live message into the running turn', async () => {
  const ctx = setupTest();

  const sandbox = await ctx.stub.adapter.create(buildMockSandboxSpec({ kind: 'conversation' }));

  const live: LiveInboxMessage[] = [
    { message: { uuid: '6e697869-0000-8000-8000-000000000003', text: 'And?' }, cutsCall: false },
  ];

  ctx.stub.setGuestScript(async (_turn, guest) => {
    const message = await guest.waitForMessage();

    return [{ type: 'failed', reason: 'error', detail: message.text }];
  });

  const turn = await runGuestTurn({
    harness: ctx.harness,
    sandbox,
    command: { argv: ['guest'], env: {} },
    turn: buildMockTurnFrame({
      input: [{ uuid: '6e697869-0000-8000-8000-000000000002', text: 'Hi.' }],
    }),
    messages: live,
    signal: new AbortController().signal,
  });

  expect(turn.failure).toStrictEqual({ type: 'failed', reason: 'error', detail: 'And?' });
});

test('it sends the guest an interrupt frame when the interrupt signal aborts', async () => {
  const ctx = setupTest();

  const sandbox = await ctx.stub.adapter.create(buildMockSandboxSpec({ kind: 'conversation' }));

  const interrupt = new AbortController();

  ctx.stub.setGuestScript(async (_turn, guest) => {
    invariant(guest.interrupt);

    interrupt.abort();

    await once(guest.interrupt, 'abort');

    return [{ type: 'failed', reason: 'error', detail: 'interrupted' }];
  });

  const turn = await runGuestTurn({
    harness: ctx.harness,
    sandbox,
    command: { argv: ['guest'], env: {} },
    turn: buildMockTurnFrame({
      input: [{ uuid: '6e697869-0000-8000-8000-000000000002', text: 'Hi.' }],
    }),
    messages: [],
    signal: new AbortController().signal,
    interrupt: interrupt.signal,
  });

  expect(turn.failure).toStrictEqual({ type: 'failed', reason: 'error', detail: 'interrupted' });
});

test('it hands each model call to the caller before it reads the next frame, so an interrupt the caller raises reaches the guest before its next call', async () => {
  const ctx = setupTest();

  const sandbox = await ctx.stub.adapter.create(buildMockSandboxSpec({ kind: 'conversation' }));

  const interrupt = new AbortController();

  const events: string[] = [];

  ctx.stub.setGuestScript(async (_turn, guest) => {
    invariant(guest.interrupt && guest.emit);

    guest.emit([
      {
        type: 'call',
        usage: {
          uncachedInputTokens: 900,
          cacheReadTokens: 0,
          cacheWrite5mTokens: 0,
          cacheWrite1hTokens: 0,
          outputTokens: 20,
        },
      },
    ]);

    await once(guest.interrupt, 'abort');

    events.push('interrupt');

    return [
      {
        type: 'call',
        usage: {
          uncachedInputTokens: 30,
          cacheReadTokens: 0,
          cacheWrite5mTokens: 0,
          cacheWrite1hTokens: 0,
          outputTokens: 5,
        },
      },
      { type: 'failed', reason: 'error', detail: 'interrupted' },
    ];
  });

  await runGuestTurn({
    harness: ctx.harness,
    sandbox,
    command: { argv: ['guest'], env: {} },
    turn: buildMockTurnFrame({
      input: [{ uuid: '6e697869-0000-8000-8000-000000000002', text: 'Hi.' }],
    }),
    messages: [],
    signal: new AbortController().signal,
    interrupt: interrupt.signal,
    onCall: (usage) => {
      events.push(`call ${usage.uncachedInputTokens}`);
      interrupt.abort();

      return Promise.resolve();
    },
  });

  expect(events).toStrictEqual(['call 900', 'interrupt', 'call 30']);
});

test('it gives each call the text of the replies the guest sent since the call before', async () => {
  const ctx = setupTest();

  const sandbox = await ctx.stub.adapter.create(buildMockSandboxSpec({ kind: 'conversation' }));

  const callUsage = {
    uncachedInputTokens: 10,
    cacheReadTokens: 0,
    cacheWrite5mTokens: 0,
    cacheWrite1hTokens: 0,
    outputTokens: 1,
  };

  ctx.stub.setGuestScript(() =>
    Promise.resolve([
      { type: 'assistant', messageID: 'm1', text: 'Looking.', toolUses: [] },
      { type: 'assistant', messageID: 'm2', text: 'Still looking.', toolUses: [] },
      { type: 'call', usage: callUsage },
      { type: 'assistant', messageID: 'm3', text: 'Found it.', toolUses: [] },
      { type: 'call', usage: callUsage },
      {
        type: 'ended',
        outcome: 'finished',
        stopReason: 'end_turn',
        turns: 2,
        usage: { inputTokens: 20, outputTokens: 2, cacheReadTokens: 0, cacheWriteTokens: 0 },
      },
    ]),
  );

  const texts: string[] = [];

  await runGuestTurn({
    harness: ctx.harness,
    sandbox,
    command: { argv: ['guest'], env: {} },
    turn: buildMockTurnFrame({
      input: [{ uuid: '6e697869-0000-8000-8000-000000000002', text: 'Hi.' }],
    }),
    messages: [],
    signal: new AbortController().signal,
    onCall: (_usage, replies) => {
      texts.push(replies.text);

      return Promise.resolve();
    },
  });

  expect(texts).toStrictEqual(['Looking.\n\nStill looking.', 'Found it.']);
});

test('it waits for the caller to finish with a model call before it reads the next frame', async () => {
  const ctx = setupTest();

  const sandbox = await ctx.stub.adapter.create(buildMockSandboxSpec({ kind: 'conversation' }));

  const callUsage = {
    cacheReadTokens: 0,
    cacheWrite5mTokens: 0,
    cacheWrite1hTokens: 0,
    outputTokens: 0,
  };

  const interrupt = new AbortController();

  const held = Promise.withResolvers<void>();
  const guestAnswered = Promise.withResolvers<void>();
  const seen: number[] = [];

  ctx.stub.setGuestScript(async (_turn, guest) => {
    invariant(guest.interrupt && guest.emit);

    guest.emit([{ type: 'call', usage: { ...callUsage, uncachedInputTokens: 900 } }]);

    await once(guest.interrupt, 'abort');

    guestAnswered.resolve();

    return [
      { type: 'call', usage: { ...callUsage, uncachedInputTokens: 30 } },
      { type: 'failed', reason: 'error', detail: 'stopped' },
    ];
  });

  const turn = runGuestTurn({
    harness: ctx.harness,
    sandbox,
    command: { argv: ['guest'], env: {} },
    turn: buildMockTurnFrame({
      input: [{ uuid: '6e697869-0000-8000-8000-000000000002', text: 'Hi.' }],
    }),
    messages: [],
    signal: new AbortController().signal,
    interrupt: interrupt.signal,
    onCall: (usage) => {
      seen.push(usage.uncachedInputTokens);

      if (seen.length === 1) {
        interrupt.abort();

        return held.promise;
      }

      return Promise.resolve();
    },
  });

  await guestAnswered.promise;

  const secondCallRead = waitForCondition(() => seen.length > 1, { timeoutMs: 200 });

  await expect(secondCallRead).toReject();

  const seenWhileHeld = [...seen];

  held.resolve();

  await turn;

  expect({ seenWhileHeld, seenAtEnd: seen }).toStrictEqual({
    seenWhileHeld: [900],
    seenAtEnd: [900, 30],
  });
});

test('it throws when the guest exits before it ends or fails its turn', async () => {
  const ctx = setupTest();

  const sandbox = await ctx.stub.adapter.create(buildMockSandboxSpec({ kind: 'conversation' }));

  ctx.stub.setGuestScript(() => []);

  expect(
    runGuestTurn({
      harness: ctx.harness,
      sandbox,
      command: { argv: ['guest'], env: {} },
      turn: buildMockTurnFrame({
        input: [{ uuid: '6e697869-0000-8000-8000-000000000002', text: 'Hi.' }],
      }),
      messages: [],
      signal: new AbortController().signal,
    }),
  ).rejects.toThrow(
    `the ${ctx.harness.guest.package} guest exited with code 0 and signal null before it ended its turn: `,
  );
});

test('it stops the guest and sends no turn when the signal aborted while the guest started', async () => {
  const ctx = setupTest();

  const sandbox = await ctx.stub.adapter.create(buildMockSandboxSpec({ kind: 'conversation' }));

  const forget = new AbortController();

  forget.abort(new Error('a forget invalidated the session'));

  const turn = runGuestTurn({
    harness: ctx.harness,
    sandbox,
    command: { argv: ['guest'], env: {} },
    turn: buildMockTurnFrame(),
    messages: [],
    signal: forget.signal,
  });

  await turn.catch(() => {});

  expect(turn).rejects.toThrow('a forget invalidated the session');
  expect(ctx.stub.turns).toStrictEqual([]);
});

test('it stops the guest when the step signal aborts', async () => {
  const ctx = setupTest();

  const sandbox = await ctx.stub.adapter.create(buildMockSandboxSpec({ kind: 'conversation' }));

  const lease = new AbortController();

  ctx.stub.setGuestScript(async (_turn, guest) => {
    lease.abort();

    await guest.waitForMessage();

    return [];
  });

  expect(
    runGuestTurn({
      harness: ctx.harness,
      sandbox,
      command: { argv: ['guest'], env: {} },
      turn: buildMockTurnFrame({
        input: [{ uuid: '6e697869-0000-8000-8000-000000000002', text: 'Hi.' }],
      }),
      messages: [],
      signal: lease.signal,
    }),
  ).rejects.toThrow(
    `the ${ctx.harness.guest.package} guest exited with code null and signal SIGTERM`,
  );
});

test('it sends nothing and fails when the turn frame holds a field its harness does not declare', async () => {
  const ctx = setupTest();

  const sandbox = await ctx.stub.adapter.create(buildMockSandboxSpec({ kind: 'conversation' }));

  const run = runGuestTurn({
    harness: bindHarness(buildMockCodexProfile()),
    sandbox,
    command: { argv: ['guest'], env: {} },
    turn: buildMockTurnFrame({ resume: null }),
    messages: [],
    signal: new AbortController().signal,
  });

  expect(run).rejects.toThrow('resume');

  await Promise.allSettled([run]);

  expect(ctx.stub.turns).toStrictEqual([]);
});

test('it fails the turn, and sends the guest no live message, on a harness without live-messages', async () => {
  const ctx = setupTest();

  const sandbox = await ctx.stub.adapter.create(buildMockSandboxSpec({ kind: 'conversation' }));

  ctx.stub.setGuestScript(async (_turn, guest) => {
    await guest.waitForMessage();

    return [{ type: 'failed', reason: 'error', detail: 'got a message' }];
  });

  const turn = runGuestTurn({
    harness: {
      ...bindHarness(buildMockCodexProfile()),
      capabilities: new Set(['tools', 'fresh-session', 'resume']),
    },
    sandbox,
    command: { argv: ['guest'], env: {} },
    turn: buildMockTurnFrame(),
    messages: [
      { message: { uuid: '6e697869-0000-8000-8000-000000000003', text: 'And?' }, cutsCall: false },
    ],
    signal: new AbortController().signal,
  });

  expect(turn).rejects.toThrow('The harness lacks live-messages');
});

test('it fails the turn, and sends the guest no interrupt, on a harness without interrupt', async () => {
  const ctx = setupTest();

  const sandbox = await ctx.stub.adapter.create(buildMockSandboxSpec({ kind: 'conversation' }));

  const interrupt = new AbortController();

  interrupt.abort();

  ctx.stub.setGuestScript(async (_turn, guest) => {
    await once(guest.interrupt ?? new AbortController().signal, 'abort');

    return [{ type: 'failed', reason: 'error', detail: 'interrupted' }];
  });

  const turn = runGuestTurn({
    harness: {
      ...bindHarness(buildMockCodexProfile()),
      capabilities: new Set(['tools', 'fresh-session', 'resume']),
    },
    sandbox,
    command: { argv: ['guest'], env: {} },
    turn: buildMockTurnFrame(),
    messages: [],
    signal: new AbortController().signal,
    interrupt: interrupt.signal,
  });

  expect(turn).rejects.toThrow('The harness lacks interrupt');
});

test('it waits for the caller to write each reply before it reads the next frame', async () => {
  const ctx = setupTest();

  const sandbox = await ctx.stub.adapter.create(buildMockSandboxSpec({ kind: 'conversation' }));

  const held = Promise.withResolvers<number | null>();
  const seen: string[] = [];

  ctx.stub.setGuestScript(() => [
    { type: 'assistant', messageID: 'msg_1', text: 'First.', toolUses: [] },
    { type: 'assistant', messageID: 'msg_2', text: 'Second.', toolUses: [] },
    ctx.ended,
  ]);

  const turn = runGuestTurn({
    harness: ctx.harness,
    sandbox,
    command: { argv: ['guest'], env: {} },
    turn: buildMockTurnFrame({
      input: [{ uuid: '6e697869-0000-8000-8000-000000000002', text: 'Hi.' }],
    }),
    messages: [],
    signal: new AbortController().signal,
    onAssistant: (frame) => {
      seen.push(frame.text);

      return seen.length === 1 ? held.promise : Promise.resolve(8);
    },
  });

  await expect(waitForCondition(() => seen.length > 1, { timeoutMs: 200 })).toReject();

  const seenWhileHeld = [...seen];

  held.resolve(7);

  const result = await turn;

  expect({ seenWhileHeld, seenAtEnd: seen, written: result.written }).toStrictEqual({
    seenWhileHeld: ['First.'],
    seenAtEnd: ['First.', 'Second.'],
    written: [7, 8],
  });
});

test('it holds an error frame for the commit and never hands it to the caller', async () => {
  const ctx = setupTest();

  const sandbox = await ctx.stub.adapter.create(buildMockSandboxSpec({ kind: 'conversation' }));

  ctx.stub.setGuestScript(() => [
    {
      type: 'assistant',
      messageID: 'msg_1',
      text: 'Prompt is too long',
      toolUses: [],
      isError: true,
    },
    ctx.ended,
  ]);

  const handed: string[] = [];

  const turn = await runGuestTurn({
    harness: ctx.harness,
    sandbox,
    command: { argv: ['guest'], env: {} },
    turn: buildMockTurnFrame({
      input: [{ uuid: '6e697869-0000-8000-8000-000000000002', text: 'Hi.' }],
    }),
    messages: [],
    signal: new AbortController().signal,
    onAssistant: (frame) => {
      handed.push(frame.text);

      return Promise.resolve(1);
    },
  });

  expect({
    handed,
    assistants: turn.assistants.map((frame) => frame.text),
    written: turn.written,
  }).toStrictEqual({
    handed: [],
    assistants: ['Prompt is too long'],
    written: [],
  });
});

test('it counts the written replies the last result settled, and not those after it', async () => {
  const ctx = setupTest();

  const sandbox = await ctx.stub.adapter.create(buildMockSandboxSpec({ kind: 'conversation' }));

  ctx.stub.setGuestScript(() => [
    { type: 'assistant', messageID: 'msg_1', text: 'Hello.', toolUses: [] },
    ctx.ended,
    { type: 'assistant', messageID: 'msg_2', text: 'And eggs.', toolUses: [] },
  ]);

  const sequences = [4, 5];

  const turn = await runGuestTurn({
    harness: ctx.harness,
    sandbox,
    command: { argv: ['guest'], env: {} },
    turn: buildMockTurnFrame({
      input: [{ uuid: '6e697869-0000-8000-8000-000000000002', text: 'Hi.' }],
    }),
    messages: [],
    signal: new AbortController().signal,
    onAssistant: () => Promise.resolve(sequences.shift() ?? null),
  });

  expect({ written: turn.written, settled: turn.settledWritten }).toStrictEqual({
    written: [4, 5],
    settled: 1,
  });
});

test('it sends a live message that cuts a call with the cut flag, and one that does not without it', async () => {
  const ctx = setupTest();

  const sandbox = await ctx.stub.adapter.create(buildMockSandboxSpec({ kind: 'conversation' }));

  ctx.stub.setGuestScript(async (_turn, guest) => {
    invariant(guest.isCutting);

    const cutting = await guest.waitForMessage();
    const plain = await guest.waitForMessage();

    return [
      {
        type: 'failed',
        reason: 'error',
        detail: `${guest.isCutting(cutting.uuid)} ${guest.isCutting(plain.uuid)}`,
      },
    ];
  });

  const turn = await runGuestTurn({
    harness: { ...ctx.harness, capabilities: harnessCapabilities['agent-sdk'] },
    sandbox,
    command: { argv: ['guest'], env: {} },
    turn: buildMockTurnFrame(),
    messages: [
      { message: { uuid: '6e697869-0000-8000-8000-000000000003', text: 'Stop.' }, cutsCall: true },
      { message: { uuid: '6e697869-0000-8000-8000-000000000004', text: 'Eggs.' }, cutsCall: false },
    ],
    signal: new AbortController().signal,
  });

  expect(turn.failure).toStrictEqual({ type: 'failed', reason: 'error', detail: 'true false' });
});

test('it refuses a live message that cuts a call on a harness without live-cut', async () => {
  const ctx = setupTest();

  const sandbox = await ctx.stub.adapter.create(buildMockSandboxSpec({ kind: 'conversation' }));

  ctx.stub.setGuestScript(async (_turn, guest) => {
    await guest.waitForMessage();

    return [{ type: 'failed', reason: 'error', detail: 'got a message' }];
  });

  const turn = runGuestTurn({
    harness: {
      ...ctx.harness,
      capabilities: new Set(['tools', 'fresh-session', 'resume', 'live-messages']),
    },
    sandbox,
    command: { argv: ['guest'], env: {} },
    turn: buildMockTurnFrame(),
    messages: [
      { message: { uuid: '6e697869-0000-8000-8000-000000000003', text: 'Stop.' }, cutsCall: true },
    ],
    signal: new AbortController().signal,
  });

  expect(turn).rejects.toThrow('The harness lacks live-cut');
});
