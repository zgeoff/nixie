import { expect, test } from 'bun:test';
import { time } from './time.ts';

test('it refuses a zone that is not an IANA zone, and says how to set one', () => {
  expect(() => time({ ownerZone: 'Mars/Olympus' })).toThrowWithMessage(
    RangeError,
    'set ownerZone to an IANA zone, such as Australia/Sydney: Mars/Olympus',
  );
});

test.each([
  [{}, { kind: 'valid', input: {} }],
  [{ zone: 'UTC' }, { kind: 'invalid', issue: 'remove zone; time.now takes no input' }],
  [[], { kind: 'invalid', issue: 'send an empty object' }],
] as const)('it parses %j as the input of time.now', (input, parsed) => {
  const feature = time({ ownerZone: 'UTC' });

  expect(feature.operations?.['time.now'].parse(input)).toStrictEqual(parsed);
});
