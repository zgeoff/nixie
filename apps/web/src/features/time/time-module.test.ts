import { expect, test } from 'bun:test';
import { runRead } from '../../system/act/run-read.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { timeModule } from './time-module.ts';

test('it reads the zone nixie is set to', async () => {
  const stub = buildStubNixie({
    'time.now': {
      utc: '2027-06-01T09:00:00.000Z',
      local: '2027-06-01T18:00:00',
      weekday: 'Tuesday',
      timeZone: 'Asia/Tokyo',
      timeZoneFrom: 'message',
      nowMs: 1_811_840_400_000,
    },
  });

  const zone = await timeModule.readZone?.((name, input) => runRead(stub.nixie, name, input));

  expect(zone).toBe('Asia/Tokyo');
});
