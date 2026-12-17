import { expect, test } from 'bun:test';
import { collectDefinitionsAccounts } from './collect-definitions-accounts.ts';

test('it imports the held written skills and skips every other row of each claimed table', () => {
  expect(
    collectDefinitionsAccounts(
      new Map([
        ['written_skills', 3],
        ['skill_versions', 5],
        ['personas', 0],
      ]),
      2,
    ),
  ).toStrictEqual({
    written_skills: { kind: 'rows', imported: 2, skipped: 1, pending: 0, unrepresentable: 0 },
    skill_versions: { kind: 'rows', imported: 0, skipped: 5, pending: 0, unrepresentable: 0 },
    personas: { kind: 'rows', imported: 0, skipped: 0, pending: 0, unrepresentable: 0 },
  });
});
