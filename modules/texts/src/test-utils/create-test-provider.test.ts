import { expect, test } from 'bun:test';
import { sealedSecretMark } from '@heynixie/kernel';
import { createTestProvider } from './create-test-provider.ts';

test('it lists the texts that came to a number since a time', async () => {
  const provider = createTestProvider(() => 0);
  const text = { from: '+15550100001', body: 'Hi', precisionMs: 1000 };

  provider.deliver({ ...text, providerID: 'SM1', to: '+15550100002', receivedAtMs: 1000 });
  provider.deliver({ ...text, providerID: 'SM2', to: '+15550100002', receivedAtMs: 5000 });
  provider.deliver({ ...text, providerID: 'SM3', to: '+15550100003', receivedAtMs: 5000 });

  const listed = await provider.listArrived(
    {
      network: { fetch: () => Promise.reject(new Error('it reaches nothing')) },
      signal: new AbortController().signal,
      secret: { [sealedSecretMark]: true },
      accountID: 'AC1234',
    },
    { number: '+15550100002', sinceMs: 2000 },
  );

  expect(listed).toStrictEqual([{ ...text, providerID: 'SM2', receivedAtMs: 5000 }]);
});
