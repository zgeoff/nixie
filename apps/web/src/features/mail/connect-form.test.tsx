import { expect, test } from 'bun:test';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { openPresses } from '../../system/act/open-presses.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { render } from '../../system/test-utils/render.tsx';
import { ConnectForm } from './connect-form.tsx';

test('it drops a token that got no answer once the form is gone', async () => {
  const user = userEvent.setup();
  const stub = buildStubNixie({}, { 'mail.connect': { kind: 'stopped', hasBegun: false } });

  const queryClient = new QueryClient();

  const page = render(
    <QueryClientProvider client={queryClient}>
      <ConnectForm />
    </QueryClientProvider>,
    { nixie: stub.nixie },
  );

  await user.type(page.getByLabelText('Address'), 'nixie@mail.example');
  await user.type(page.getByLabelText('API token'), 'pear-tree-gate');
  await user.click(page.getByRole('button', { name: 'Connect' }));
  await page.findByRole('alert');

  page.unmount();

  await waitFor(() => {
    expect({
      saves: queryClient.getMutationCache().getAll().length,
      presses: openPresses.get(stub.nixie),
    }).toStrictEqual({ saves: 0, presses: undefined });
  });
});
