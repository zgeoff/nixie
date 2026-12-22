import invariant from 'tiny-invariant';
import { buildCheckClient } from './build-check-client.ts';
import type { CheckConnection } from './types.ts';

interface CheckDevice {
  readonly clientActionID: string;
  readonly code: string;
  readonly deviceName: string;
}

// Signs a device in with a code from nixie enrol-code, and returns its session token.
export async function enrolCheckDevice(
  connection: CheckConnection,
  device: CheckDevice,
): Promise<string> {
  const enrolled = await buildCheckClient(connection, null).session.enrol({
    ...device,
    tokenDelivery: 'bearer',
  });

  invariant(enrolled.token !== undefined, 'the enrolment sent no bearer token');

  return enrolled.token;
}
