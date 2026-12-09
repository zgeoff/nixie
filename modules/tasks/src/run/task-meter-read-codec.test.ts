import { expect, test } from 'bun:test';
import { taskMeterReadCodec } from './task-meter-read-codec';

test.each(['run_start', 'step_start', 'step_end', 'run_end'])(
  'it decodes a read with the reason %s',
  (reason) => {
    const payload = { taskRunID: 'run-1', sandbox: 'box-1', reason, countMicros: 2500 };

    expect(taskMeterReadCodec.decode(payload)).toStrictEqual(payload);
  },
);

test.each(['worker_start', 'worker_end'])('it refuses a read with the reason %s', (reason) => {
  const payload = { taskRunID: 'run-1', sandbox: 'box-1', reason, countMicros: 2500 };

  expect(() => taskMeterReadCodec.decode(payload)).toThrow();
});
