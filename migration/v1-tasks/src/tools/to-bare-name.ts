import { V1_SDK_PREFIX } from '@heynixie/v1-definitions';

// A v1 tool's name without the prefix of v1's SDK.
export function toBareName(v1Name: string): string {
  return v1Name.startsWith(V1_SDK_PREFIX) ? v1Name.slice(V1_SDK_PREFIX.length) : v1Name;
}
