import { realpathSync } from 'node:fs';

// The running host's socket for the operator's commands, beside the store it holds. A link to the
// store leads to the same socket, so two starts on one store always meet there.
export function readSocketPath(dataPath: string): string {
  return `${readStorePath(dataPath)}.host.sock`;
}

function readStorePath(dataPath: string): string {
  try {
    return realpathSync(dataPath);
  } catch {
    // No store is there, or none that can be read, which the command itself refuses.
    return dataPath;
  }
}
