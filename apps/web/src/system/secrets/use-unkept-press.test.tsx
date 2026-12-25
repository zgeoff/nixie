import { expect, test } from 'bun:test';
import { act, renderHook } from '@testing-library/react';
import type { PropsWithChildren } from 'react';
import { openPresses } from '../act/open-presses.ts';
import { buildStubNixie } from '../test-utils/build-stub-nixie.ts';
import { NixieClientContext } from '../utils/nixie-client-context.ts';
import { useUnkeptPress } from './use-unkept-press.ts';

function setupTest() {
  const stub = buildStubNixie({ 'vault.edit': {} });

  const hook = renderHook(() => useUnkeptPress('vault.edit', () => 'press-1'), {
    wrapper: (props: PropsWithChildren) => (
      <NixieClientContext value={stub.nixie}>{props.children}</NixieClientContext>
    ),
  });

  return { stub, hook };
}

test('it sends the press under its ID, and leaves the input in no list of open presses', async () => {
  const ctx = setupTest();
  const input = { entryID: 'entry-1', password: 'fern-and-moss' };

  await act(() => ctx.hook.result.current.run(input));

  expect({ calls: ctx.stub.calls, open: openPresses.get(ctx.stub.nixie) }).toStrictEqual({
    calls: [{ operation: 'vault.edit', input, clientActionID: 'press-1' }],
    open: undefined,
  });
});
