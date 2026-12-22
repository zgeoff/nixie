import type { Endpoints } from '@wringer/core';

// A host command reaches the running nixie through the socket beside its store, so it needs only the
// store's path.
export function buildHostCLIArgv(endpoints: Endpoints, args: readonly string[]): readonly string[] {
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
