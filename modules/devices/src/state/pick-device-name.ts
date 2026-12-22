import type { PayloadOpened } from '@heynixie/kernel';

// The name an enrolment's payload holds, or null when it was forgotten.
export function pickDeviceName(opened: PayloadOpened | undefined): string | null {
  const deviceName = opened?.kind === 'present' ? opened.payload['deviceName'] : null;

  return typeof deviceName === 'string' ? deviceName : null;
}
