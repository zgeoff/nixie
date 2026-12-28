import { expect, test } from 'bun:test';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook } from '@testing-library/react';
import { waitFor } from '@zgeoff/testing';
import type { PropsWithChildren, ReactNode } from 'react';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { NixieClientContext } from '../../system/utils/nixie-client-context.ts';
import { buildMockModel } from './test-utils/build-mock-model.ts';
import { buildMockProvider } from './test-utils/build-mock-provider.ts';
import { useConnectedModelChoices } from './use-connected-model-choices.ts';

function setupTest() {
  const stub = buildStubNixie({
    'models.read': {
      providers: [
        buildMockProvider(),
        buildMockProvider({
          id: 'quarry',
          name: 'The quarry',
          state: 'connected',
          models: [buildMockModel({ id: 'pebble', name: 'Pebble' })],
        }),
      ],
      conversation: { choice: null, waiting: null },
      task: { choice: null, waiting: null },
      small: null,
      taskModels: {},
      contextWindows: { conversation: null, task: null },
      copies: null,
      issues: [],
    },
  });

  const queryClient = new QueryClient();

  const wrapper = (props: PropsWithChildren): ReactNode => (
    <QueryClientProvider client={queryClient}>
      <NixieClientContext value={stub.nixie}>{props.children}</NixieClientContext>
    </QueryClientProvider>
  );

  return { renderChoices: () => renderHook(useConnectedModelChoices, { wrapper }) };
}

test('it offers the models of each provider that is connected, and no other', async () => {
  const ctx = setupTest();
  const rendered = ctx.renderChoices();

  await waitFor(() => {
    expect(rendered.result.current).toStrictEqual([
      { provider: 'quarry', model: 'pebble', name: 'Pebble (The quarry)' },
    ]);
  });
});
