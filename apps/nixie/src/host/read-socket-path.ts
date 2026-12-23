// The running host's socket for the operator's commands, beside the store it holds.
export function readSocketPath(dataPath: string): string {
  return `${dataPath}.host.sock`;
}
