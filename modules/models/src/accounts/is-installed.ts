import type { WiredRead } from '@heynixie/kernel';
import type { Purpose } from './types.ts';

export function isInstalled(wired: WiredRead, use: Purpose): boolean {
  return use.requires === undefined || wired.hasFeature(use.requires);
}
