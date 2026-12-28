import { expect, test } from 'bun:test';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { openPresses } from '../../system/act/open-presses.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { render } from '../../system/test-utils/render.tsx';
import { ProviderForm } from './provider-form.tsx';

test('it drops a key that got no answer once the form is gone', async () => {
  const user = userEvent.setup();

  const stub = buildStubNixie(
    { 'images.read-settings': { defaultProfile: 'first', profiles: {}, providers: [] } },
    { 'images.connect': { kind: 'stopped', hasBegun: false } },
  );

  const queryClient = new QueryClient();

  const page = render(
    <QueryClientProvider client={queryClient}>
      <ProviderForm provider={{ id: 'meadow', name: 'Meadow', isConnected: false }} />
    </QueryClientProvider>,
    { nixie: stub.nixie },
  );

  await user.type(page.getByLabelText('API key'), 'pear-pear-pear');
  await user.click(page.getByRole('button', { name: 'Save' }));
  await page.findByRole('alert');

  page.unmount();

  await waitFor(() => {
    expect({
      saves: queryClient.getMutationCache().getAll().length,
      presses: openPresses.get(stub.nixie),
    }).toStrictEqual({ saves: 0, presses: undefined });
  });
});

test('it empties the field once nixie has a key you typed with spaces around it', async () => {
  const user = userEvent.setup();

  const stub = buildStubNixie({
    'images.read-settings': { defaultProfile: 'first', profiles: {}, providers: [] },
    'images.connect': null,
  });

  const page = render(
    <ProviderForm provider={{ id: 'meadow', name: 'Meadow', isConnected: false }} />,
    { nixie: stub.nixie },
  );

  const field = page.getByLabelText('API key');

  await user.type(field, ' pear-pear-pear ');
  await user.click(page.getByRole('button', { name: 'Save' }));

  await waitFor(() => {
    expect(field).toHaveValue('');
  });
});

test('it keeps a key you typed during a save', async () => {
  const user = userEvent.setup();

  const stub = buildStubNixie({
    'images.read-settings': { defaultProfile: 'first', profiles: {}, providers: [] },
    'images.connect': null,
  });

  const page = render(
    <ProviderForm provider={{ id: 'meadow', name: 'Meadow', isConnected: false }} />,
    { nixie: stub.nixie },
  );

  const gate = stub.hold('images.connect');
  const field = page.getByLabelText('API key');
  const save = page.getByRole('button', { name: 'Save' });

  await user.type(field, 'pear-pear-pear');
  await user.click(save);

  await waitFor(() => {
    expect(save).toBeDisabled();
  });

  await user.clear(field);
  await user.type(field, 'plum-plum-plum');

  gate.resolve();

  await waitFor(() => {
    expect(save).toBeEnabled();
  });

  expect(field).toHaveValue('plum-plum-plum');
});
