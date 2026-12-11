import { expect, test } from 'bun:test';
import { readCappedText } from './read-capped-text';

function setupTest() {
  const cancelled: string[] = [];

  const encoder = new TextEncoder();

  return {
    cancelled,
    buildResponse: (chunks: readonly string[]) =>
      new Response(
        new ReadableStream<Uint8Array>({
          start: (controller) => {
            for (const chunk of chunks) {
              controller.enqueue(encoder.encode(chunk));
            }

            controller.close();
          },
          cancel: () => {
            cancelled.push('body');
          },
        }),
      ),
  };
}

test('it reads a body within the limit as text', async () => {
  const ctx = setupTest();

  const text = await readCappedText(ctx.buildResponse(['{"error":', '{"type":"x"}}']), 64);

  expect({ text, cancelled: ctx.cancelled }).toStrictEqual({
    text: '{"error":{"type":"x"}}',
    cancelled: [],
  });
});

test('it cancels a body past the limit and returns null', async () => {
  const ctx = setupTest();

  const text = await readCappedText(ctx.buildResponse(['0123456789', '0123456789']), 12);

  expect({ text, cancelled: ctx.cancelled }).toStrictEqual({ text: null, cancelled: ['body'] });
});

test('it reads a response with no body as empty text', async () => {
  const text = await readCappedText(new Response(null, { status: 500 }), 12);

  expect(text).toBe('');
});
