import { expect, test } from 'bun:test';
import { vaultAddFieldsSchema } from './vault-write-request-schema';

test.each(['AUD', 'KWD', null])('it accepts %s as the currency of a card', (currency) => {
  const parsed = vaultAddFieldsSchema.safeParse({
    kind: 'card',
    label: 'travel card of the garden club',
    currency,
    secret: { number: '4929111122223333', expiry: '12/31', code: '58173' },
  });

  expect(parsed.success).toBe(true);
});

test.each(['WIDGETS', 'aud', 'XYZ', ''])('it refuses %p as the currency of a card', (currency) => {
  const parsed = vaultAddFieldsSchema.safeParse({
    kind: 'card',
    label: 'travel card of the garden club',
    currency,
    secret: { number: '4929111122223333', expiry: '12/31', code: '58173' },
  });

  expect(parsed.success).toBe(false);
});
