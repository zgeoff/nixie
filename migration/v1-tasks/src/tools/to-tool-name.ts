import { toBareName } from './to-bare-name';

// The name that a v1 tool has in v2, unless v2 renamed it.
export function toToolName(v1Name: string): string {
  return toBareName(v1Name).replaceAll(/[^a-zA-Z0-9_-]/gu, '_');
}
