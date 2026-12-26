import { expect, test } from 'bun:test';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { openPresses } from '../../system/act/open-presses.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { render } from '../../system/test-utils/render.tsx';
import { KeySection } from './key-section.tsx';
import { buildMockCallsRead } from './test-utils/build-mock-calls-read.ts';

test('it drops a key that got no answer once the form is gone', async () => {
  const user = userEvent.setup();
  const stub = buildStubNixie({}, { 'calls.connect': { kind: 'stopped', hasBegun: false } });

  const queryClient = new QueryClient();

  const page = render(
    <QueryClientProvider client={queryClient}>
      <KeySection read={buildMockCallsRead({ isConnected: false })} />
    </QueryClientProvider>,
    { nixie: stub.nixie },
  );

  await user.type(page.getByLabelText('Key'), 'spk-invented');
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
