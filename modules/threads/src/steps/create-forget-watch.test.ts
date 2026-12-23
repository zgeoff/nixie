import { expect, test } from 'bun:test';
import { waitFor } from '@zgeoff/testing';
import { createForgetWatch } from './create-forget-watch.ts';

test('it aborts at a forget after the place it watches from, and not at one before or at it', () => {
  const watch = createForgetWatch();
  const later = watch.add(7, () => Promise.resolve(0));
  const earlier = watch.add(6, () => Promise.resolve(0));

  watch.tell(7);

  expect({ later: later.signal.aborted, earlier: earlier.signal.aborted }).toStrictEqual({
    later: false,
    earlier: true,
  });
});

test('it aborts at once when a forget has already come', async () => {
  const watch = createForgetWatch();
  const added = watch.add(3, () => Promise.resolve(4));

  await waitFor(() => {
    expect(added.signal.aborted).toBe(true);
  });
});

test('it starts aborted when it was told of a forget after the place', () => {
  const watch = createForgetWatch();

  watch.tell(9);

  const before = watch.add(8, () => Promise.resolve(9));
  const at = watch.add(9, () => Promise.resolve(9));

  expect([before.signal.aborted, at.signal.aborted]).toStrictEqual([true, false]);
});

test('it aborts at a forget told of while its first read is out', () => {
  const watch = createForgetWatch();
  const reading = Promise.withResolvers<number>();
  const added = watch.add(3, () => reading.promise);

  watch.tell(4);

  expect(added.signal.aborted).toBe(true);
});

test('it still hears a later forget when its first read fails', async () => {
  const watch = createForgetWatch();
  const reading = Promise.withResolvers<number>();
  const added = watch.add(3, () => reading.promise);

  reading.reject(new Error('the store is closed'));

  await expect(reading.promise).rejects.toThrow('the store is closed');

  watch.tell(4);

  expect(added.signal.aborted).toBe(true);
});

test('it tells a released watch nothing', () => {
  const watch = createForgetWatch();
  const added = watch.add(3, () => Promise.resolve(0));

  added.release();
  watch.tell(4);

  expect(added.signal.aborted).toBe(false);
});
