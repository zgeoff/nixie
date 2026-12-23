import { defineFeature } from '@heynixie/kernel';
import { DEVICE_MIGRATIONS } from './state/device-migrations.ts';
import type { DeviceKit, DeviceTables } from './types.ts';

// A kit binds to one running host, so each devices() makes its own.
export function defineDevicesKit(): DeviceKit {
  return defineFeature<DeviceTables>()({
    name: 'devices',
    subjects: {
      session: { shortIDPrefix: 'ses', neverForgotten: true },
      code: { shortIDPrefix: 'sgn', neverForgotten: true },
    },
    migrations: DEVICE_MIGRATIONS,
  });
}
