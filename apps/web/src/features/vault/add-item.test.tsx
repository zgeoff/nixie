import { expect, onTestFinished, test } from 'bun:test';
import { QueryClient, QueryClientProvider, QueryObserver } from '@tanstack/react-query';
import { waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { render } from '../../system/test-utils/render.tsx';
import { AddItem } from './add-item.tsx';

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
