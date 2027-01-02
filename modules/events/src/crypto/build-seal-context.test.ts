import { expect, test } from 'bun:test';
import { buildSealContext } from './build-seal-context.ts';

test.each([
  ['no attachments', [], ['payload', 'e-1', 'notes.written', '[]']],
  ['two attachments', ['a-1', 'a-2'], ['payload', 'e-1', 'notes.written', '["a-1","a-2"]']],
])('#buildSealContext binds a payload with %s to its event and kind', (_name, ids, context) => {
  expect(buildSealContext('e-1', 'notes.written', ids)).toStrictEqual(context);
});
