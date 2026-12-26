import { ROOT_KEY_FILE } from '../constants.ts';
import { buildSecretFileName } from './build-secret-file-name.ts';

// A key of config.yaml, or a list in it, an entry's ID and a field. Each part holds only what a key of
// a Kubernetes Secret may hold.
const SECRET_FILE_KEY = /^[\w-]+(?:\.[\w-]+\.[\w-]+)?$/u;

// Throws for a key that names no file of its own. The files share one folder with the root key.
export function assertSecretFileKeys(keys: readonly string[]): void {
  const holders = new Map([[ROOT_KEY_FILE, 'rootKey']]);

  for (const key of keys) {
    const name = buildSecretFileName(key);

    if (name === '' || !SECRET_FILE_KEY.test(key)) {
      throw new Error(
        `secretFiles can't take ${key}: name a key of config.yaml, such as impd_token_path, or a field of one entry by its ID, such as home_models.attic.key_path`,
      );
    }

    const holder = holders.get(name);

    if (holder !== undefined) {
      throw new Error(`secretFiles can't take ${key}: its file would replace the one of ${holder}`);
    }

    holders.set(name, key);
  }
}
