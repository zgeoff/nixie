import { expect, test } from 'bun:test';
import { userEvent } from '@testing-library/user-event';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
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

  return { user: userEvent.setup(), page, choices };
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
