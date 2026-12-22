import { previewComposeArgv } from './preview-compose-argv.ts';

// The folders `preview/write-source-blobs.ts` lists, which hold the sources a check runs.
export const servedSourceFolders = ['adapters', 'apps', 'libs', 'modules', 'preview'];

// The argv that prints git's blob id of each source file the running container was built from.
// `exec` leaves the container as it is.
export const servedBlobsArgv: readonly string[] = [
  ...previewComposeArgv,
  'exec',
  '-T',
  'nixie',
  'bun',
  '/app/preview/write-source-blobs.ts',
  '/app',
];
