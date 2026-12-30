import { prepareWebClientBuild } from './prepare-web-client-build.ts';

export const writeShelfWebClientBuild = await prepareWebClientBuild(
  'test-utils/start-shelf-web.tsx',
);
