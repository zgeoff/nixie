import { expect, test } from 'bun:test';
import { within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { renderWithRouter } from '../../system/test-utils/render-with-router.tsx';
import type { Connection } from './types.ts';
import { WebSearchPage } from './web-search-page.tsx';

function setupTest(connection: Connection) {
  const stub = buildStubNixie({
    'web.connection': connection,
    'web.connect': { isReplaced: false },
    'web.disconnect': true,
  });

  return {
    stub,
    user: userEvent.setup(),
    page: renderWithRouter(<WebSearchPage />, { nixie: stub.nixie }),
    readPresses: () =>
      stub.calls
        .filter((call) => call.clientActionID !== undefined)
        .map((call) => ({ operation: call.operation, input: call.input })),
  };
}

test('it saves the key you paste, then shows its fingerprint and drops the key', async () => {
  const ctx = setupTest({ isConnected: false, provider: 'Kagi', fingerprint: null });

  const field = await ctx.page.findByLabelText('Key');

  await ctx.user.type(field, 'pear-pear-pear');

  ctx.stub.updateValue('web.connection', {
    isConnected: true,
    provider: 'Kagi',
    fingerprint: '1a2b3c4d',
  });

  await ctx.user.click(ctx.page.getByRole('button', { name: 'Save the key' }));
  await ctx.page.findByText('nixie searches the web through Kagi, with the key 1a2b3c4d.');

  expect({ presses: ctx.readPresses(), field: ctx.page.getByLabelText('Key') }).toStrictEqual({
    presses: [{ operation: 'web.connect', input: { key: 'pear-pear-pear' } }],
    field: expect.toSatisfy((shown: HTMLInputElement) => shown.value === ''),
  });
});

test('it removes the key only once you confirm it', async () => {
  const ctx = setupTest({ isConnected: true, provider: 'Kagi', fingerprint: '1a2b3c4d' });

  const remove = await ctx.page.findByRole('button', { name: 'Remove the key' });

  await ctx.user.click(remove);

  const before = ctx.readPresses();
  const group = ctx.page.getByRole('group', { name: 'Remove the key' });

  ctx.stub.updateValue('web.connection', {
    isConnected: false,
    provider: 'Kagi',
    fingerprint: null,
  });

  await ctx.user.click(within(group).getByRole('button', { name: 'Remove it' }));
  await ctx.page.findByRole('button', { name: 'Save the key' });

  expect([before, ctx.readPresses()]).toStrictEqual([
    [],
    [{ operation: 'web.disconnect', input: {} }],
  ]);
});

test('it asks for the key again when nixie cannot open the one it has', async () => {
  const ctx = setupTest({ isConnected: true, provider: 'Kagi', fingerprint: null });

  const words = await ctx.page.findByText("nixie can't open its key for Kagi. Paste it again.");

  expect(words).toBeVisible();
});
