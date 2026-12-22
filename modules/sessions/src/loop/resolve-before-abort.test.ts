import { expect, test } from 'bun:test';
import { resolveBeforeAbort } from './resolve-before-abort';

test('it gives the value of a promise that settles before the abort', async () => {
  const resolved = await resolveBeforeAbort(Promise.resolve('bed 3'), new AbortController().signal);

  expect(resolved).toStrictEqual({ kind: 'value', value: 'bed 3' });
});

test('it gives aborted at once for a signal that has already aborted', async () => {
  const resolved = await resolveBeforeAbort(new Promise<string>(() => {}), AbortSignal.abort());

  expect(resolved).toStrictEqual({ kind: 'aborted' });
});

test('it gives aborted when the signal aborts while the promise waits', async () => {
  const controller = new AbortController();

  const resolving = resolveBeforeAbort(new Promise<string>(() => {}), controller.signal);

  controller.abort();

  const resolved = await resolving;

  expect(resolved).toStrictEqual({ kind: 'aborted' });
});

test('it hands a value that comes after the abort to the late callback', async () => {
  const controller = new AbortController();

  const pending = Promise.withResolvers<string>();
  const late = Promise.withResolvers<string>();
  const resolving = resolveBeforeAbort(pending.promise, controller.signal, late.resolve);

  controller.abort();

  await resolving;

  pending.resolve('bed 3');

  const value = await late.promise;

  expect(value).toBe('bed 3');
});

test('it rejects with the error of a promise that fails before the abort', async () => {
  const failing = Promise.reject(new Error('no guest'));
  const resolving = resolveBeforeAbort(failing, new AbortController().signal);

  await expect(resolving).rejects.toThrowWithMessage(Error, 'no guest');
});
