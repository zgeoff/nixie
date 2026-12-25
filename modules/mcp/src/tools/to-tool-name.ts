// The name that a model calls the tool by, as the kernel makes it from the operation's name.
export function toToolName(serverName: string, toolName: string): string {
  return `${serverName}_${toolName.replaceAll(/[.-]/gu, '_')}`;
}
