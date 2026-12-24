import type { NixieBackups } from './open-nixie-backups.ts';

// Backups that are off, as on install and in a plan that is only listed.
export const NO_BACKUPS: NixieBackups = {
  everyMs: 60 * 60 * 1000,
  staging: null,
  copyStore: refuseCopy,
  probeLacksFiles: refuseCopy,
  readLineID: refuseCopy,
  openCopy: refuseCopy,
};

function refuseCopy(): Promise<never> {
  return Promise.reject(new Error('this nixie makes no backups'));
}
