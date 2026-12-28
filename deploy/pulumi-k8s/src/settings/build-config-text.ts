import { BlockList, isIPv6 } from 'node:net';
import {
  BACKUP_FOLDER,
  DATA_PATH,
  FILES_FOLDER,
  NIXIE_PORT,
  ROOT_KEY_FILE,
  SECRETS_PATH,
} from '../constants.ts';
import type { NixieArgs, NixieSetting } from '../types.ts';
import { buildSecretFileName } from './build-secret-file-name.ts';
import { parseSecretFileKey } from './parse-secret-file-key.ts';
import type { EntryField } from './parse-secret-file-key.ts';

type Settings = Readonly<Record<string, NixieSetting | undefined>>;

const LOOPBACK = new BlockList();

LOOPBACK.addSubnet('127.0.0.0', 8, 'ipv4');
LOOPBACK.addAddress('::1', 'ipv6');

// The text of nixie's config.yaml, with one key on each line. Each value is JSON, which YAML reads as
// the same value, so a text that looks like a number stays a text.
export function buildConfigText(
  settings: Settings,
  secretFileKeys: readonly string[],
  deployment: Pick<NixieArgs, 'backup' | 'claimName'>,
): string {
  const paths: (readonly [string, string])[] = [];
  const listen = settings['listen'];

  if (typeof listen === 'string') {
    const address = listen.trim();
    const family = isIPv6(address) ? 'ipv6' : 'ipv4';

    if (address === '' || LOOPBACK.check(address, family)) {
      throw new Error(
        "settings can't take a loopback or empty listen address because probes use the pod IP",
      );
    }
  }

  const filled = Object.fromEntries(
    Object.entries(settings).filter(([, value]) => value !== undefined),
  );

  for (const key of secretFileKeys) {
    const path = `${SECRETS_PATH}/${buildSecretFileName(key)}`;
    const target = parseSecretFileKey(key);

    if (target === null) {
      if (Object.hasOwn(filled, key)) {
        throw new Error(
          `secretFiles can't take ${key}: settings already has ${key}, so leave one of them out`,
        );
      }

      paths.push([key, path]);
    } else {
      filled[target.list] = buildFilledList(filled[target.list], { ...target, key, path });
    }
  }

  const fixed = {
    port: NIXIE_PORT,
    root_key_path: `${SECRETS_PATH}/${ROOT_KEY_FILE}`,
    ...(deployment.claimName === undefined && { data_path: `${DATA_PATH}/nixie.db` }),
    ...(deployment.backup !== undefined &&
      deployment.backup.script === undefined && {
        backup_dir: `${DATA_PATH}/${BACKUP_FOLDER}`,
        files_dir: `${DATA_PATH}/${FILES_FOLDER}`,
      }),
  };

  for (const [key, expected] of Object.entries(fixed)) {
    const fromSecret = secretFileKeys.includes(key);

    if (fromSecret || (filled[key] !== undefined && filled[key] !== expected)) {
      const source = fromSecret ? 'secretFiles' : 'settings';

      throw new Error(`${source} can't take ${key}: the deployment fixes ${key}, so leave it out`);
    }
  }

  return [...Object.entries(filled), ...paths]
    .map(([key, value]) => `${JSON.stringify(key)}: ${JSON.stringify(value)}\n`)
    .join('');
}

interface EntryFile extends EntryField {
  readonly key: string;
  readonly path: string;
}

type SettingList = Extract<NixieSetting, readonly unknown[]>;

type SettingEntry = Exclude<SettingList[number], string>;

// The list with the path in the entry's field. A refusal names the key and never repeats a setting,
// since a misplaced secret could sit in one.
function buildFilledList(list: NixieSetting | undefined, file: EntryFile): readonly SettingEntry[] {
  if (!isSettingList(list)) {
    throw new Error(`secretFiles can't take ${file.key}: settings has no list ${file.list}`);
  }

  const entries = list.filter((entry) => typeof entry !== 'string');
  const index = entries.findIndex((one) => one['id'] === file.id);
  const entry = entries[index];

  if (entry === undefined) {
    throw new Error(
      `secretFiles can't take ${file.key}: ${file.list} in settings has no entry with the ID ${file.id}`,
    );
  }

  if (Object.hasOwn(entry, file.field)) {
    throw new Error(
      `secretFiles can't take ${file.key}: that entry in settings already has a ${file.field}, so leave one of them out`,
    );
  }

  return entries.with(index, { ...entry, [file.field]: file.path });
}

function isSettingList(value: NixieSetting | undefined): value is SettingList {
  return Array.isArray(value);
}
