import { expect, test } from 'bun:test';
import { findCredentialBreach } from './find-credential-breach.ts';

function setupTest() {
  const volumes = [
    { source: 'data', target: '/backup', volume: { subpath: 'backup' } },
    { source: 'data', target: '/files', read_only: true, volume: { subpath: 'files' } },
    { source: 'restore', target: '/restore', volume: {} },
  ];

  return {
    volumes,
    build: (nixieEnv: Readonly<Record<string, string>>, mounts: readonly unknown[]) => ({
      services: {
        nixie: { environment: { NIXIE_BACKUP_DIR: '/data/backup', ...nixieEnv } },
        backup: {
          environment: { NIXIE_BACKUP_DATA_PASSWORD: 'data-word', AWS_SECRET_ACCESS_KEY: 'spade' },
          volumes: mounts,
        },
      },
    }),
  };
}

test('it finds no breach when each service holds only its own', () => {
  const ctx = setupTest();

  expect(findCredentialBreach(ctx.build({}, ctx.volumes))).toBeNull();
});

test.each(['NIXIE_BACKUP_DATA_PASSWORD', 'AWS_SECRET_ACCESS_KEY'])(
  'it finds %s of the backup job in the nixie service',
  (name) => {
    const ctx = setupTest();

    expect(findCredentialBreach(ctx.build({ [name]: 'spade' }, ctx.volumes))).toBe(
      `the nixie service holds ${name} of the backup job`,
    );
  },
);

test.each([
  ['the secrets beside its own', { source: 'secrets', target: '/run/secrets', volume: {} }],
  ['the whole data volume too', { source: 'data', target: '/data', volume: {} }],
])('it finds a backup service that mounts %s', (_name, mount) => {
  const ctx = setupTest();

  expect(findCredentialBreach(ctx.build({}, [...ctx.volumes, mount]))).toStartWith(
    'the backup service mounts ',
  );
});

test('it finds a backup service that can write to the files', () => {
  const ctx = setupTest();
  const volumes = ctx.volumes.map((mount) => ({ ...mount, read_only: false }));

  expect(findCredentialBreach(ctx.build({}, volumes))).toStartWith('the backup service mounts ');
});

test('it finds a backup service with no mount', () => {
  const ctx = setupTest();

  expect(findCredentialBreach(ctx.build({}, []))).toBe(
    'the backup service mounts nothing, not data/backup writes, data/files reads, restore/ writes',
  );
});
