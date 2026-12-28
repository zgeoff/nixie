import { expect, test } from 'bun:test';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { openPresses } from '../../system/act/open-presses.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { render } from '../../system/test-utils/render.tsx';
import { ClientForm } from './client-form.tsx';

test('it drops a client secret that got no answer once the form is gone', async () => {
  const user = userEvent.setup();
  const stub = buildStubNixie({}, { 'google.set-client': { kind: 'stopped', hasBegun: false } });

  const queryClient = new QueryClient();

  const page = render(
    <QueryClientProvider client={queryClient}>
      <ClientForm
        setup={{
          returnURL: 'https://nixie.example/sign-in/return',
          origin: 'https://nixie.example',
          clientID: null,
        }}
      />
    </QueryClientProvider>,
    { nixie: stub.nixie },
  );

  await user.type(page.getByLabelText('Client ID'), 'pear.apps.googleusercontent.com');
  await user.type(page.getByLabelText('Client secret'), 'plum-plum-plum');
  await user.click(page.getByRole('button', { name: 'Save the client' }));
  await page.findByRole('alert');

  page.unmount();

  await waitFor(() => {
    expect({
      saves: queryClient.getMutationCache().getAll().length,
      presses: openPresses.get(stub.nixie),
    }).toStrictEqual({ saves: 0, presses: undefined });
  });
});

test('it empties the secret once nixie has one you typed with spaces around it', async () => {
  const user = userEvent.setup();
  const stub = buildStubNixie({ 'google.set-client': { clientID: 'pear.example' } });

  const page = render(
    <ClientForm
      setup={{
        returnURL: 'https://nixie.example/sign-in/return',
        origin: 'https://nixie.example',
        clientID: null,
      }}
    />,
    { nixie: stub.nixie },
  );

  const secret = page.getByLabelText('Client secret');

  await user.type(page.getByLabelText('Client ID'), 'pear.example');
  await user.type(secret, ' plum-plum-plum ');
  await user.click(page.getByRole('button', { name: 'Save the client' }));

  await waitFor(() => {
    expect(secret).toHaveValue('');
  });
});

test('it keeps a secret you typed during a save', async () => {
  const user = userEvent.setup();
  const stub = buildStubNixie({ 'google.set-client': { clientID: 'pear.example' } });

  const page = render(
    <ClientForm
      setup={{
        returnURL: 'https://nixie.example/sign-in/return',
        origin: 'https://nixie.example',
        clientID: null,
      }}
    />,
    { nixie: stub.nixie },
  );

  const gate = stub.hold('google.set-client');
  const secret = page.getByLabelText('Client secret');

  await user.type(page.getByLabelText('Client ID'), 'pear.example');
  await user.type(secret, 'plum-plum-plum');
  await user.click(page.getByRole('button', { name: 'Save the client' }));
  await page.findByRole('button', { name: 'Saving…' });
  await user.clear(secret);
  await user.type(secret, 'quince-quince');

  gate.resolve();

  await page.findByRole('button', { name: 'Save the client' });

  expect(secret).toHaveValue('quince-quince');
});
