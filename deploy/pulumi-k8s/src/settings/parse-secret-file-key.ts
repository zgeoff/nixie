export interface EntryField {
  readonly list: string;
  readonly id: string;
  readonly field: string;
}

// The field of one entry that a key of secretFiles names, such as home_models.attic.key_path, or null
// for a key of config.yaml itself.
export function parseSecretFileKey(key: string): EntryField | null {
  const [list = '', id, field] = key.split('.');

  return id === undefined || field === undefined ? null : { list, id, field };
}
