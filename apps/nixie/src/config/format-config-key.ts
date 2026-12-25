// The key of a setting in the settings file: NIXIE_OWNER_ZONE is owner_zone.
export function formatConfigKey(name: string): string {
  return name.slice('NIXIE_'.length).toLowerCase();
}
