import { expect, test } from 'bun:test';
import { addToolSearches } from './add-tool-searches.ts';

test('it sets no limit on a search, since another tool can match the name of the one it wants better', () => {
  const list = { toolUse: { name: 'screens_list', input: {} } };

  expect(addToolSearches(['screens_list'], [list])).toStrictEqual([
    { toolUse: { name: 'tool_search', input: { query: 'screens_list' } } },
    list,
  ]);
});

test('it searches for a waiting tool once, before its first use, for the same requests', () => {
  const when = Boolean;
  const link = { toolUse: { name: 'notebook_link', input: {} }, when };
  const read = { toolUse: { name: 'notebook_read', input: {} } };

  expect(addToolSearches([], [read, link, link, { text: 'Linked.' }])).toStrictEqual([
    read,
    { toolUse: { name: 'tool_search', input: { query: 'notebook_link' } }, when },
    link,
    link,
    { text: 'Linked.' },
  ]);
});

test('it searches for a tool of the vault, which always waits', () => {
  const signIn = { toolUse: { name: 'vault_sign_in', input: {} } };

  expect(addToolSearches([], [signIn])).toStrictEqual([
    { toolUse: { name: 'tool_search', input: { query: 'vault_sign_in' } } },
    signIn,
  ]);
});
