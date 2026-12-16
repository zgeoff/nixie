// The key of a minute, hour or one-shot fire: the instant in UTC.
export function buildInstantKey(jobID: string, instantMs: number): string {
  return `${jobID}|${new Date(instantMs).toISOString()}`;
}
