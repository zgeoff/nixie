import { expect, test } from 'bun:test';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { openPresses } from '../../system/act/open-presses.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { render } from '../../system/test-utils/render.tsx';
import { ClientForm } from './client-form.tsx';

function setupTest() {
  return { user: userEvent.setup(), stub: buildStubNixie({}), queryClient: new QueryClient() };
}

test('it drops a client secret that got no answer once the form is gone', async () => {
  const ctx = setupTest();

  ctx.stub.updateResult('google.set-client', { kind: 'stopped', hasBegun: false });

  const page = render(
    <QueryClientProvider client={ctx.queryClient}>
      <ClientForm
        setup={{
          returnURL: 'https://nixie.example/sign-in/return',
          origin: 'https://nixie.example',
          clientID: null,
        }}
      />
    </QueryClientProvider>,
    { nixie: ctx.stub.nixie },
  );

  await ctx.user.type(page.getByLabelText('Client ID'), 'pear.apps.googleusercontent.com');
  await ctx.user.type(page.getByLabelText('Client secret'), 'plum-plum-plum');
  await ctx.user.click(page.getByRole('button', { name: 'Save the client' }));
  await page.findByRole('alert');

  page.unmount();

  await waitFor(() => {
    expect({
      saves: ctx.queryClient.getMutationCache().getAll().length,
      presses: openPresses.get(ctx.stub.nixie),
    }).toStrictEqual({ saves: 0, presses: undefined });
  });
});

test('it empties the secret once nixie has one you typed with spaces around it', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('google.set-client', { clientID: 'pear.example' });

  const page = render(
    <QueryClientProvider client={ctx.queryClient}>
      <ClientForm
        setup={{
          returnURL: 'https://nixie.example/sign-in/return',
          origin: 'https://nixie.example',
          clientID: null,
        }}
      />
    </QueryClientProvider>,
    { nixie: ctx.stub.nixie },
  );

  const secret = page.getByLabelText('Client secret');

  await ctx.user.type(page.getByLabelText('Client ID'), 'pear.example');
  await ctx.user.type(secret, ' plum-plum-plum ');
  await ctx.user.click(page.getByRole('button', { name: 'Save the client' }));

  await waitFor(() => {
    expect(secret).toHaveValue('');
  });
});

test('it keeps a secret you typed during a save', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('google.set-client', { clientID: 'pear.example' });

  const page = render(
    <QueryClientProvider client={ctx.queryClient}>
      <ClientForm
        setup={{
          returnURL: 'https://nixie.example/sign-in/return',
          origin: 'https://nixie.example',
          clientID: null,
        }}
      />
    </QueryClientProvider>,
    { nixie: ctx.stub.nixie },
  );

  const gate = ctx.stub.hold('google.set-client');
  const secret = page.getByLabelText('Client secret');

  await ctx.user.type(page.getByLabelText('Client ID'), 'pear.example');
  await ctx.user.type(secret, 'plum-plum-plum');
  await ctx.user.click(page.getByRole('button', { name: 'Save the client' }));
  await page.findByRole('button', { name: 'Saving…' });
  await ctx.user.clear(secret);
  await ctx.user.type(secret, 'quince-quince');

  gate.resolve();

  await page.findByRole('button', { name: 'Save the client' });

  expect(secret).toHaveValue('quince-quince');
});
