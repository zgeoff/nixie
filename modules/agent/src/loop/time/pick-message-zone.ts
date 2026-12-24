// The zone a message shows its time in: the one given when the runtime can format it, else the default.
export function pickMessageZone(zone: unknown, defaultZone: string): string {
  return typeof zone === 'string' && isKnownZone(zone) ? zone : defaultZone;
}

function isKnownZone(zone: string): boolean {
  try {
    return new Intl.DateTimeFormat('en-US', { timeZone: zone }).resolvedOptions().timeZone !== '';
  } catch {
    return false;
  }
}
