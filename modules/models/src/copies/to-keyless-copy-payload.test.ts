import { expect, test } from 'bun:test';
import { toKeylessCopyPayload } from './to-keyless-copy-payload.ts';

test('it leaves out the key of a copy, and changes no other payload', () => {
  const payload = { key: 'a2V5', note: 'beans' };

  expect([
    toKeylessCopyPayload({ kind: 'models.copy-kept' }, payload),
    toKeylessCopyPayload({ kind: 'files.saved' }, payload),
  ]).toStrictEqual([{ note: 'beans' }, payload]);
});
