import { expect, test } from 'bun:test';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { render } from '../../system/test-utils/render.tsx';
import { ConnectForm } from './connect-form.tsx';

function setupTest() {
  const user = userEvent.setup();
  const stub = buildStubNixie({});

  const queryClient = new QueryClient();

  const page = render(
    <QueryClientProvider client={queryClient}>
      <ConnectForm />
    </QueryClientProvider>,
    { nixie: stub.nixie },
  );

  return { user, stub, queryClient, page };
}

test('it empties the token once nixie has one you typed with spaces around it', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('mail.connect', { mailboxID: 'mailbox-1' });

  const token = ctx.page.getByLabelText('API token');

  await ctx.user.type(ctx.page.getByLabelText('Address'), 'nixie@mail.example');
  await ctx.user.type(token, ' pear-tree-gate ');
  await ctx.user.click(ctx.page.getByRole('button', { name: 'Connect' }));

  await waitFor(() => {
    expect(token).toHaveValue('');
  });
});
