// The zone a message shows its time in: the one given when the runtime knows it, else the default.
export function pickMessageZone(zone: unknown, defaultZone: string): string {
  return typeof zone === 'string' && isKnownZone(zone) ? zone : defaultZone;
}

function isKnownZone(zone: string): boolean {
  return Intl.supportedValuesOf('timeZone').includes(zone) || zone === 'UTC';
}
