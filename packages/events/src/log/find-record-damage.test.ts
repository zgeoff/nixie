import { expect, test } from 'bun:test';
import { findRecordDamage } from './find-record-damage.ts';

test.each([
  [
    'an intact present record',
    { erased: false, hasKey: true, hasPayload: true, attachmentCount: 2, attachmentsLeft: 2 },
    undefined,
  ],
  [
    'an intact erased record',
    { erased: true, hasKey: false, hasPayload: false, attachmentCount: 0, attachmentsLeft: 0 },
    undefined,
  ],
  [
    'an erased record that keeps its key',
    { erased: true, hasKey: true, hasPayload: false, attachmentCount: 0, attachmentsLeft: 0 },
    'it is marked erased but still holds its key, payload or attachments',
  ],
  [
    'an erased record that keeps its payload',
    { erased: true, hasKey: false, hasPayload: true, attachmentCount: 0, attachmentsLeft: 0 },
    'it is marked erased but still holds its key, payload or attachments',
  ],
  [
    'an erased record that keeps an attachment',
    { erased: true, hasKey: false, hasPayload: false, attachmentCount: 0, attachmentsLeft: 1 },
    'it is marked erased but still holds its key, payload or attachments',
  ],
  [
    'a present record with no key',
    { erased: false, hasKey: false, hasPayload: true, attachmentCount: 2, attachmentsLeft: 2 },
    'it is not erased but has no key or payload',
  ],
  [
    'a present record that lost an attachment row',
    { erased: false, hasKey: true, hasPayload: true, attachmentCount: 2, attachmentsLeft: 1 },
    'it was written with 2 attachments but 1 remain',
  ],
  [
    'a present record with an extra attachment row',
    { erased: false, hasKey: true, hasPayload: true, attachmentCount: 2, attachmentsLeft: 3 },
    'it was written with 2 attachments but 3 remain',
  ],
])('#findRecordDamage reports %s', (_name, state, damage) => {
  expect(findRecordDamage(state)).toStrictEqual(damage);
});
