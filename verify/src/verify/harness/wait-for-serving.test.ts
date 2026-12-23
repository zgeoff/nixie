import { expect, test } from 'bun:test';
import { waitForServing } from './wait-for-serving.ts';

test('it waits for the whole line when the output splits the address', async () => {
  const split = new ReadableStream<Uint8Array<ArrayBuffer>>({
    start: (controller) => {
      const encoder = new TextEncoder();

      controller.enqueue(
        encoder.encode(
          '{"time":"2031-03-03T09:00:00.000Z","event":"nixie.serving","url":"http://localhost:4',
        ),
      );

      controller.enqueue(encoder.encode('3210"}\n'));
      controller.close();
    },
  });

  const url = await waitForServing({ stdout: split });

  expect(url).toBe('http://localhost:43210');
});
