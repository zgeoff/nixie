import { expect, test } from 'bun:test';
import { buildMessagesStream, buildScriptedFetch } from '@heynixie/model-provider/test-utils';
import { holdAnswer } from './hold-answer.ts';

test('it sends the words at once, and the end after the wait', async () => {
  const scripted = buildScriptedFetch([
    buildMessagesStream({
      blocks: [{ type: 'text', text: 'The plums are ripe.' }],
      stopReason: 'end_turn',
    }),
  ]);

  const answer = await scripted.send('http://127.0.0.1/v1/messages', {
    method: 'POST',
    body: '{}',
  });

  const held = await holdAnswer(answer, 50);

  const body: ReadableStream<Uint8Array> | null = held.body;
  const reader = body?.getReader();
  const startMs = Date.now();

  const first = await reader?.read();
  const last = await reader?.read();

  const words = new TextDecoder().decode(first?.value);

  expect({
    hasWords: words.includes('plums'),
    hasEnd: words.includes('message_stop'),
    end: new TextDecoder().decode(last?.value),
  }).toStrictEqual({
    hasWords: true,
    hasEnd: false,
    end: expect.stringContaining('message_stop'),
  });

  expect(Date.now() - startMs).toBeGreaterThanOrEqual(45);
});
