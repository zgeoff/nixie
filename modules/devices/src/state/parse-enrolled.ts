import type { JsonObject } from '@heynixie/kernel';
import { parseStored } from '@heynixie/kernel';
import { z } from 'zod';

const text = z.string().min(1);

const storedEnrolled = z.object({
  codeID: text,
  deviceName: text,
  tokenDigest: text,
  actionDigest: text,
  inputDigest: text,
});

export type Enrolled = z.output<typeof storedEnrolled>;

// The one reader of what a device signed in with, and of the name it gave.
export function parseEnrolled(payload: JsonObject): Enrolled {
  return parseStored('devices.enrolled', storedEnrolled, payload);
}
