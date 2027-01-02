import { expect, test } from 'bun:test';
import { userEvent } from '@testing-library/user-event';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { reconnectBrowser } from '../../system/test-utils/reconnect-browser.ts';
import { render } from '../../system/test-utils/render.tsx';
import { AccountPicker } from './account-picker.tsx';
import { buildMockConnection } from './test-utils/build-mock-connection.ts';
import { buildMockProvider } from './test-utils/build-mock-provider.ts';

function setupTest() {
  const providers = ['orchard', 'glen'].map((id) =>
    buildMockProvider({
      id,
      name: id,
      purposes: [
        {
          id: 'recordings',
          origin: `https://${id}.test`,
          disclosure: 'Send the recording.',
          allowOperation: 'models.allow',
          models: [`${id}-ear`],
        },
      ],
    }),
  );

  const stub = buildStubNixie({
    'models.read': {
      providers,
      connections: [
        buildMockConnection(),
        buildMockConnection({ connectionID: 'canopy', label: 'Canopy' }),
        buildMockConnection({ connectionID: 'arch', label: 'Arch', provider: 'glen' }),
      ],
      conversation: { choice: null, waiting: null },
      small: null,
      agentModels: {},
      contextWindows: { conversation: null },
      copies: null,
      issues: [],
    },
  });

  const choices: unknown[] = [];

  const page = render(
    <AccountPicker
      purpose="recordings"
      connectionID="grove"
      onPick={(...picked) => {
        choices.push(picked);
      }}
    />,
    { nixie: stub.nixie },
  );

  return { user: userEvent.setup(), stub, page, choices };
}

test('it suggests a new model only when the chosen account uses a different provider', async () => {
  const ctx = setupTest();

  await ctx.page.findByRole('option', { name: /Canopy/u });

  const selector = ctx.page.getByRole('combobox', { name: 'Account' });

  await ctx.user.selectOptions(selector, 'canopy');
  await ctx.user.selectOptions(selector, 'arch');

  expect(ctx.choices).toStrictEqual([
    ['canopy', 'orchard', null],
    ['arch', 'glen', 'glen-ear'],
  ]);
});

test('it says that the accounts did not load in place of an empty list, and loads them on a press', async () => {
  const stub = buildStubNixie({});

  const page = render(
    <AccountPicker purpose="recordings" connectionID={null} onPick={() => {}} />,
    { nixie: stub.nixie },
  );

  const again = await page.findByRole('button', { name: 'Try again' });

  expect(page.getByRole('alert')).toHaveTextContent(/^The accounts did not load\./u);
  expect(page.queryByRole('combobox')).toBeNull();
  expect(page.queryByText('Nothing runs until you choose one.')).toBeNull();

  stub.updateValue('models.read', {
    providers: [buildMockProvider()],
    connections: [],
    conversation: { choice: null, waiting: null },
    small: null,
    agentModels: {},
    contextWindows: { conversation: null },
    copies: null,
    issues: [],
  });

  await userEvent.setup().click(again);

  await expect(page.findByRole('combobox', { name: 'Account' })).resolves.toBeVisible();
});

test('it keeps the accounts you can choose when reading them again fails', async () => {
  const ctx = setupTest();

  await ctx.page.findByRole('option', { name: /Canopy/u });

  ctx.stub.updateResult('models.read', { kind: 'unreachable', operation: 'models.read' });

  reconnectBrowser();

  await ctx.page.findByText(/^The accounts did not load\./u);

  expect(ctx.page.getByRole('option', { name: /Canopy/u })).toBeInTheDocument();
});
