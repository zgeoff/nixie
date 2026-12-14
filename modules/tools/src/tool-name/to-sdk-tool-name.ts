// Keep the name stable across tool declarations, stored messages and later tool rounds.
export function toSDKToolName(name: string): string {
  return `mcp__nixie__${name.replaceAll(/[^a-zA-Z0-9_-]/gu, '_')}`;
}
