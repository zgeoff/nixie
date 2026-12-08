import { expect, test } from 'bun:test';
import { callDoNotDisturbSetCodec } from './call-do-not-disturb-set-codec';

test('it round-trips its payload', () => {
  const payload = { on: true };

  expect(callDoNotDisturbSetCodec.decode(callDoNotDisturbSetCodec.encode(payload))).toStrictEqual(
    payload,
  );
});
