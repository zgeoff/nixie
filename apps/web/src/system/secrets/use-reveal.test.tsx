import { expect, test } from 'bun:test';
import { act, renderHook } from '@testing-library/react';
import type { PropsWithChildren } from 'react';
import { buildStubNixie } from '../test-utils/build-stub-nixie.ts';
import { NixieClientContext } from '../utils/nixie-client-context.ts';
import { useReveal } from './use-reveal.ts';

function setupTest() {
  const stub = buildStubNixie({ 'secrets.reveal': { value: 'fern-and-moss' } });

  const hook = renderHook(() => useReveal(), {
    wrapper: (props: PropsWithChildren) => (
      <NixieClientContext value={stub.nixie}>{props.children}</NixieClientContext>
    ),
  });

  return { stub, hook };
}

test('it sends no clientActionID, so nixie keeps no copy of the value', async () => {
  const ctx = setupTest();

  const ended = await act(() => ctx.hook.result.current.run({ ref: 'secret-1' }));

  expect({ ended, calls: ctx.stub.calls }).toStrictEqual({
    ended: { kind: 'done', actionID: 'action-stub', value: { value: 'fern-and-moss' } },
    calls: [{ operation: 'secrets.reveal', input: { ref: 'secret-1' } }],
  });
});

test('it asks nixie anew at each press', async () => {
  const ctx = setupTest();

  await act(() => ctx.hook.result.current.run({ ref: 'secret-1' }));
  await act(() => ctx.hook.result.current.run({ ref: 'secret-1' }));

  expect(ctx.stub.calls).toStrictEqual([
    { operation: 'secrets.reveal', input: { ref: 'secret-1' } },
    { operation: 'secrets.reveal', input: { ref: 'secret-1' } },
  ]);
});

test('it is idle again once you close the passkey sheet', async () => {
  const ctx = setupTest();

  ctx.stub.updateResult('secrets.reveal', {
    kind: 'needs-tap',
    level: 'every-time',
    hasPasskey: true,
  });

  const ended = await act(() => ctx.hook.result.current.run({ ref: 'secret-1' }));

  expect({ ended, state: ctx.hook.result.current.state }).toStrictEqual({
    ended: { kind: 'tap-cancelled' },
    state: 'idle',
  });
});
