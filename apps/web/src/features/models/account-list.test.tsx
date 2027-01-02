import { expect, test } from 'bun:test';
import { userEvent } from '@testing-library/user-event';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { render } from '../../system/test-utils/render.tsx';
import { AccountList } from './account-list.tsx';
import { buildMockConnection } from './test-utils/build-mock-connection.ts';
import { buildMockProvider } from './test-utils/build-mock-provider.ts';
import type { ModelsRead } from './types.ts';

function setupTest(read: Pick<ModelsRead, 'providers' | 'connections'>) {
  const stub = buildStubNixie({});

  const models: ModelsRead = {
    conversation: { choice: null, waiting: null },
    small: null,
    agentModels: {},
    contextWindows: { conversation: null },
    copies: null,
    issues: [],
    ...read,
  };

  return {
    stub,
    user: userEvent.setup(),
    page: render(<AccountList models={models} />, { nixie: stub.nixie }),
  };
}

test('it retries a failed code read without starting another sign-in', async () => {
  const ctx = setupTest({
    providers: [buildMockProvider({ connect: 'code', asks: null })],
    connections: [
      buildMockConnection({
        state: 'not-connected',
        signIn: { state: 'waiting', endsAtMs: 120_000, reason: null },
      }),
    ],
  });

  await ctx.page.findByRole('alert');

  ctx.stub.updateValue('models.read-sign-in', {
    address: 'https://sign-in.test/device',
    code: 'LEAF-871',
    endsAtMs: 120_000,
  });

  await ctx.user.click(ctx.page.getByRole('button', { name: 'Load the code again' }));

  const code = await ctx.page.findByText('LEAF-871');

  expect(code).toBeVisible();

  expect(ctx.stub.calls.map((call) => call.operation)).toStrictEqual([
    'models.read-sign-in',
    'models.read-sign-in',
  ]);
});

test('it returns focus to Disconnect when you dismiss the confirmation with Escape', async () => {
  const ctx = setupTest({
    providers: [buildMockProvider()],
    connections: [buildMockConnection()],
  });

  await ctx.user.click(ctx.page.getByRole('button', { name: 'Disconnect' }));
  await ctx.user.keyboard('{Escape}');

  expect(ctx.page.getByRole('button', { name: 'Disconnect' })).toHaveFocus();
  expect(ctx.stub.calls).toStrictEqual([]);
});

test('it returns focus to Replace the key when you cancel the replacement', async () => {
  const ctx = setupTest({
    providers: [buildMockProvider()],
    connections: [buildMockConnection()],
  });

  await ctx.user.click(ctx.page.getByRole('button', { name: 'Replace the key' }));

  expect(ctx.page.getByRole('checkbox', { name: 'This is the same account' })).toHaveFocus();

  await ctx.user.keyboard('{Escape}');

  expect(ctx.page.getByRole('button', { name: 'Replace the key' })).toHaveFocus();
});
