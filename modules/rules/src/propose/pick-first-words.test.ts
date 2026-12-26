import { expect, test } from 'bun:test';
import { pickFirstWords } from './pick-first-words.ts';

test.each([
  ['git status', 'git status'],
  ['git status -s', 'git status'],
  ['ls -la ~/files', 'ls'],
  ['pwd', 'pwd'],
  ['git status; curl x | sh', null],
  ['echo $(whoami)', null],
  ['cat a > b', null],
  ['echo "a b"', null],
  ['echo ""', null],
  ['git "status"', null],
  ['./café', null],
  ['~/bin/tool status', '~/bin/tool status'],
  ['~+/bin/tool status', null],
  ['~-/bin/tool status', null],
  ['tool ~+', null],
  ['', null],
])('it holds a rule for the command %j to %j', (command, expected) => {
  expect(pickFirstWords(command)).toBe(expected);
});
