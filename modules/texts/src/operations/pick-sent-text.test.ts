import { expect, test } from 'bun:test';
import { pickSentText } from './pick-sent-text.ts';

test.each([
  ['the one text since the attempt began', [{ providerID: 'SM1', createdAtMs: 5000 }], 'SM1'],
  ['no text', [], undefined],
  [
    'two texts',
    [
      { providerID: 'SM1', createdAtMs: 5000 },
      { providerID: 'SM2', createdAtMs: 6000 },
    ],
    undefined,
  ],
  [
    'a text stamped with the second that the attempt began in',
    [{ providerID: 'SM1', createdAtMs: 4000 }],
    'SM1',
  ],
  ['a text of the second before', [{ providerID: 'SM1', createdAtMs: 3000 }], undefined],
])('it answers for %s', (_name, found, providerID) => {
  expect(pickSentText(found, 4500)?.providerID).toBe(providerID);
});
