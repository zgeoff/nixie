import { readSettings } from '@heynixie/environment';
import type { UnknownKey } from '@heynixie/environment';
import type { Retention } from '../types.ts';
import { jobEnvSchema } from './job-env-schema.ts';

export interface RepositorySettings {
  // The address of the storage, which can hold a credential.
  readonly address: string;
  readonly password: string;
}

export interface JobSettings {
  // The folder that nixie shares with the job. Null for a fetch, which needs none.
  readonly backupDir: string | null;

  // The folder of nixie's files, or null when they live in the store.
  readonly filesDir: string | null;
  readonly resticPath: string;
  readonly data: RepositorySettings;
  readonly keys: RepositorySettings;
  readonly retention: Retention;

  // How long the loop waits between two passes.
  readonly pollMs: number;

  // The environment that the storage's own client reads, such as its credentials.
  readonly storageEnv: Readonly<Record<string, string>>;
}

export type JobSettingsRead =
  | {
      readonly kind: 'read';
      readonly settings: JobSettings;
      readonly unknownKeys: readonly UnknownKey[];
    }

  // One line for each setting refused, ready to print. No line holds a value.
  | { readonly kind: 'refused'; readonly lines: readonly string[] };

const REPOSITORY_NAMES = [
  'NIXIE_BACKUP_DATA_REPOSITORY',
  'NIXIE_BACKUP_DATA_PASSWORD',
  'NIXIE_BACKUP_KEY_REPOSITORY',
  'NIXIE_BACKUP_KEY_PASSWORD',
] as const;

export function readJobSettings(
  env: Readonly<Record<string, string | undefined>>,
): JobSettingsRead {
  const read = readSettings({ env, prefix: 'NIXIE_', schema: jobEnvSchema, elsewhere: {} });

  if (read.kind === 'refused') {
    return { kind: 'refused', lines: read.lines };
  }

  const given = read.settings;
  const data = pickRepository(given.NIXIE_BACKUP_DATA_REPOSITORY, given.NIXIE_BACKUP_DATA_PASSWORD);
  const keys = pickRepository(given.NIXIE_BACKUP_KEY_REPOSITORY, given.NIXIE_BACKUP_KEY_PASSWORD);

  if (data === null || keys === null) {
    const missing = REPOSITORY_NAMES.filter((name) => given[name] === undefined);

    return {
      kind: 'refused',
      lines: missing.map((name) => `refused no-setting: set ${name}`),
    };
  }

  if (data.address === keys.address) {
    return {
      kind: 'refused',
      lines: [
        'refused one-repository: NIXIE_BACKUP_DATA_REPOSITORY and NIXIE_BACKUP_KEY_REPOSITORY name one repository; give the keys one of their own, because it keeps the newest keys alone, so what you forget leaves every backup',
      ],
    };
  }

  return {
    kind: 'read',
    settings: {
      backupDir: given.NIXIE_BACKUP_DIR ?? null,
      filesDir: given.NIXIE_FILES_DIR ?? null,
      resticPath: given.NIXIE_BACKUP_RESTIC,
      data,
      keys,
      retention: {
        hourly: given.NIXIE_BACKUP_KEEP_HOURLY,
        daily: given.NIXIE_BACKUP_KEEP_DAILY,
        weekly: given.NIXIE_BACKUP_KEEP_WEEKLY,
        monthly: given.NIXIE_BACKUP_KEEP_MONTHLY,
      },
      pollMs: given.NIXIE_BACKUP_POLL_SECONDS,
      storageEnv: pickStorageEnv(env),
    },
    unknownKeys: read.unknownKeys,
  };
}

function pickRepository(
  address: string | undefined,
  password: string | undefined,
): RepositorySettings | null {
  return address === undefined || password === undefined ? null : { address, password };
}

// restic reads a password file or command before the password it is given, so one left in the
// environment would open both repositories with the same password.
function pickStorageEnv(
  env: Readonly<Record<string, string | undefined>>,
): Readonly<Record<string, string>> {
  return Object.fromEntries(
    Object.entries(env).filter(
      (entry): entry is [string, string] =>
        entry[1] !== undefined && !/^(?:NIXIE_|RESTIC_PASSWORD|RESTIC_REPOSITORY)/u.test(entry[0]),
    ),
  );
}
