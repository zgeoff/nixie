import { expect, test } from 'bun:test';
import { readCappedText } from './read-capped-text.ts';

function setupTest() {
  const cancelled: string[] = [];

  const encoder = new TextEncoder();

  return {
    cancelled,
    buildResponse: (chunks: readonly string[]) => {
      const left = [...chunks];

      return new Response(
        new ReadableStream<Uint8Array>({
          pull: (controller) => {
            const chunk = left.shift();

            if (chunk === undefined) {
              controller.close();

              return;
            }

            controller.enqueue(encoder.encode(chunk));
          },
          cancel: () => {
            cancelled.push('body');
          },
        }),
      );
    },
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
