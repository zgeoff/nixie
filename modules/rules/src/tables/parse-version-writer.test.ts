import { expect, test } from 'bun:test';
import { parseVersionWriter } from './parse-version-writer.ts';

test.each([
  ['yours for a version you made', 'you', { actor_id: 'owner', clear_json: '{}' }],
  ["nixie's for a version nixie made", 'nixie', { actor_id: 'assistant', clear_json: '{}' }],
  [
    'as the version names it, whoever made it',
    'you',
    { actor_id: 'assistant', clear_json: '{"noteBy":"you"}' },
  ],
  [
    "nixie's for a version of yours that names a writer nobody knows",
    'nixie',
    { actor_id: 'owner', clear_json: '{"noteBy":"someone"}' },
  ],
] as const)('it reads the note %s', (_title, writer, row) => {
  expect(parseVersionWriter(row, 'owner')).toBe(writer);
});
