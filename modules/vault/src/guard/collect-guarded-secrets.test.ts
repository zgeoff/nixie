import { expect, test } from 'bun:test';
import { collectGuardedSecrets } from './collect-guarded-secrets';

test('#collectGuardedSecrets returns the number and the code of a card, marking the code', () => {
  const sealed = JSON.stringify({ number: '4929111122223333', expiry: '12/31', code: '581' });

  expect(collectGuardedSecrets('card', sealed)).toStrictEqual([
    { secret: '4929111122223333', isCardCode: false, part: 'card number' },
    { secret: '581', isCardCode: true, part: 'card code' },
  ]);
});

test('#collectGuardedSecrets returns a password of digits as it is, as no card code', () => {
  expect(collectGuardedSecrets('password', '4821')).toStrictEqual([
    { secret: '4821', isCardCode: false, part: 'password' },
  ]);
});
