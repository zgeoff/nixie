import { freshTapChecks } from '@heynixie/proposals';

// Drops what each feature's tap holds for the action, as its attempt ends
export function dropFreshTaps(actionID: string): void {
  for (const check of freshTapChecks.list()) {
    check.drop(actionID);
  }
}
