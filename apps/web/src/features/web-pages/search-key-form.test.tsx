import { expect, test } from 'bun:test';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { openPresses } from '../../system/act/open-presses.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { render } from '../../system/test-utils/render.tsx';
import { SearchKeyForm } from './search-key-form.tsx';

test('it drops a key that got no answer once the form is gone', async () => {
  const user = userEvent.setup();
  const stub = buildStubNixie({}, { 'web.connect': { kind: 'stopped', hasBegun: false } });

  const queryClient = new QueryClient();

  const page = render(
    <QueryClientProvider client={queryClient}>
      <SearchKeyForm connection={{ isConnected: false, provider: 'Kagi', fingerprint: null }} />
    </QueryClientProvider>,
    { nixie: stub.nixie },
  );

  await user.type(page.getByLabelText('Key'), 'pear-pear-pear');
  await user.click(page.getByRole('button', { name: 'Save the key' }));
  await page.findByRole('alert');

  page.unmount();

  await waitFor(() => {
    expect({
      saves: queryClient.getMutationCache().getAll().length,
      presses: openPresses.get(stub.nixie),
    }).toStrictEqual({ saves: 0, presses: undefined });
  });
});

test('it empties the field once nixie has the key', async () => {
  const user = userEvent.setup();
  const stub = buildStubNixie({ 'web.connect': { isReplaced: false } });

  const page = render(
    <SearchKeyForm connection={{ isConnected: false, provider: 'Kagi', fingerprint: null }} />,
    { nixie: stub.nixie },
  );

  const field = page.getByLabelText('Key');

  await user.type(field, 'pear-pear-pear');
  await user.click(page.getByRole('button', { name: 'Save the key' }));

  await waitFor(() => {
    expect(field).toHaveValue('');
  });
});

test('it keeps a key you typed during a save', async () => {
  const user = userEvent.setup();
  const stub = buildStubNixie({ 'web.connect': { isReplaced: false } });

  const page = render(
    <SearchKeyForm connection={{ isConnected: false, provider: 'Kagi', fingerprint: null }} />,
    { nixie: stub.nixie },
  );

  const gate = stub.hold('web.connect');
  const field = page.getByLabelText('Key');

  await user.type(field, 'pear-pear-pear');
  await user.click(page.getByRole('button', { name: 'Save the key' }));
  await page.findByRole('button', { name: 'Saving…' });
  await user.clear(field);
  await user.type(field, 'plum-plum-plum');

  gate.resolve();

  await page.findByRole('button', { name: 'Save the key' });

  expect(field).toHaveValue('plum-plum-plum');
});
