import { expect, test } from 'bun:test';
import { act, renderHook } from '@testing-library/react';
import type { PressChoice } from './types.ts';
import { useAddWithPasskey } from './use-add-with-passkey.ts';

test('it cancels the press it waits for when the page closes, so the add can end', async () => {
  const choices: PressChoice[] = [];
  const hook = renderHook(() => useAddWithPasskey());

  await act(async () => {
    void hook.result.current.run(async (_label, waitForPress) => {
      const choice = await waitForPress();

      choices.push(choice);

      return { kind: 'not-added', sentence: 'No passkey was added.' };
    }, '');

    await Promise.resolve();
  });

  hook.unmount();

  await Promise.resolve();

  expect(choices).toStrictEqual(['cancel']);
});

test('it cancels a press that the browser wants only after the page closed', async () => {
  const sheet = Promise.withResolvers<void>();
  const choices: PressChoice[] = [];
  const hook = renderHook(() => useAddWithPasskey());
  const ended = Promise.withResolvers<void>();

  act(() => {
    void hook.result.current.run(async (_label, waitForPress) => {
      await sheet.promise;

      const choice = await waitForPress();

      choices.push(choice);
      ended.resolve();

      return { kind: 'not-added', sentence: 'No passkey was added.' };
    }, '');
  });

  hook.unmount();
  sheet.resolve();

  await ended.promise;

  expect(choices).toStrictEqual(['cancel']);
});

test('it cancels a press that the browser wants just as the page closes', async () => {
  const sheet = Promise.withResolvers<void>();
  const asked = Promise.withResolvers<void>();
  const choices: PressChoice[] = [];
  const hook = renderHook(() => useAddWithPasskey());

  act(() => {
    void hook.result.current.run(async (_label, waitForPress) => {
      await sheet.promise;

      const press = waitForPress();

      asked.resolve();

      const choice = await press;

      choices.push(choice);

      return { kind: 'not-added', sentence: 'No passkey was added.' };
    }, '');
  });

  // the page closes before React draws the wait
  await act(async () => {
    sheet.resolve();

    await asked.promise;

    hook.unmount();
  });

  expect(choices).toStrictEqual(['cancel']);
});
