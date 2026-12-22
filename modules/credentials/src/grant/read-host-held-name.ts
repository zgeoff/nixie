import type { GrantRequest } from '../types';
import { buildHostHeldName } from './build-host-held-name';
import { buildLegacyHostHeldName } from './build-legacy-host-held-name';

interface HeldNameProbe {
  readonly probeSecret: (name: string) => Promise<boolean>;
}

// The name the broker holds: the credential's, else the profile's of earlier releases. When it
// holds neither, the credential's name, since that is the one to stage.
export async function readHostHeldName(
  request: GrantRequest,
  sandboxes: HeldNameProbe,
): Promise<string> {
  const name = buildHostHeldName(request);
  const legacyName = buildLegacyHostHeldName(request);

  if (name === legacyName) {
    return name;
  }

  const isHeld = await sandboxes.probeSecret(name);

  if (isHeld) {
    return name;
  }

  const isLegacyHeld = await sandboxes.probeSecret(legacyName);

  return isLegacyHeld ? legacyName : name;
}
