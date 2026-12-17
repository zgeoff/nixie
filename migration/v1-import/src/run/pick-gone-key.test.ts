import { expect, test } from 'bun:test';
import { pickGoneKey } from './pick-gone-key.ts';

test.each([
  ['a record key the owner forgot as missing', 'key-forgotten', 'missing'],
  ['a record key v1 discarded as routine cleanup as discarded', 'key-discarded', 'discarded'],
  ['a record key gone with neither behind it as lost', 'key-lost', 'lost'],
  ['a key no record names as absent', 'key-feature', 'absent'],
])('it reads %s', (_case, keyID, kind) => {
  const gone: unknown = pickGoneKey(keyID, {
    recordKeyIDs: new Set(['key-forgotten', 'key-discarded', 'key-lost']),
    forgottenKeyIDs: new Set(['key-forgotten']),
    discardedKeyIDs: new Set(['key-discarded']),
  });

  expect(gone).toStrictEqual({ kind });
});
