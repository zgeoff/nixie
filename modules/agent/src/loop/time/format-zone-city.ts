// The city a zone is named for, such as New York for America/New_York.
export function formatZoneCity(zone: string): string {
  return (zone.split('/').at(-1) ?? zone).replaceAll('_', ' ');
}
