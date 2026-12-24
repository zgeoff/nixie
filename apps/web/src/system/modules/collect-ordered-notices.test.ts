import { expect, test } from 'bun:test';
import { collectOrderedNotices } from './collect-ordered-notices.ts';

test.each([
  ['keeps the order of the bar with no names', [], ['conversation', 'tasks', 'vault', 'backups']],
  [
    'puts the named modules first, and keeps the rest in the order of the bar',
    ['backups', 'tasks'],
    ['backups', 'tasks', 'conversation', 'vault'],
  ],
  [
    'passes over a named module that this session has none of',
    ['garden', 'backups'],
    ['backups', 'conversation', 'tasks', 'vault'],
  ],
  [
    'keeps one of a module that is named twice',
    ['backups', 'backups'],
    ['backups', 'conversation', 'tasks', 'vault'],
  ],
])('it %s', (_what, names, expected) => {
  const modules = ['conversation', 'tasks', 'vault', 'backups'].map((name) => ({ name }));
  const ordered = collectOrderedNotices(modules, names);

  expect(ordered.map((module) => module.name)).toStrictEqual(expected);
});
