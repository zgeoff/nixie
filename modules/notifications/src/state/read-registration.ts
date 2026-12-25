import type { ReadTx } from '@heynixie/kernel';
import { z } from 'zod';
import type { BrowserRow, NotificationsScope, Registration } from '../types.ts';

const storedRegistration = z.object({
  endpoint: z.string(),
  origin: z.string(),
  p256dh: z.string(),
  auth: z.string(),
});

// What the browser registered with, or null once it is erased.
export async function readRegistration(
  tx: ReadTx<NotificationsScope>,
  browser: Pick<BrowserRow, 'event_id'>,
): Promise<Registration | null> {
  const read = await tx.readPayload(browser.event_id);

  return read.kind === 'present' ? storedRegistration.parse(read.payload) : null;
}
