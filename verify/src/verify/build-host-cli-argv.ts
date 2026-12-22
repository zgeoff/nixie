import type { Endpoints } from '@wringer/core';
import { previewComposeArgv } from './preview/preview-compose-argv.ts';

// On `preview`, the command runs inside the running nixie container: a compose `run` or `up` there
// would recreate the container without the preview's model route. On `local`, it reaches the running
// nixie through the socket beside its store, so it needs only the store's path.
export function buildHostCLIArgv(
  target: string,
  endpoints: Endpoints,
  args: readonly string[],
): readonly string[] {
  if (target === 'preview') {
    return [...previewComposeArgv, 'exec', '-T', 'nixie', '/app/preview/run-preview.sh', ...args];
  }

  return [
    'env',
    `NIXIE_DATA_PATH=${getEndpoint(endpoints, 'db')}`,
    process.execPath,
    getEndpoint(endpoints, 'cli'),
    ...args,
  ];
}

function getEndpoint(endpoints: Endpoints, name: string): string {
  const value = endpoints[name];

  if (value === undefined) {
    throw new Error(`the local harness's ready line names no ${name}`);
  }

  return value;
}
