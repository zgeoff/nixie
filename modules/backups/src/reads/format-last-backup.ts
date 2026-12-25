// The line about the last good backup that the health page shows.
export function formatLastBackup(receivedAtMs: number | null, zone: string): string {
  if (receivedAtMs === null) {
    return 'No backup has reached storage yet.';
  }

  const time = new Intl.DateTimeFormat('en-GB', {
    timeZone: zone,
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(receivedAtMs);

  return `Last good backup: ${time}.`;
}
