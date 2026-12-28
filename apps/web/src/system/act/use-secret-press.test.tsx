import { expect, test } from 'bun:test';
import { act, renderHook } from '@testing-library/react';
import { waitFor } from '@zgeoff/testing';
import type { PropsWithChildren } from 'react';
import { buildStubNixie } from '../test-utils/build-stub-nixie.ts';
import { buildStubTimer } from '../test-utils/build-stub-timer.ts';
import { NixieClientContext } from '../utils/nixie-client-context.ts';
import { openPresses } from './open-presses.ts';
import { useSecretPress } from './use-secret-press.ts';

function setupTest() {
  const stub = buildStubNixie({ 'vault.edit': {} });
  const timer = buildStubTimer();

  const nixie = {
    ...stub.nixie,
    now: timer.now,
    startTimer: timer.startTimer,
    passkeys: {
      ...stub.nixie.passkeys,
      prompts: {
        ...stub.nixie.passkeys.prompts,
        tap: () => Promise.resolve({ kind: 'needs-press' } as const),
      },
    },
  };

  let count = 0;

  const makeID = () => {
    count += 1;

    return `press-${String(count)}`;
  };

  const hook = renderHook(() => useSecretPress('vault.edit', makeID), {
    wrapper: (props: PropsWithChildren) => (
      <NixieClientContext value={nixie}>{props.children}</NixieClientContext>
    ),
  });

  const input = { entryID: 'entry-1', groupID: 'group-2' };

  return { stub, hook, timer, nixie, input, press: () => hook.result.current.run(input) };
}

test('it sends the press under its ID, and leaves the input in no list of open presses', async () => {
  const ctx = setupTest();
  const input = ctx.input;

  await act(() => ctx.hook.result.current.run(input));

  expect({ calls: ctx.stub.calls, open: openPresses.get(ctx.nixie) }).toStrictEqual({
    calls: [{ operation: 'vault.edit', input, clientActionID: 'press-1' }],
    open: undefined,
  });
});

test.each([
  { delayMs: 119_999, retry: 'press-1', next: 'press-2' },
  { delayMs: 120_000, retry: 'press-2', next: 'press-3' },
])(
  'it retries an unanswered press after $delayMs ms and starts anew after an answer',
  async (row) => {
    const ctx = setupTest();

    ctx.stub.loseAnswer('vault.edit');

    ctx.stub.updateValueByInput('vault.edit', () => {
      ctx.timer.advance(60_000);

      return {};
    });

    await act(() => ctx.press());

    ctx.stub.updateValue('vault.edit', {});
    ctx.timer.advance(row.delayMs);

    await act(() => ctx.press());
    await act(() => ctx.press());

    expect(ctx.stub.calls.map((call) => call.clientActionID)).toStrictEqual([
      'press-1',
      row.retry,
      row.next,
    ]);
  },
);

test('it cancels a pending gesture when the form leaves the page', async () => {
  const ctx = setupTest();

  ctx.stub.updateResult('vault.edit', { kind: 'needs-tap', level: 'recent', hasPasskey: true });

  const open = await act(() => Promise.resolve({ pressed: ctx.press() }));

  await waitFor(() => {
    expect(ctx.hook.result.current.openSheet).toBeFunction();
  });

  ctx.hook.unmount();

  const ended = await open.pressed;

  expect(ended).toStrictEqual({ kind: 'tap-cancelled' });
});
