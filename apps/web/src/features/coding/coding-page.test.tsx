import { expect, test } from 'bun:test';
import { waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { render } from '../../system/test-utils/render.tsx';
import { CodingPage } from './coding-page.tsx';
import type { ConnectedService } from './types.ts';

function setupTest(canConnect: boolean, service: ConnectedService | null) {
  const stub = buildStubNixie({
    'coding.read-service': { canConnect, service },
    'coding.connect': { serviceID: 'service-1' },
    'coding.disconnect': { letGo: 2 },
  });

  return {
    user: userEvent.setup(),
    page: render(<CodingPage />, { nixie: stub.nixie }),
    readPresses: () =>
      stub.calls
        .filter((call) => call.clientActionID !== undefined)
        .map((call) => ({ operation: call.operation, input: call.input })),
  };
}

test('it connects a service with the machines you list, then takes the key off the page', async () => {
  const ctx = setupTest(true, null);

  const address = await ctx.page.findByLabelText('Address');

  await ctx.user.type(address, 'https://coding.example');
  await ctx.user.type(ctx.page.getByLabelText('Key'), 'pear-pear-pear');

  await ctx.user.type(
    ctx.page.getByLabelText('Machines, the usual one first'),
    'studio/default, attic/default',
  );

  await ctx.user.click(ctx.page.getByRole('button', { name: 'Save' }));
  await ctx.page.findByText('Saved.');

  expect({
    presses: ctx.readPresses(),
    key: ctx.page.queryByDisplayValue('pear-pear-pear'),
    disconnect: ctx.page.queryByRole('button', { name: 'Disconnect' }),
  }).toStrictEqual({
    presses: [
      {
        operation: 'coding.connect',
        input: {
          url: 'https://coding.example',
          key: 'pear-pear-pear',
          principal: 'nixie',
          targets: ['studio/default', 'attic/default'],
        },
      },
    ],
    key: null,
    disconnect: null,
  });
});

test('it asks for a new key once the service refused the one it has', async () => {
  const ctx = setupTest(true, {
    url: 'https://coding.example/',
    within: null,
    targets: ['studio/default'],
    agent: null,
    principal: 'nixie',
    keyRefused: 'it does not take this key',
  });

  const alert = await ctx.page.findByRole('alert');

  expect(alert).toHaveTextContent(
    'The service refused the key: it does not take this key. Paste a new key.',
  );
});

test('it disconnects on a second press', async () => {
  const ctx = setupTest(true, {
    url: 'https://coding.example/',
    within: null,
    targets: ['studio/default'],
    agent: null,
    principal: 'nixie',
    keyRefused: null,
  });

  const disconnect = await ctx.page.findByRole('button', { name: 'Disconnect' });

  await ctx.user.click(disconnect);
  await ctx.user.click(ctx.page.getByRole('button', { name: 'Disconnect it' }));

  await waitFor(() => {
    expect(ctx.readPresses()).toStrictEqual([{ operation: 'coding.disconnect', input: {} }]);
  });
});

test('it shows no form when this nixie has no way to a coding service', async () => {
  const ctx = setupTest(false, null);

  await ctx.page.findByText('This nixie has no way to reach a coding service.');

  expect(ctx.page.queryByRole('form')).toBeNull();
});
