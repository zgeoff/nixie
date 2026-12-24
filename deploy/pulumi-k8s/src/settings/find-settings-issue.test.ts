import { expect, test } from 'bun:test';
import { findSettingsIssue } from './find-settings-issue.ts';

test('it accepts settings beside a secret file', () => {
  expect(findSettingsIssue(['owner_zone', 'impd_url'], ['impd_token_path'])).toBeNull();
});

test.each([
  [['origin'], [], 'origin is an argument of its own, so leave it out of settings and secretFiles'],
  [
    ['data_path'],
    [],
    'the component sets data_path itself, so leave it out of settings and secretFiles',
  ],
  [
    [],
    ['root_key_path'],
    'the component sets root_key_path itself, so leave it out of settings and secretFiles',
  ],
  [
    ['reader_tokens'],
    ['reader_tokens'],
    'reader_tokens is in both settings and secretFiles, so leave it out of one',
  ],
  [
    [],
    ['impd_token', 'impd_token_path'],
    'two secrets would be the one file impd-token, so rename a key of secretFiles',
  ],
])('it refuses the settings %p with the secret files %p', (settings, secretFiles, issue) => {
  expect(findSettingsIssue(settings, secretFiles)).toBe(issue);
});
