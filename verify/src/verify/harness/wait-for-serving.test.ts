import { expect, test } from 'bun:test';
import { waitFor } from '@zgeoff/testing';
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

  const url = await waitForServing(split, () => {});

  expect(url).toBe('http://localhost:43210');
});

test('it hands on each line that nixie prints, before and after it serves', async () => {
  const lines: string[] = [];

  const printed = new Blob([
    'opening the store\n{"event":"nixie.serving","url":"http://localhost:43210"}\nthe turn ended\n',
  ]).stream();

  await waitForServing(printed, (line) => {
    lines.push(line);
  });

  await waitFor(() => {
    expect(lines).toStrictEqual([
      'opening the store',
      '{"event":"nixie.serving","url":"http://localhost:43210"}',
      'the turn ended',
    ]);
  });
});
