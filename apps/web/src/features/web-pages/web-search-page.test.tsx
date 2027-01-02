import { expect, test } from 'bun:test';
import { ORPCError } from '@orpc/client';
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

test('it waits for the saved connection and offers a retry before asking for a key', async () => {
  const ctx = setupTest({ isConnected: true, provider: 'Kagi', fingerprint: 'c7a1bd42' });
  const gate = ctx.stub.hold('web.connection');

  await ctx.page.findByText('Loading the search key…');

  expect(ctx.page.queryByLabelText('Kagi API key')).toBeNull();

  gate.reject(new ORPCError('FORBIDDEN'));

  const again = await ctx.page.findByRole('button', { name: 'Try again' });

  expect(ctx.page.queryByLabelText('Kagi API key')).toBeNull();

  ctx.stub.release('web.connection');

  await ctx.user.click(again);
  await ctx.page.findByText('c7a1bd42');

  expect(ctx.readPresses()).toStrictEqual([]);
});

test('it saves the key you paste, then shows its fingerprint and drops the key', async () => {
  const ctx = setupTest({ isConnected: false, provider: 'Kagi', fingerprint: null });

  const add = await ctx.page.findByRole('button', { name: 'Add a key' });

  await ctx.user.click(add);
  await ctx.user.type(ctx.page.getByLabelText('Kagi API key'), 'pear-pear-pear');

  ctx.stub.updateValue('web.connection', {
    isConnected: true,
    provider: 'Kagi',
    fingerprint: '1a2b3c4d',
  });

  await ctx.user.click(ctx.page.getByRole('button', { name: 'Save the key' }));
  await ctx.page.findByText('1a2b3c4d');

  expect({
    presses: ctx.readPresses(),
    field: ctx.page.queryByLabelText('Kagi API key'),
  }).toStrictEqual({
    presses: [{ operation: 'web.connect', input: { key: 'pear-pear-pear' } }],
    field: null,
  });
});

test('it removes the key only once you confirm it', async () => {
  const ctx = setupTest({ isConnected: true, provider: 'Kagi', fingerprint: '1a2b3c4d' });

  const remove = await ctx.page.findByRole('button', { name: 'Remove the key' });

  await ctx.user.click(remove);

  const before = ctx.readPresses();
  const group = ctx.page.getByRole('dialog', { name: 'Remove the key?' });

  ctx.stub.updateValue('web.connection', {
    isConnected: false,
    provider: 'Kagi',
    fingerprint: null,
  });

  await ctx.user.click(within(group).getByRole('button', { name: 'Remove it' }));
  await ctx.page.findByRole('button', { name: 'Add a key' });

  expect([before, ctx.readPresses()]).toStrictEqual([
    [],
    [{ operation: 'web.disconnect', input: {} }],
  ]);
});

test('it asks for the key again when nixie cannot open the one it has', async () => {
  const ctx = setupTest({ isConnected: true, provider: 'Kagi', fingerprint: null });

  const words = await ctx.page.findByText('nixie can’t open its key for Kagi. Paste it again.');

  expect(words).toBeVisible();
});

test('it keeps a newer key in the editor while a replacement is saved', async () => {
  const ctx = setupTest({ isConnected: true, provider: 'Kagi', fingerprint: '1a2b3c4d' });
  const gate = ctx.stub.hold('web.connect');

  const button = await ctx.page.findByRole('button', { name: 'Replace the key' });

  await ctx.user.click(button);
  await ctx.user.type(ctx.page.getByLabelText('Kagi API key'), 'first-draft{Enter}');
  await ctx.page.findByRole('button', { name: 'Saving…' });
  await ctx.user.type(ctx.page.getByLabelText('Kagi API key'), '-edited{Enter}');

  ctx.stub.updateValue('web.connection', {
    isConnected: true,
    provider: 'Kagi',
    fingerprint: 'aabbccdd',
  });

  gate.resolve();

  await ctx.page.findByText(/aabbccdd/u);

  expect(ctx.page.getByLabelText('Kagi API key')).toHaveValue('first-draft-edited');

  expect(ctx.readPresses()).toStrictEqual([
    { operation: 'web.connect', input: { key: 'first-draft' } },
  ]);
});

test('it returns to the saved key without removing it on Escape', async () => {
  const ctx = setupTest({ isConnected: true, provider: 'Kagi', fingerprint: 'aabbccdd' });

  const button = await ctx.page.findByRole('button', { name: 'Remove the key' });

  await ctx.user.click(button);
  await ctx.user.keyboard('{Escape}');

  expect(button).toHaveFocus();
  expect(ctx.readPresses()).toStrictEqual([]);
});

test('it keeps the new key for retry on a failed save and discards it on cancellation', async () => {
  const ctx = setupTest({ isConnected: true, provider: 'Kagi', fingerprint: 'fd12ac34' });

  ctx.stub.updateResult('web.connect', { kind: 'stopped', hasBegun: false });

  const replace = await ctx.page.findByRole('button', { name: 'Replace the key' });

  await ctx.user.click(replace);
  await ctx.user.type(ctx.page.getByLabelText('Kagi API key'), 'sand-piper{Enter}');
  await ctx.page.findByRole('alert');

  expect(ctx.page.getByLabelText('Kagi API key')).toHaveValue('sand-piper');

  await ctx.user.click(ctx.page.getByRole('button', { name: 'Cancel' }));
  await ctx.user.click(ctx.page.getByRole('button', { name: 'Replace the key' }));

  expect(ctx.page.getByLabelText('Kagi API key')).toHaveValue('');
  expect(ctx.page.queryByRole('alert')).toBeNull();
});
