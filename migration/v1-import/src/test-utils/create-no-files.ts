import type { FileStorage } from '@heynixie/files';

// The files of a staged store in a test of an importer that keeps none. Each call fails the test.
export function createNoFiles(): FileStorage {
  return { isInStore: false, write: refuseFile, read: refuseFile, remove: refuseFile };
}

function refuseFile(): Promise<never> {
  return Promise.reject(new Error('this importer touches no file'));
}
