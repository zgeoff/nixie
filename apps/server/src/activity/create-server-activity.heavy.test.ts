import { expect, onTestFinished, test } from 'bun:test';
import { createFakeClock } from '@zgeoff/testing/clock';
import { createTestClient } from '../test-utils/create-test-client';
import { startInProcessNixie } from '../test-utils/start-in-process-nixie';

async function setupTest() {
  const clock = createFakeClock({ startMs: Date.now() });

  const nixie = await startInProcessNixie({
    clock,
    roleModelURLs: { activity: 'http://127.0.0.1:4040' },
  });

  const api = await createTestClient(nixie);

  const held = Promise.withResolvers<void>();

  const stop = new AbortController();

  onTestFinished(() => {
    held.resolve();
    stop.abort();
  });

  return { clock, guest: nixie.guest, client: api.client, held, signal: stop.signal };
}

test('it shows a line from the activity model during a tool turn and clears it when the assistant replies', async () => {
  const ctx = await setupTest();

  const thread = 'conversation';

  const stream = await ctx.client.live.follow({ thread, activity: true }, { signal: ctx.signal });

  await stream.next();

  ctx.guest.addKindReplies(
    'conversation',
    { toolUse: { name: 'prompt.read', input: { id: 'compaction' } } },
    { text: 'I found the prompt.', gate: () => ctx.held.promise },
  );

  ctx.guest.addKindReplies('activity', { text: 'Dusting off the prompt book…' });

  await ctx.client.conversation.send({
    clientMessageId: crypto.randomUUID(),
    spans: [],
    text: 'Which prompt shortens a conversation?',
    thread,
  });

  const lines = [];
  const replies: (string | undefined)[] = [];

  for await (const event of stream) {
    if (event.kind === 'record' && event.record.kind === 'tool_result') {
      ctx.clock.advance(6000);
    }

    if (event.kind === 'record' && event.record.kind === 'model.reply') {
      replies.push(event.record.message?.text);
    }

    if (event.kind === 'activity') {
      lines.push(event);

      if (event.text === null) {
        break;
      }

      ctx.held.resolve();
    }
  }

  expect(lines).toStrictEqual([
    { kind: 'activity', thread, text: 'Dusting off the prompt book…' },
    { kind: 'activity', thread, text: null },
  ]);

  expect(replies).toStrictEqual(['I found the prompt.']);

  expect(ctx.guest.turns.at(-1)).toMatchObject({
    profile: { baseURL: expect.toStartWith('http://127.0.0.1:4040') },
    systemPrompt: expect.toInclude('You are nixie.'),
    input: [{ text: expect.stringMatching(/prompt\.read.*compaction/u) }],
  });
});
