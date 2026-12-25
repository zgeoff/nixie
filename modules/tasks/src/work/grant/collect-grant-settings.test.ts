import { expect, test } from 'bun:test';
import { buildMockDefinition } from '../test-utils/build-mock-definition.ts';
import { collectGrantSettings } from './collect-grant-settings.ts';

test('it lists each limit, skill and account that a new task has, and none that it lacks', () => {
  const settings = collectGrantSettings(
    null,
    buildMockDefinition({
      limits: { turns: null, dollars: 2 },
      skills: ['prune'],
      accounts: [{ type: 'mail.account', id: 'quay' }],
    }),
    [{ type: 'mail.account', id: 'quay', name: 'Quay', connectedAtMs: 0 }],
  );

  expect(settings).toStrictEqual([
    { label: 'Most dollars', before: null, after: ['2'] },
    { label: 'Skills', before: null, after: ['prune'] },
    { label: 'Accounts', before: null, after: ['Quay'] },
  ]);
});

test('it lists what a change alters as it was and as it will be, beside what stays', () => {
  const settings = collectGrantSettings(
    buildMockDefinition({ limits: { turns: 5, dollars: null }, skills: ['prune'] }),
    buildMockDefinition({ limits: { turns: 9, dollars: null }, skills: ['prune'] }),
    [],
  );

  expect(settings).toStrictEqual([
    { label: 'Most turns', before: ['5'], after: ['9'] },
    { label: 'Skills', before: null, after: ['prune'] },
  ]);
});
