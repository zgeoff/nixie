import { expect, test } from 'bun:test';
import { z } from 'zod';
import { parseStored } from './parse-stored.ts';
import { UnreadableEventError } from './unreadable-event-error.ts';

test('it drops a field the schema does not name', () => {
  const stored = { bed: 'north', stale: true };
  const parsed = parseStored('garden.sown', z.object({ bed: z.string() }), stored);

  expect(parsed).toStrictEqual({ bed: 'north' });
});

test('it reads the fields an older event holds when a newer one is missing', () => {
  const schema = z.object({ bed: z.string(), rows: z.number().optional() });
  const parsed = parseStored('garden.sown', schema, { bed: 'north' });

  expect(parsed).toStrictEqual({ bed: 'north' });
});

test.each([
  { name: 'a field that is missing', stored: { bed: 'north' }, field: 'seeds' },
  { name: 'a field of another type', stored: { bed: 7, seeds: [] }, field: 'bed' },
  {
    name: 'a field inside a list',
    stored: { bed: 'north', seeds: [{ plant: 'pea' }, { plant: 4 }] },
    field: 'seeds.1.plant',
  },
])('it names the kind and $name, and not what was stored', (row) => {
  const seed = z.object({ plant: z.string() });
  const schema = z.object({ bed: z.string(), seeds: z.array(seed) });

  expect(() => parseStored('garden.sown', schema, row.stored)).toThrowWithMessage(
    UnreadableEventError,
    `garden.sown has no usable ${row.field}`,
  );
});

test('it says there is no usable content when what was stored is no object', () => {
  expect(() => parseStored('garden.sown', z.object({}), 'north')).toThrowWithMessage(
    UnreadableEventError,
    'garden.sown has no usable content',
  );
});
