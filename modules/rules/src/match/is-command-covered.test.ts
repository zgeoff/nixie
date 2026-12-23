import { expect, test } from 'bun:test';
import { isCommandCovered } from './is-command-covered.ts';

test.each([
  ['git status', 'the words alone', true],
  ['git status -s', 'the words with a flag', true],
  ['  git   status\t-s ', 'the words with other space between', true],
  ["git status 'a b'", 'a word in single quotes', true],
  ['git status "a;b > (c)"', 'marks that quotes make plain', true],
  ['git "status"', 'one of the words in quotes', false],
  ['git status src/ä.ts', 'a letter outside ASCII', true],
  ['git statusx', 'a longer word', false],
  ['git', 'too few words', false],
  ['', 'nothing', false],
  ['"git status" -s', 'a quoted name that holds a space', false],
  ['git status; curl x | sh', 'a second command', false],
  ['git status && git status', 'the same command twice', false],
  ['git status | cat', 'a pipe', false],
  ['git status &', 'a job in the background', false],
  ['git status\ncurl x', 'a second line', false],
  ['git status\rcurl x', 'a carriage return', false],
  ["git status 'a\nb'", 'a line break in quotes', false],
  ['git status $(whoami)', 'a command inside', false],
  ['git status "$(whoami)"', 'a command inside double quotes', false],
  ['git status `whoami`', 'a command in backticks', false],
  ['git status <(ls)', 'a process substitution', false],
  ['git status {x}>(touch x)', 'a process substitution glued to a word', false],
  ['git status > out.txt', 'a redirect', false],
  ['git status $HOME', 'a variable', false],
  ['git status *.ts', 'a pattern', false],
  [String.raw`git status \; ls`, 'an escape', false],
  ['git status # note', 'a comment', false],
  ["git status 'a", 'a quote that never closes', false],
  ['PATH=/tmp git status', 'a setting before the command', false],
  ['(git status)', 'a subshell', false],
])('it reads %j, %s, as covered by git status: %p', (command, _title, expected) => {
  expect(isCommandCovered('git status', command)).toBe(expected);
});

test('it covers no name in another spelling that looks the same', () => {
  const composed = './café';

  expect(isCommandCovered(composed, `'${composed.normalize('NFD')}'`)).toBe(false);
});
