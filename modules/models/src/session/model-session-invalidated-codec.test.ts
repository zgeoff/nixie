import { expect, test } from 'bun:test';
import { modelSessionInvalidatedCodec } from './model-session-invalidated-codec';

test('it decodes the payload a writer encodes for a forgotten item', () => {
  const payload = modelSessionInvalidatedCodec.encode({ itemID: 'item-1' });

  expect(modelSessionInvalidatedCodec.decode(payload)).toStrictEqual({ itemID: 'item-1' });
});

test('it decodes the payload a writer encodes for a forgotten record', () => {
  const payload = modelSessionInvalidatedCodec.encode({ recordSequence: 12 });

  expect(modelSessionInvalidatedCodec.decode(payload)).toStrictEqual({ recordSequence: 12 });
});

test.each(['task_end', 'transcript'] as const)(
  'it decodes the payload a writer encodes with the scope %s',
  (scope) => {
    const payload = modelSessionInvalidatedCodec.encode({ scope });

    expect(modelSessionInvalidatedCodec.decode(payload)).toStrictEqual({ scope });
  },
);

test('it refuses a scope that no writer gives', () => {
  expect(() => modelSessionInvalidatedCodec.decode({ scope: 'forget' })).toThrow(
    /"path": \[\s+"scope"\s+\]/u,
  );
});

test('it refuses a record sequence that is not a whole number', () => {
  expect(() => modelSessionInvalidatedCodec.decode({ recordSequence: 1.5 })).toThrow(
    /"path": \[\s+"recordSequence"\s+\]/u,
  );
});
