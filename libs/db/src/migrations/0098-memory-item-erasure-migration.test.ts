import { expect, test } from 'bun:test';
import { nixieSchema } from '../schema/nixie-schema';
import { memoryItemErasureMigration } from './0098-memory-item-erasure-migration';

test('it registers as migration 98, which the release before cannot read', () => {
  expect(nixieSchema.migrations.indexOf(memoryItemErasureMigration) + 1).toBe(98);
  expect(nixieSchema.oldestReader).toBeGreaterThanOrEqual(98);
});
