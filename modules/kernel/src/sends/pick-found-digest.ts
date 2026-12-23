import { buildTextDigest } from '../act/build-text-digest.ts';
import type { InstalledOperation, KernelContext } from '../kernel-parts.ts';

// A keyed digest of the service's own ID of what went, or null for a send that names none.
export function pickFoundDigest(
  context: Pick<KernelContext, 'fingerprint'>,
  installed: InstalledOperation | undefined,
  sent: unknown,
): string | null {
  const foundID = installed?.operation.send?.foundID;

  return installed === undefined || foundID === undefined || sent === null || sent === undefined
    ? null
    : buildTextDigest(context.fingerprint, `${installed.feature}.found-id`, foundID(sent));
}
