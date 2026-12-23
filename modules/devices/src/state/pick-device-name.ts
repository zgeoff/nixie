import type { PayloadOpened } from '@heynixie/kernel';
import { parseEnrolled } from './parse-enrolled.ts';

// The name an enrolment's payload holds, or null when it was forgotten.
export function pickDeviceName(opened: PayloadOpened | undefined): string | null {
  return opened?.kind === 'present' ? parseEnrolled(opened.payload).deviceName : null;
}
