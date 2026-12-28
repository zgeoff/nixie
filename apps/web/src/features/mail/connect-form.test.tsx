import { expect, test } from 'bun:test';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { openPresses } from '../../system/act/open-presses.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { render } from '../../system/test-utils/render.tsx';
import { ConnectForm } from './connect-form.tsx';

test('it drops a token that got no answer once the form is gone', async () => {
  const user = userEvent.setup();
  const stub = buildStubNixie({}, { 'mail.connect': { kind: 'stopped', hasBegun: false } });

  const queryClient = new QueryClient();

  const page = render(
    <QueryClientProvider client={queryClient}>
      <ConnectForm />
    </QueryClientProvider>,
    { nixie: stub.nixie },
  );

  await user.type(page.getByLabelText('Address'), 'nixie@mail.example');
  await user.type(page.getByLabelText('API token'), 'pear-tree-gate');
  await user.click(page.getByRole('button', { name: 'Connect' }));
  await page.findByRole('alert');

  page.unmount();

  await waitFor(() => {
    expect({
      saves: queryClient.getMutationCache().getAll().length,
      presses: openPresses.get(stub.nixie),
    }).toStrictEqual({ saves: 0, presses: undefined });
  });
});

test('it empties the token once nixie has one you typed with spaces around it', async () => {
  const user = userEvent.setup();
  const stub = buildStubNixie({ 'mail.connect': { mailboxID: 'mailbox-1' } });
  const page = render(<ConnectForm />, { nixie: stub.nixie });
  const token = page.getByLabelText('API token');

  await user.type(page.getByLabelText('Address'), 'nixie@mail.example');
  await user.type(token, ' pear-tree-gate ');
  await user.click(page.getByRole('button', { name: 'Connect' }));

  await waitFor(() => {
    expect(token).toHaveValue('');
  });
});

test('it keeps a token you typed during a save', async () => {
  const user = userEvent.setup();
  const stub = buildStubNixie({ 'mail.connect': { mailboxID: 'mailbox-1' } });
  const page = render(<ConnectForm />, { nixie: stub.nixie });
  const gate = stub.hold('mail.connect');
  const token = page.getByLabelText('API token');

  await user.type(page.getByLabelText('Address'), 'nixie@mail.example');
  await user.type(token, 'pear-tree-gate');
  await user.click(page.getByRole('button', { name: 'Connect' }));
  await page.findByRole('button', { name: 'Connecting…' });
  await user.clear(token);
  await user.type(token, 'plum-tree-gate');

  gate.resolve();

  await page.findByRole('button', { name: 'Connect' });

  expect(token).toHaveValue('plum-tree-gate');
});
