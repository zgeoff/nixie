import { expect, mock, test } from 'bun:test';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { openPresses } from '../../system/act/open-presses.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { render } from '../../system/test-utils/render.tsx';
import { ConnectForm } from './connect-form.tsx';

test('it drops a key secret that got no answer once the form is gone', async () => {
  const user = userEvent.setup();
  const stub = buildStubNixie({}, { 'texts.connect': { kind: 'stopped', hasBegun: false } });

  const queryClient = new QueryClient();

  const page = render(
    <QueryClientProvider client={queryClient}>
      <ConnectForm number="+15550100002" />
    </QueryClientProvider>,
    { nixie: stub.nixie },
  );

  await user.type(page.getByLabelText('Account SID'), 'AC01');
  await user.type(page.getByLabelText('API key SID'), 'SK01');
  await user.type(page.getByLabelText('API key secret'), 'an-invented-secret');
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

test('it empties the key and closes once nixie has one you typed with spaces around it', async () => {
  const user = userEvent.setup();
  const stub = buildStubNixie({ 'texts.connect': { number: '+15550100002' } });
  const onClosed = mock<() => void>();

  const page = render(<ConnectForm number="+15550100002" onClosed={onClosed} />, {
    nixie: stub.nixie,
  });

  await user.type(page.getByLabelText('Account SID'), 'AC01');
  await user.type(page.getByLabelText('API key SID'), 'SK01');
  await user.type(page.getByLabelText('API key secret'), ' an-invented-secret ');
  await user.click(page.getByRole('button', { name: 'Save the key' }));

  await waitFor(() => {
    expect(onClosed).toHaveBeenCalledTimes(1);
  });

  expect(page.getByLabelText('Account SID')).toHaveValue('');
  expect(page.getByLabelText('API key SID')).toHaveValue('');
  expect(page.getByLabelText('API key secret')).toHaveValue('');
});

test('it stays open with a key you typed during a save', async () => {
  const user = userEvent.setup();
  const stub = buildStubNixie({ 'texts.connect': { number: '+15550100002' } });
  const onClosed = mock<() => void>();

  const page = render(<ConnectForm number="+15550100002" onClosed={onClosed} />, {
    nixie: stub.nixie,
  });

  const gate = stub.hold('texts.connect');
  const keyID = page.getByLabelText('API key SID');
  const secret = page.getByLabelText('API key secret');

  await user.type(page.getByLabelText('Account SID'), 'AC01');
  await user.type(keyID, 'SK01');
  await user.type(secret, 'an-invented-secret');
  await user.click(page.getByRole('button', { name: 'Save the key' }));
  await page.findByRole('button', { name: 'Saving…' });
  await user.clear(keyID);
  await user.type(keyID, 'SK02');
  await user.clear(secret);
  await user.type(secret, 'a-newer-secret');

  gate.resolve();

  await page.findByRole('button', { name: 'Save the key' });

  expect(page.getByLabelText('Account SID')).toHaveValue('AC01');
  expect(keyID).toHaveValue('SK02');
  expect(secret).toHaveValue('a-newer-secret');
  expect(onClosed).not.toHaveBeenCalled();
});

test('it stays open with a key SID you typed during a save, and drops the saved secret', async () => {
  const user = userEvent.setup();
  const stub = buildStubNixie({ 'texts.connect': { number: '+15550100002' } });
  const onClosed = mock<() => void>();

  const page = render(<ConnectForm number="+15550100002" onClosed={onClosed} />, {
    nixie: stub.nixie,
  });

  const gate = stub.hold('texts.connect');
  const keyID = page.getByLabelText('API key SID');

  await user.type(page.getByLabelText('Account SID'), 'AC01');
  await user.type(keyID, 'SK01');
  await user.type(page.getByLabelText('API key secret'), 'an-invented-secret');
  await user.click(page.getByRole('button', { name: 'Save the key' }));
  await page.findByRole('button', { name: 'Saving…' });
  await user.clear(keyID);
  await user.type(keyID, 'SK02');

  gate.resolve();

  await page.findByRole('button', { name: 'Save the key' });

  expect(keyID).toHaveValue('SK02');
  expect(page.getByLabelText('API key secret')).toHaveValue('');
  expect(onClosed).not.toHaveBeenCalled();
});
