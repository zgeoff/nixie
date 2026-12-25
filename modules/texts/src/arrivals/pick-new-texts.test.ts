import { expect, test } from 'bun:test';
import { pickNewTexts } from './pick-new-texts.ts';

test('it takes each text since the number was connected that nixie has not taken in, once', () => {
  const text = { from: '+15550100001', body: 'Hi', precisionMs: 1000 };

  const fresh = pickNewTexts(
    [
      { ...text, providerID: 'SM1', receivedAtMs: 4000 },
      { ...text, providerID: 'SM2', receivedAtMs: 5000 },
      { ...text, providerID: 'SM3', receivedAtMs: 6000 },
      { ...text, providerID: 'SM4', receivedAtMs: 7000 },
      { ...text, providerID: 'SM4', receivedAtMs: 7000 },
    ],
    { startsAtMs: 5000, providerIDs: new Set(['SM3']) },
  );

  expect(fresh.map((one) => one.providerID)).toStrictEqual(['SM2', 'SM4']);
});
