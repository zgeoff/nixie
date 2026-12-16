import type { ErasureCapture } from '../erasure/erasure-capture-schema';
import type { ForgetCoverage } from './types';

// What a set of erasures named for removal: key IDs, key families and threads.
export function collectForgetCoverage(captures: readonly ErasureCapture[]): ForgetCoverage {
  const keyIDs = new Set<string>();

  const families: string[] = [];

  const threads = new Set<string>();

  for (const capture of captures) {
    for (const keyID of capture.cleanupKeys) {
      keyIDs.add(keyID);
    }

    if ('ids' in capture.keys) {
      for (const keyID of capture.keys.ids) {
        keyIDs.add(keyID);
      }
    }

    if ('family' in capture.keys) {
      families.push(capture.keys.family);
    }

    if ('thread' in capture.keys) {
      threads.add(capture.keys.thread);
    }
  }

  return { keyIDs, families, threads };
}
