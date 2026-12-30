import { expect, test } from 'bun:test';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { render } from '../../system/test-utils/render.tsx';
import { ProviderForm } from './provider-form.tsx';

function setupTest() {
  return { user: userEvent.setup(), stub: buildStubNixie({}), queryClient: new QueryClient() };
}

test('it empties the field once nixie has a key you typed with spaces around it', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('images.read-settings', {
    defaultProfile: 'first',
    profiles: {},
    providers: [],
  });

  ctx.stub.updateValue('images.connect', null);

  const page = render(
    <QueryClientProvider client={ctx.queryClient}>
      <ProviderForm provider={{ id: 'meadow', name: 'Meadow', isConnected: false }} />
    </QueryClientProvider>,
    { nixie: ctx.stub.nixie },
  );

  const field = page.getByLabelText('API key');

  await ctx.user.type(field, ' pear-pear-pear ');
  await ctx.user.click(page.getByRole('button', { name: 'Save' }));

  await waitFor(() => {
    expect(field).toHaveValue('');
  });
});
