import { expect, test } from 'bun:test';
import { vaultAddFieldsSchema, vaultUpdateFieldsSchema } from './vault-write-request-schema';

function setupTest() {
  return {
    card: {
      kind: 'card',
      label: 'travel card of the garden club',
      secret: { number: '4929111122223333', expiry: '12/31', code: '58173' },
    },
  };
}

test('it accepts a card with a label, a secret and a group', () => {
  const ctx = setupTest();
  const parsed = vaultAddFieldsSchema.safeParse({ ...ctx.card, group: 'household' });

  expect(parsed.success).toBe(true);
});

test.each([
  { field: 'currency', value: 'AUD' },
  { field: 'frameOrigins', value: [] },
  { field: 'monthlyBudget', value: '65.00' },
])('it refuses a card that still sends $field', (row) => {
  const ctx = setupTest();
  const parsed = vaultAddFieldsSchema.safeParse({ ...ctx.card, [row.field]: row.value });

  expect(parsed.success).toBe(false);
});

test('it refuses an update that changes nothing but a monthly budget', () => {
  const parsed = vaultUpdateFieldsSchema.safeParse({ account: 'c4', monthlyBudget: '10.00' });

  expect(parsed.success).toBe(false);
});
