import { expect, test } from 'bun:test';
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
