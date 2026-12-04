import type { WriteGuard } from '@heynixie/log/records';
import { readSignUpGroup } from './read-sign-up-group';

// A guard that passes only while a sign-up that names `name`, or the default group, lands in the
// group with the short ID the caller approved. It reads the group inside the add's own
// transaction, so a default that changed since the approval makes the add refuse.
export function makeSignUpGroupGuard(name: string | undefined, shortID: string): WriteGuard {
  return async (tx) => {
    const group = await readSignUpGroup(tx, name);

    return group?.shortID === shortID;
  };
}
