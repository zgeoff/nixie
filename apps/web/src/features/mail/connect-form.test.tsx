import { expect, test } from 'bun:test';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { openPresses } from '../../system/act/open-presses.ts';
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

test('it drops a token that got no answer once the form is gone', async () => {
  const ctx = setupTest();

  ctx.stub.updateResult('mail.connect', { kind: 'stopped', hasBegun: false });

  await ctx.user.type(ctx.page.getByLabelText('Address'), 'nixie@mail.example');
  await ctx.user.type(ctx.page.getByLabelText('API token'), 'pear-tree-gate');
  await ctx.user.click(ctx.page.getByRole('button', { name: 'Connect' }));
  await ctx.page.findByRole('alert');

  ctx.page.unmount();

  await waitFor(() => {
    expect({
      saves: ctx.queryClient.getMutationCache().getAll().length,
      presses: openPresses.get(ctx.stub.nixie),
    }).toStrictEqual({ saves: 0, presses: undefined });
  });
});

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

test('it keeps a token you typed during a save', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('mail.connect', { mailboxID: 'mailbox-1' });

  const gate = ctx.stub.hold('mail.connect');
  const token = ctx.page.getByLabelText('API token');

  await ctx.user.type(ctx.page.getByLabelText('Address'), 'nixie@mail.example');
  await ctx.user.type(token, 'pear-tree-gate');
  await ctx.user.click(ctx.page.getByRole('button', { name: 'Connect' }));
  await ctx.page.findByRole('button', { name: 'Connecting…' });
  await ctx.user.clear(token);
  await ctx.user.type(token, 'plum-tree-gate');

  gate.resolve();

  await ctx.page.findByRole('button', { name: 'Connect' });

  expect(token).toHaveValue('plum-tree-gate');
});
