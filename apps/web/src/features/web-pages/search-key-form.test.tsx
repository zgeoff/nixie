import { expect, test } from 'bun:test';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { render } from '../../system/test-utils/render.tsx';
import { SearchKeyForm } from './search-key-form.tsx';

function setupTest() {
  return { user: userEvent.setup(), stub: buildStubNixie({}), queryClient: new QueryClient() };
}

test('it empties the field once nixie has the key', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('web.connect', { isReplaced: false });

  const page = render(
    <QueryClientProvider client={ctx.queryClient}>
      <SearchKeyForm connection={{ isConnected: false, provider: 'Kagi', fingerprint: null }} />
    </QueryClientProvider>,
    { nixie: ctx.stub.nixie },
  );

  const field = page.getByLabelText('Key');

  await ctx.user.type(field, 'pear-pear-pear');
  await ctx.user.click(page.getByRole('button', { name: 'Save the key' }));

  await waitFor(() => {
    expect(field).toHaveValue('');
  });
});

test('it dismisses removal when another device replaces the key', async () => {
  const ctx = setupTest();
  const connection = { provider: 'Kagi', isConnected: true, fingerprint: '11223344' };
  const page = render(<SearchKeyForm connection={connection} />, { nixie: ctx.stub.nixie });

  await ctx.user.click(page.getByRole('button', { name: 'Remove the key' }));

  page.rerender(<SearchKeyForm connection={{ ...connection, fingerprint: '99887766' }} />);

  expect(page.queryByRole('button', { name: 'Remove it' })).toBeNull();
});
