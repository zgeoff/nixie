import type { PayloadOpened } from '@heynixie/kernel';
import { parseStored } from '@heynixie/kernel';
import { z } from 'zod';

// Both an enrolment and a rename hold the name in this field.
const storedName = z.object({ deviceName: z.string().min(1) });

// The name that an enrolment's or a rename's payload holds, or null when it can't be opened.
export function pickDeviceName(opened: PayloadOpened | undefined): string | null {
  return opened?.kind === 'present'
    ? parseStored('devices.renamed', storedName, opened.payload).deviceName
    : null;
}
