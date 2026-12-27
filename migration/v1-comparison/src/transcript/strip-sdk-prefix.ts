const V1_SDK_PREFIX = 'mcp__nixie__';

// Drops the prefix that v1's harness put on each tool name. The model was never told it.
export function stripSDKPrefix(name: string): string {
  return name.startsWith(V1_SDK_PREFIX) ? name.slice(V1_SDK_PREFIX.length) : name;
}
