import { expect, test } from 'bun:test';
import { z } from 'zod';
import { accountFacts } from './account-facts.ts';

test('it marks an address as text from outside nixie, wherever an account is shown', () => {
  const schema = z.toJSONSchema(accountFacts);

  expect(schema.properties?.['address']).toMatchObject({ type: 'string', field: 'outside-text' });
});
