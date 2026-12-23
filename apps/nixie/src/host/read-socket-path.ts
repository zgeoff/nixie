import { existsSync, realpathSync } from 'node:fs';

// The running host's socket for the operator's commands, beside the store it holds. A link to the
// store leads to the same socket, so two starts on one store always meet there.
export function readSocketPath(dataPath: string): string {
  const storePath = existsSync(dataPath) ? realpathSync(dataPath) : dataPath;

  return `${storePath}.host.sock`;
}
