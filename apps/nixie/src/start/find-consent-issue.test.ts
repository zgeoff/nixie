import { expect, test } from 'bun:test';
import { findConsentIssue } from './find-consent-issue.ts';

test('it finds no issue when every operation with a long wait is installed', () => {
  expect(
    findConsentIssue(
      ['skills.write', 'rules.change'],
      ['rules.change', 'skills.write', 'time.now'],
    ),
  ).toBeNull();
});

test('it names each operation with a long wait that no installed feature offers', () => {
  expect(
    findConsentIssue(['skills.write', 'rules.change', 'prompts.change'], ['rules.change']),
  ).toBe(
    'the consent config waits 14 days for an answer about skills.write, prompts.change, which no installed feature offers; install the feature, or take the operation off the list of long questions',
  );
});
