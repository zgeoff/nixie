import { ROOT_KEY_FILE } from '../constants.ts';
import { buildSecretFileName } from './build-secret-file-name.ts';

// The keys that the component gives nixie itself, from where it mounts each thing. A key in
// config.yaml wins over them, so one here would point nixie away from its volume.
const OWN_KEYS = [
  'data_path',
  'root_key_path',
  'files_dir',
  'backup_dir',
  'port',
  'listen',
] as const;

// Why these keys can't make a config.yaml, or null. It names the key, and never a value.
export function findSettingsIssue(
  settingKeys: readonly string[],
  secretFileKeys: readonly string[],
): string | null {
  const keys = [...settingKeys, ...secretFileKeys];

  if (keys.includes('origin')) {
    return 'origin is an argument of its own, so leave it out of settings and secretFiles';
  }

  const own = keys.find((key) => OWN_KEYS.some((ownKey) => ownKey === key));

  if (own !== undefined) {
    return `the component sets ${own} itself, so leave it out of settings and secretFiles`;
  }

  const both = settingKeys.find((key) => secretFileKeys.includes(key));

  if (both !== undefined) {
    return `${both} is in both settings and secretFiles, so leave it out of one`;
  }

  const names = [ROOT_KEY_FILE, ...secretFileKeys.map((key) => buildSecretFileName(key))];
  const repeated = names.find((name, index) => names.indexOf(name) !== index);

  return repeated === undefined
    ? null
    : `two secrets would be the one file ${repeated}, so rename a key of secretFiles`;
}
