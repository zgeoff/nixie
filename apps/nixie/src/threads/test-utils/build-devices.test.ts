import { expect, test } from 'bun:test';
import { buildDevices } from './build-devices.ts';

test('it declares the session that a user acts from, and nothing to call', () => {
  const devices = buildDevices();

  expect({
    subjects: Object.keys(devices.feature.subjects),
    operations: Object.keys(devices.feature.operations),
  }).toStrictEqual({ subjects: ['session'], operations: [] });
});
