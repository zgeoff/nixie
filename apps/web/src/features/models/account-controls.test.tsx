import { expect, test } from 'bun:test';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { renderWithRouter } from '../../system/test-utils/render-with-router.tsx';
import { AccountControls } from './account-controls.tsx';
import { buildMockConnection } from './test-utils/build-mock-connection.ts';
import { buildMockProvider } from './test-utils/build-mock-provider.ts';

function setupTest() {
  const stub = buildStubNixie({
    'models.read': {
      providers: [buildMockProvider()],
      connections: [
        buildMockConnection({ permissions: ['conversation'] }),
        buildMockConnection({ connectionID: 'arch', label: 'Arch', state: 'ended' }),
      ],
      conversation: {
        choice: { provider: 'orchard', connectionID: 'grove', model: 'pear-1', effort: 'medium' },
        waiting: null,
      },
      small: null,
      agentModels: {},
      contextWindows: { conversation: null },
      copies: null,
      issues: [],
    },
  });

  return { nixie: stub.nixie };
}

test('it shows the switch of the account that runs the conversation, by its name', async () => {
  const ctx = setupTest();

  const page = renderWithRouter(
    <AccountControls account="conversation" purpose="conversation" />,
    ctx,
  );

  const use = await page.findByRole('switch', { name: 'Conversation for Grove' });

  expect(use).toBeChecked();
  expect(use).toHaveAccessibleDescription(/Send the conversation and attachments/u);
});

test('it links to an account that is not connected, whose use it can’t turn on', async () => {
  const ctx = setupTest();

  const page = renderWithRouter(
    <AccountControls account={{ connectionID: 'arch' }} purpose="conversation" />,
    ctx,
  );

  const use = await page.findByRole('switch', { name: 'Conversation for Arch' });

  expect(use).toBeDisabled();

  expect(page.getByRole('link', { name: 'Arch' })).toHaveAttribute(
    'href',
    '/model-providers?account=arch',
  );
});
