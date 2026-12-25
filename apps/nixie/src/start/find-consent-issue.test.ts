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

test('it finds no issue with a long wait on an operation of a feature that is left out', () => {
  expect(findConsentIssue(['skills.write', 'rules.change'], ['rules.change'])).toBeNull();
});

test('it names each operation with a long wait that its installed feature does not offer', () => {
  expect(
    findConsentIssue(
      ['skills.wriet', 'rules.change', 'rules.chang'],
      ['rules.change', 'skills.write'],
    ),
  ).toBe(
    "the consent config sets a longer wait for an answer about skills.wriet, rules.chang, which the installed feature of that name doesn't offer; correct the name, or take it off the list of long questions",
  );
});
