import { expect, test } from 'bun:test';
import { isCommandCaught } from './is-command-caught.ts';

test.each([
  ['git push', 'the words alone', true],
  ['git push origin main', 'more words after', true],
  ['ls; git push', 'a later command', true],
  ['ls && git  push', 'a command after another that works', true],
  ['echo $(git push)', 'a command inside', true],
  ['echo "`git push`"', 'a command in backticks inside quotes', true],
  [String.raw`g"it" pu\sh`, 'words broken up by quotes and escapes', true],
  ['git \\\n push', 'a command over two lines', true],
  ['GIT_DIR=x git push', 'a setting before the command', true],
  ['git pull', 'another command', false],
  ['sudo git push', 'the words after another command', true],
  ['if git push; then ls; fi', 'the words in a condition', true],
  ['git push>out.txt', 'a redirect glued to a word', true],
  ['git >out.txt push', 'a redirect between the words', true],
  ['git 2>&1 push', 'a redirect to another stream between the words', true],
  ['git &>out.txt push', 'a redirect of both streams between the words', true],
  ['git >|out.txt push', 'a forced redirect between the words', true],
  ['git log push', 'the words apart', false],
  ['git pushy', 'a longer word', false],
])('it reads %j, %s, as caught by git push: %p', (command, _title, expected) => {
  expect(isCommandCaught('git push', command)).toBe(expected);
});
