import { expect, test } from 'bun:test';
import { OutsideWaitError } from './outside-wait-error.ts';
import { readRejection } from './test-utils/read-rejection.ts';
import { readRowsByTurn } from './test-utils/read-rows-by-turn.ts';
import { countStream, createWatch, runCounted, watchWork } from './watch-work.ts';

test('#runCounted keeps the check disarmed while a statement is in flight, and arms it after', async () => {
  const watch = createWatch(true);
  const statement = Promise.withResolvers<undefined>();
  const armed: boolean[] = [];

  await watchWork(watch, async () => {
    const running = runCounted(watch, () => statement.promise);

    armed.push(watch.armed !== null);
    statement.resolve(undefined);

    await running;

    armed.push(watch.armed !== null);
  });

  expect({ armed, afterwards: watch.armed }).toStrictEqual({
    armed: [false, true],
    afterwards: null,
  });
});

test('#watchWork returns the result of work whose every wait is a statement', async () => {
  const watch = createWatch(true);

  const result = await watchWork(watch, async () => {
    await runCounted(
      watch,
      () =>
        new Promise((resolve) => {
          setImmediate(resolve);
        }),
    );

    return 'kept';
  });

  expect(result).toBe('kept');
});

test('#watchWork rejects at once for work that never settles, after aborting the signal', async () => {
  const watch = createWatch(true);
  const seen: string[] = [];

  watch.aborts.signal.addEventListener('abort', () => {
    seen.push(`aborted, ended: ${String(watch.isEnded)}`);
  });

  const error = await readRejection(
    watchWork(watch, () => new Promise(() => {})).finally(() => {
      seen.push('rejected');
    }),
  );

  const reason: unknown = watch.aborts.signal.reason;

  expect({ error, seen, reason, isEnded: watch.isEnded }).toStrictEqual({
    error: expect.any(OutsideWaitError),
    seen: ['aborted, ended: true', 'rejected'],
    reason: error,
    isEnded: true,
  });
});

test('#watchWork never aborts the signal of work that resolves or throws', async () => {
  const resolved = createWatch(true);
  const thrown = createWatch(true);

  await watchWork(resolved, () => Promise.resolve('done'));
  await readRejection(watchWork(thrown, () => Promise.reject(new Error('work failed'))));

  expect([resolved.aborts.signal.aborted, thrown.aborts.signal.aborted]).toStrictEqual([
    false,
    false,
  ]);
});

test('#runCounted refuses a statement once the transaction has ended', async () => {
  const watch = createWatch(true);
  const ran: string[] = [];

  await watchWork(watch, () => Promise.resolve());

  const refusal = await readRejection(
    runCounted(watch, () => {
      ran.push('late');

      return Promise.resolve();
    }),
  );

  expect({ refusal, ran }).toStrictEqual({
    refusal: expect.objectContaining({ message: 'this transaction has ended' }),
    ran: [],
  });
});

test('#countStream counts each row request, so a wait between rows rejects the work', async () => {
  const watch = createWatch(true);
  const seen: string[] = [];
  const rows = countStream(watch, readRowsByTurn(['a', 'b']));

  const error = await readRejection(
    watchWork(watch, async () => {
      for await (const row of rows) {
        seen.push(row);

        await new Promise((resolve) => {
          setImmediate(resolve);
        });
      }
    }),
  );

  expect({ error, seen }).toStrictEqual({ error: expect.any(OutsideWaitError), seen: ['a'] });
});

test('#countStream reads every row of work that waits only on the stream', async () => {
  const watch = createWatch(true);
  const rows = countStream(watch, readRowsByTurn(['a', 'b', 'c']));

  const read = await watchWork(watch, () => Array.fromAsync(rows));

  expect(read).toStrictEqual(['a', 'b', 'c']);
});

test('#countStream refuses the next row once the transaction has ended', async () => {
  const watch = createWatch(false);
  const rows = countStream(watch, readRowsByTurn(['a', 'b']));

  const first: IteratorResult<string, unknown> = await rows.next();

  watch.isEnded = true;

  const refusal = await readRejection(rows.next());

  expect({ first: first.value, refusal }).toStrictEqual({
    first: 'a',
    refusal: expect.objectContaining({ message: 'this transaction has ended' }),
  });
});

test('#createWatch never arms the check of a read', async () => {
  const watch = createWatch(false);

  await runCounted(watch, () => Promise.resolve());

  expect(watch.armed).toBeNull();
});
