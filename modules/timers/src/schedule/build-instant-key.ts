// The key of a minute, hour or one-shot fire: the instant in UTC.
export function buildInstantKey(key: string, instantMs: number): string {
  return `${key}|${new Date(instantMs).toISOString()}`;
}
