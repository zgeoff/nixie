import type { Endpoints } from '@wringer/core';
import { match } from 'ts-pattern';

// On `preview`, the command runs inside the running nixie container, so it goes through the image's
// own entry script.
export function buildHostCLIArgv(
  target: string,
  endpoints: Endpoints,
  args: readonly string[],
): readonly string[] {
  return match(target)
    .with('preview', () => ['/app/preview/run-preview.sh', ...args])
    .otherwise(() => [
      process.execPath,
      getEndpoint(endpoints, 'cli'),
      ...args,
      '--config',
      getEndpoint(endpoints, 'config'),
    ]);
}

function getEndpoint(endpoints: Endpoints, name: string): string {
  const value = endpoints[name];

  if (value === undefined) {
    throw new Error(`the local harness's ready line names no ${name}`);
  }

  return value;
}
