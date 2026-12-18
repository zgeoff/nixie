// null when the name can't be read, so the page falls back to the session's ID.
export function formatSessionSubject(deviceName: string | null): string | null {
  return deviceName === null ? null : `the device “${deviceName}”`;
}
