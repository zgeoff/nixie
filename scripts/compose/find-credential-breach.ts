import { isRecord } from '@zgeoff/std';

// What the backup job may mount: nixie's two folders, the files read-only, and where a fetched backup
// lands.
const backupMounts = ['data/backup writes', 'data/files reads', 'restore/ writes'];

// The storage's passwords reach the backup container alone, and nixie's secrets never reach it. Reads
// what `docker compose config` prints, and returns what is wrong, or null.
export function findCredentialBreach(config: unknown): string | null {
  const services = findField(config, 'services');
  const nixie = findField(services, 'nixie');
  const backup = findField(services, 'backup');
  const nixieEnv = toNames(findField(nixie, 'environment'));

  const shared = toNames(findField(backup, 'environment')).filter((name) =>
    nixieEnv.includes(name),
  );

  if (shared.length > 0) {
    return `the nixie service holds ${shared.join(', ')} of the backup job`;
  }

  const volumes = findField(backup, 'volumes');

  const mounts = (Array.isArray(volumes) ? volumes : [])
    .map((mount: unknown) => formatMount(mount))
    .toSorted();

  return Bun.deepEquals(mounts, backupMounts)
    ? null
    : `the backup service mounts ${mounts.join(', ') || 'nothing'}, not ${backupMounts.join(', ')}`;
}

function findField(value: unknown, key: string): unknown {
  return isRecord(value) ? value[key] : undefined;
}

function toNames(environment: unknown): readonly string[] {
  return isRecord(environment) ? Object.keys(environment) : [];
}

function formatMount(mount: unknown): string {
  const source = findField(mount, 'source');
  const subpath = findField(findField(mount, 'volume'), 'subpath');
  const access = findField(mount, 'read_only') === true ? 'reads' : 'writes';

  return `${toText(source)}/${toText(subpath)} ${access}`;
}

function toText(value: unknown): string {
  return typeof value === 'string' ? value : '';
}
