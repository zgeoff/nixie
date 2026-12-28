import { expect, mock, test } from 'bun:test';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { openPresses } from '../../system/act/open-presses.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { render } from '../../system/test-utils/render.tsx';
import { ConnectForm } from './connect-form.tsx';

function setupTest() {
  return {
    user: userEvent.setup(),
    stub: buildStubNixie({}),
    queryClient: new QueryClient(),
    onClosed: mock<() => void>(),
  };
}

test('it drops a key secret that got no answer once the form is gone', async () => {
  const ctx = setupTest();

  ctx.stub.updateResult('texts.connect', { kind: 'stopped', hasBegun: false });

  const page = render(
    <QueryClientProvider client={ctx.queryClient}>
      <ConnectForm number="+15550100002" />
    </QueryClientProvider>,
    { nixie: ctx.stub.nixie },
  );

  await ctx.user.type(page.getByLabelText('Account SID'), 'AC01');
  await ctx.user.type(page.getByLabelText('API key SID'), 'SK01');
  await ctx.user.type(page.getByLabelText('API key secret'), 'an-invented-secret');
  await ctx.user.click(page.getByRole('button', { name: 'Save the key' }));
  await page.findByRole('alert');

  page.unmount();

  await waitFor(() => {
    expect({
      saves: ctx.queryClient.getMutationCache().getAll().length,
      presses: openPresses.get(ctx.stub.nixie),
    }).toStrictEqual({ saves: 0, presses: undefined });
  });
});

test('it empties the key and closes once nixie has one you typed with spaces around it', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('texts.connect', { number: '+15550100002' });

  const page = render(
    <QueryClientProvider client={ctx.queryClient}>
      <ConnectForm number="+15550100002" onClosed={ctx.onClosed} />
    </QueryClientProvider>,
    { nixie: ctx.stub.nixie },
  );

  await ctx.user.type(page.getByLabelText('Account SID'), 'AC01');
  await ctx.user.type(page.getByLabelText('API key SID'), 'SK01');
  await ctx.user.type(page.getByLabelText('API key secret'), ' an-invented-secret ');
  await ctx.user.click(page.getByRole('button', { name: 'Save the key' }));

  await waitFor(() => {
    expect(ctx.onClosed).toHaveBeenCalledTimes(1);
  });

  expect(page.getByLabelText('Account SID')).toHaveValue('');
  expect(page.getByLabelText('API key SID')).toHaveValue('');
  expect(page.getByLabelText('API key secret')).toHaveValue('');
});

test('it stays open with a key you typed during a save', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('texts.connect', { number: '+15550100002' });

  const page = render(
    <QueryClientProvider client={ctx.queryClient}>
      <ConnectForm number="+15550100002" onClosed={ctx.onClosed} />
    </QueryClientProvider>,
    { nixie: ctx.stub.nixie },
  );

  const gate = ctx.stub.hold('texts.connect');
  const keyID = page.getByLabelText('API key SID');
  const secret = page.getByLabelText('API key secret');

  await ctx.user.type(page.getByLabelText('Account SID'), 'AC01');
  await ctx.user.type(keyID, 'SK01');
  await ctx.user.type(secret, 'an-invented-secret');
  await ctx.user.click(page.getByRole('button', { name: 'Save the key' }));
  await page.findByRole('button', { name: 'Saving…' });
  await ctx.user.clear(keyID);
  await ctx.user.type(keyID, 'SK02');
  await ctx.user.clear(secret);
  await ctx.user.type(secret, 'a-newer-secret');

  gate.resolve();

  await page.findByRole('button', { name: 'Save the key' });

  expect(page.getByLabelText('Account SID')).toHaveValue('AC01');
  expect(keyID).toHaveValue('SK02');
  expect(secret).toHaveValue('a-newer-secret');
  expect(ctx.onClosed).not.toHaveBeenCalled();
});

test('it stays open with a key SID you typed during a save, and drops the saved secret', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('texts.connect', { number: '+15550100002' });

  const page = render(
    <QueryClientProvider client={ctx.queryClient}>
      <ConnectForm number="+15550100002" onClosed={ctx.onClosed} />
    </QueryClientProvider>,
    { nixie: ctx.stub.nixie },
  );

  const gate = ctx.stub.hold('texts.connect');
  const keyID = page.getByLabelText('API key SID');

  await ctx.user.type(page.getByLabelText('Account SID'), 'AC01');
  await ctx.user.type(keyID, 'SK01');
  await ctx.user.type(page.getByLabelText('API key secret'), 'an-invented-secret');
  await ctx.user.click(page.getByRole('button', { name: 'Save the key' }));
  await page.findByRole('button', { name: 'Saving…' });
  await ctx.user.clear(keyID);
  await ctx.user.type(keyID, 'SK02');

  gate.resolve();

  await page.findByRole('button', { name: 'Save the key' });

  expect(keyID).toHaveValue('SK02');
  expect(page.getByLabelText('API key secret')).toHaveValue('');
  expect(ctx.onClosed).not.toHaveBeenCalled();
});
