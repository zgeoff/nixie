import { expect, test } from 'bun:test';
import { buildMockDefinition } from '../test-utils/build-mock-definition.ts';
import { collectGrantSettings } from './collect-grant-settings.ts';

test('it lists each skill and account that a new task has', () => {
  const settings = collectGrantSettings(
    null,
    buildMockDefinition({
      skills: ['prune'],
      accounts: [{ type: 'mail.account', id: 'quay' }],
    }),
    [{ type: 'mail.account', id: 'quay', name: 'Quay', connectedAtMs: 0 }],
  );

  expect(settings).toStrictEqual([
    { label: 'Skills', before: null, after: ['prune'] },
    { label: 'Accounts', before: null, after: ['Quay'] },
  ]);
});

test('it lists nothing for a new task with no skill and no account', () => {
  expect(collectGrantSettings(null, buildMockDefinition(), [])).toStrictEqual([]);
});

test('it lists what a change alters as it was and as it will be, beside what stays', () => {
  const quay = { type: 'mail.account', id: 'quay' };

  const settings = collectGrantSettings(
    buildMockDefinition({ skills: ['prune'], accounts: [quay] }),
    buildMockDefinition({ skills: ['prune', 'sow'], accounts: [quay] }),
    [{ ...quay, name: 'Quay', connectedAtMs: 0 }],
  );

  expect(settings).toStrictEqual([
    { label: 'Skills', before: ['prune'], after: ['prune', 'sow'] },
    { label: 'Accounts', before: null, after: ['Quay'] },
  ]);
});
