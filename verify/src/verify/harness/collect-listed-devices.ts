import type { ScriptedModelRequest } from '@heynixie/testing';
import { z } from 'zod';
import { collectBodyMatches } from './collect-body-matches';

type ScriptedBody = NonNullable<ScriptedModelRequest['body']>;

const listedDeviceSchema = z.looseObject({
  shortID: z.string(),
  name: z.string(),
  deviceKind: z.string(),
  onCall: z.boolean().exactOptional(),
});

export type ListedDevice = z.output<typeof listedDeviceSchema>;

const devicesListSchema = z.looseObject({ devices: z.array(listedDeviceSchema) });

// Every device of every device.list result in the request, in the order the messages hold them.
export function collectListedDevices(body: ScriptedBody): ListedDevice[] {
  return collectBodyMatches(body, devicesListSchema).flatMap((list) => list.devices);
}
