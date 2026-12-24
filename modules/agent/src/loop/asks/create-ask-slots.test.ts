import { expect, test } from 'bun:test';
import { createAskSlots } from './create-ask-slots.ts';

test('it gives a place back to the first that waits, and passes one that left', async () => {
  const slots = createAskSlots(1);

  const leaving = new AbortController();
  const staying = new AbortController();

  const order: string[] = [];

  const first = await slots.take(staying.signal);

  const wait = async (name: string, signal: AbortSignal) => {
    const release = await slots.take(signal);

    order.push(`${name} ${release === null ? 'left' : 'placed'}`);
    release?.();
  };

  const waits = [wait('second', leaving.signal), wait('third', staying.signal)];

  leaving.abort();

  await waits[0];

  first?.();

  await waits[1];

  expect(order).toStrictEqual(['second left', 'third placed']);
});
