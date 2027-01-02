import { expect, onTestFinished, test } from 'bun:test';
import { QueryClient, QueryClientProvider, QueryObserver } from '@tanstack/react-query';
import { waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { render } from '../../system/test-utils/render.tsx';
import { AddItem } from './add-item.tsx';

test.each([
  { field: 'label', shown: 'Card label', message: 'Use at most 200 characters.' },
  { field: 'number', shown: 'Card number', message: 'Check the card number.' },
])('it says in its own field why nixie refused the $field of a card', async (row) => {
  const stub = buildStubNixie({});

  stub.updateResult('vault.add', {
    kind: 'invalid',
    issues: [{ path: [row.field], message: row.message }],
  });

  const user = userEvent.setup();

  const page = render(
    <AddItem groups={[{ groupID: 'home', name: 'Home', isDefault: true }]} takesCards />,
    { nixie: stub.nixie },
  );

  await user.click(page.getByRole('button', { name: 'Add an item' }));
  await user.click(page.getByRole('button', { name: 'Card' }));
  await user.type(page.getByLabelText('Card label'), 'Everyday card');
  await user.type(page.getByLabelText('Card number'), '4000001234567899');
  await user.type(page.getByLabelText('Expiry'), '04/31');
  await user.type(page.getByLabelText('Security code'), '472');
  await user.click(page.getByRole('button', { name: 'Add card' }));

  await waitFor(() => {
    expect(page.getByLabelText(row.shown)).toHaveAccessibleDescription(row.message);
  });

  expect(page.queryByText('The card was not added.', { exact: false })).toBeNull();
});

test('it says that the card was not added when a field with no words of its own was refused', async () => {
  const stub = buildStubNixie({});

  stub.updateResult('vault.add', {
    kind: 'invalid',
    issues: [{ path: ['groupID'], message: 'Choose a group.' }],
  });

  const user = userEvent.setup();

  const page = render(
    <AddItem groups={[{ groupID: 'home', name: 'Home', isDefault: true }]} takesCards />,
    { nixie: stub.nixie },
  );

  await user.click(page.getByRole('button', { name: 'Add an item' }));
  await user.click(page.getByRole('button', { name: 'Card' }));
  await user.type(page.getByLabelText('Card label'), 'Everyday card');
  await user.type(page.getByLabelText('Card number'), '4000001234567899');
  await user.type(page.getByLabelText('Expiry'), '04/31');
  await user.type(page.getByLabelText('Security code'), '472');
  await user.click(page.getByRole('button', { name: 'Add card' }));

  await expect(page.findByRole('alert')).resolves.toHaveTextContent('The card was not added.');
});

test('it leaves no copy of a password that got no answer once the form is gone', async () => {
  const stub = buildStubNixie({});

  stub.updateResult('vault.add', { kind: 'stopped', hasBegun: false });

  const user = userEvent.setup();

  const queryClient = new QueryClient();

  // the list never finishes reading itself again
  const list = new QueryObserver(queryClient, {
    queryKey: buildOperationKey('vault.read-entries'),
    queryFn: () => new Promise(() => {}),
  });

  onTestFinished(list.subscribe(() => {}));

  const page = render(
    <QueryClientProvider client={queryClient}>
      <AddItem groups={[{ groupID: 'home', name: 'Home', isDefault: true }]} takesCards={false} />
    </QueryClientProvider>,
    { nixie: stub.nixie },
  );

  await user.click(page.getByRole('button', { name: 'Add an item' }));
  await user.type(page.getByLabelText('Label'), 'Cedar');
  await user.type(page.getByLabelText(/^Site/u), 'https://cedar.example');
  await user.type(page.getByLabelText('Password'), 'inert text');
  await user.click(page.getByRole('button', { name: 'Add entry' }));
  await page.findByRole('alert');

  page.unmount();

  await waitFor(() => {
    expect(queryClient.getMutationCache().getAll()).toStrictEqual([]);
  });
});
