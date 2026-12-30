import { prepareWebClientBuild } from './prepare-web-client-build.ts';

export const writeGardenWebClientBuild = await prepareWebClientBuild(
  'test-utils/start-garden-web.tsx',
);
