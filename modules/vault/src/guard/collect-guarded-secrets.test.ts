import { expect, test } from 'bun:test';
import { collectGuardedSecrets } from './collect-guarded-secrets';

test('#collectGuardedSecrets returns the number and the code of a card', () => {
  const sealed = JSON.stringify({ number: '4929111122223333', expiry: '12/31', code: '581' });

  expect(collectGuardedSecrets('card', sealed)).toStrictEqual(['4929111122223333', '581']);
});

test('#collectGuardedSecrets returns a password as it is', () => {
  expect(collectGuardedSecrets('password', 'Zk3-plain-password-77')).toStrictEqual([
    'Zk3-plain-password-77',
  ]);
});
