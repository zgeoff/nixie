import { expect, mock, test } from 'bun:test';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { PropsWithChildren } from 'react';
import { buildStubNixie } from '../test-utils/build-stub-nixie.ts';
import { NixieClientContext } from '../utils/nixie-client-context.ts';
import { openPresses } from './open-presses.ts';
import type { SecretSaveOptions } from './use-secret-save.ts';
import { useSecretSave } from './use-secret-save.ts';

function setupTest() {
  const stub = buildStubNixie({ 'web.connect': { isReplaced: false } });

  const queryClient = new QueryClient();

  const onSaved = mock<NonNullable<SecretSaveOptions<'web.connect'>['onSaved']>>();
  const refresh = mock(() => Promise.resolve());

  const hook = renderHook(
    () => useSecretSave('web.connect', 'connection-1', { onSaved, refresh }),
    {
      wrapper: (props: PropsWithChildren) => (
        <QueryClientProvider client={queryClient}>
          <NixieClientContext value={stub.nixie}>{props.children}</NixieClientContext>
        </QueryClientProvider>
      ),
    },
  );

  return {
    stub,
    hook,
    onSaved,
    refresh,
    type: (key: string) => {
      act(() => {
        hook.result.current.setSecret(key);
      });
    },
    press: (key: string) => {
      act(() => {
        hook.result.current.mutate({ key });
      });
    },
    waitForFailure: () =>
      waitFor(() => {
        expect(hook.result.current).toMatchObject({ isPending: false, error: expect.anything() });
      }),
    readIDs: () => stub.calls.map((call) => call.clientActionID),

    // What the page still holds outside the form.
    readKept: () => ({
      saves: queryClient.getMutationCache().getAll().length,
      presses: openPresses.get(stub.nixie),
    }),
  };
}

test('it drops a saved secret while the page still reads itself again', async () => {
  const ctx = setupTest();

  ctx.refresh.mockReturnValue(new Promise(() => {}));
  ctx.press('pear-pear-pear');

  await waitFor(() => {
    expect({ saved: ctx.onSaved.mock.calls.length, ...ctx.readKept() }).toStrictEqual({
      saved: 1,
      saves: 0,
      presses: undefined,
    });
  });
});

test('it tells the form which input nixie saved', async () => {
  const ctx = setupTest();

  ctx.press('pear-pear-pear');

  await waitFor(() => {
    expect(ctx.onSaved.mock.calls).toStrictEqual([
      [{ key: 'pear-pear-pear' }, { kind: 'ran', value: { isReplaced: false } }],
    ]);
  });
});

test('it empties the field once nixie has the secret, also one typed with spaces around it', async () => {
  const ctx = setupTest();

  ctx.type(' pear-pear-pear ');
  ctx.press('pear-pear-pear');

  await waitFor(() => {
    expect(ctx.onSaved).toHaveBeenCalledTimes(1);
  });

  expect(ctx.hook.result.current.secret).toBe('');
});

test('it empties the field when you only added a space during the save', async () => {
  const ctx = setupTest();
  const gate = ctx.stub.hold('web.connect');

  ctx.type('pear-pear-pear');
  ctx.press('pear-pear-pear');
  ctx.type('pear-pear-pear ');
  gate.resolve();

  await waitFor(() => {
    expect(ctx.refresh).toHaveBeenCalledTimes(1);
  });

  expect(ctx.hook.result.current.secret).toBe('');
});

test('it keeps a secret you typed during a save, and tells the form nothing', async () => {
  const ctx = setupTest();
  const gate = ctx.stub.hold('web.connect');

  ctx.type('pear-pear-pear');
  ctx.press('pear-pear-pear');
  ctx.type('plum-plum-plum');
  gate.resolve();

  await waitFor(() => {
    expect(ctx.refresh).toHaveBeenCalledTimes(1);
  });

  expect({
    secret: ctx.hook.result.current.secret,
    saves: ctx.onSaved.mock.calls.length,
  }).toStrictEqual({ secret: 'plum-plum-plum', saves: 0 });
});

test('it keeps the secret in its field when the save fails', async () => {
  const ctx = setupTest();

  ctx.stub.updateResult('web.connect', { kind: 'stopped', hasBegun: false });
  ctx.type('pear-pear-pear');
  ctx.press('pear-pear-pear');

  await ctx.waitForFailure();

  expect(ctx.hook.result.current.secret).toBe('pear-pear-pear');
});

test('it empties the field when the form drops the secret', () => {
  const ctx = setupTest();

  ctx.type('pear-pear-pear');

  act(() => {
    ctx.hook.result.current.drop();
  });

  expect(ctx.hook.result.current.secret).toBe('');
});

test('it does not tell the form of a save that failed', async () => {
  const ctx = setupTest();

  ctx.stub.updateResult('web.connect', { kind: 'stopped', hasBegun: false });
  ctx.press('pear-pear-pear');

  await ctx.waitForFailure();

  expect(ctx.onSaved).not.toHaveBeenCalled();
});

test('it drops a secret that got no answer once the form is gone', async () => {
  const ctx = setupTest();

  ctx.stub.updateResult('web.connect', { kind: 'stopped', hasBegun: false });
  ctx.press('pear-pear-pear');

  await ctx.waitForFailure();

  ctx.hook.unmount();

  await waitFor(() => {
    expect(ctx.readKept()).toStrictEqual({ saves: 0, presses: undefined });
  });
});

test('it sends a secret again under its ID after no answer', async () => {
  const ctx = setupTest();

  ctx.stub.updateResult('web.connect', { kind: 'stopped', hasBegun: false });
  ctx.press('pear-pear-pear');

  await ctx.waitForFailure();

  ctx.press('pear-pear-pear');

  await waitFor(() => {
    expect(ctx.stub.calls).toHaveLength(2);
  });

  const ids = ctx.readIDs();

  expect(ids).toStrictEqual([expect.toBeString(), ids[0]]);
});

test('it keeps an unanswered press ID when the form resets a failed save', async () => {
  const ctx = setupTest();

  ctx.stub.updateResult('web.connect', { kind: 'stopped', hasBegun: false });
  ctx.press('pear-pear-pear');

  await ctx.waitForFailure();

  act(() => {
    ctx.hook.result.current.reset();
  });

  ctx.press('pear-pear-pear');

  await waitFor(() => {
    expect(ctx.stub.calls).toHaveLength(2);
  });

  const ids = ctx.readIDs();

  expect(ids).toStrictEqual([expect.toBeString(), ids[0]]);
});

test('it forgets a press that got no answer once the form drops it', async () => {
  const ctx = setupTest();

  ctx.stub.updateResult('web.connect', { kind: 'stopped', hasBegun: false });
  ctx.press('pear-pear-pear');

  await ctx.waitForFailure();

  act(() => {
    ctx.hook.result.current.drop();
  });

  ctx.press('pear-pear-pear');

  await waitFor(() => {
    expect(ctx.stub.calls).toHaveLength(2);
  });

  expect(new Set(ctx.readIDs())).toHaveProperty('size', 2);
});
