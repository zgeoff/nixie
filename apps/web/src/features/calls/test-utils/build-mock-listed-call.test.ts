import { expect, test } from 'bun:test';
import { buildMockListedCall } from './build-mock-listed-call.ts';

test('it gives a call that you hung up, with what the test gives over it', () => {
  const call = buildMockListedCall({ endedBy: 'nixie' });

  expect({ callID: call.callID, endedBy: call.endedBy, minutes: call.minutes }).toStrictEqual({
    callID: 'call-1',
    endedBy: 'nixie',
    minutes: 2,
  });
});
