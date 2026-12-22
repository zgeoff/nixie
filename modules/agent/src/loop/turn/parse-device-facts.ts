import type { DeviceFacts } from './pick-device-facts.ts';

// The device facts a record's payload keeps, without any that it holds in another form.
export function parseDeviceFacts(payload: Readonly<Record<string, unknown>>): DeviceFacts {
  const zone = payload['zone'];
  const session = payload['session'];
  const writtenAtMs = payload['writtenAtMs'];

  return {
    ...(typeof zone === 'string' ? { zone } : {}),
    ...(typeof session === 'string' ? { session } : {}),
    ...(typeof writtenAtMs === 'number' ? { writtenAtMs } : {}),
  };
}
