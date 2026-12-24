import { expect, test } from 'bun:test';
import { readDeploymentSettings } from './read-deployment-settings.ts';

function setupTest() {
  return {
    // Reads the settings of a deployment whose only file is this one.
    read: (env: Readonly<Record<string, string>>, text: string) =>
      readDeploymentSettings(env, (path) =>
        path === '/etc/nixie/config.yaml'
          ? Promise.resolve(text)
          : Promise.reject(new Error(`no file at ${path}`)),
      ),
  };
}

test('it reads the variables alone when no setting names a file', async () => {
  const ctx = setupTest();

  const read = await ctx.read({ NIXIE_OWNER_NAME: 'Robin Ashgrove' }, 'port: 80');

  expect(read).toStrictEqual({
    kind: 'read',
    settings: { NIXIE_OWNER_NAME: 'Robin Ashgrove', NIXIE_OWNER_ZONE: 'UTC' },
  });
});

test('it takes a setting from the file over its variable, and keeps the other variables', async () => {
  const ctx = setupTest();

  const env = {
    NIXIE_CONFIG_PATH: '/etc/nixie/config.yaml',
    NIXIE_CODE_IMAGE: 'code-of-the-release',
    NIXIE_FILES_DIR: '/data/files',
  };

  const read = await ctx.read(env, 'code_image: code-of-the-shed\nport: 8080\n');

  expect(read).toStrictEqual({
    kind: 'read',
    settings: {
      NIXIE_CONFIG_PATH: '/etc/nixie/config.yaml',
      NIXIE_CODE_IMAGE: 'code-of-the-shed',
      NIXIE_FILES_DIR: '/data/files',
      NIXIE_OWNER_ZONE: 'UTC',
      NIXIE_PORT: 8080,
    },
  });
});

test('it refuses a file it cannot read, and goes on with the variables', async () => {
  const ctx = setupTest();
  const env = { NIXIE_CONFIG_PATH: '/etc/nixie/other.yaml', NIXIE_PORT: '8080' };

  const read = await ctx.read(env, '');

  expect(read).toStrictEqual({
    kind: 'refused',
    lines: [
      "refused bad-config: nixie can't read /etc/nixie/other.yaml, which NIXIE_CONFIG_PATH names; put the settings file there, and let nixie's user read it",
    ],
    settings: {
      NIXIE_CONFIG_PATH: '/etc/nixie/other.yaml',
      NIXIE_OWNER_ZONE: 'UTC',
      NIXIE_PORT: 8080,
    },
  });
});

test('it names every refused setting at once, with no value', async () => {
  const ctx = setupTest();
  const env = { NIXIE_CONFIG_PATH: '/etc/nixie/config.yaml', NIXIE_SPADE: 'marker-larkspur' };

  const read = await ctx.read(env, 'trowel: marker-larkspur\nowner_zone: marker-larkspur\n');

  expect(read).toMatchObject({
    kind: 'refused',
    lines: [
      'refused unknown-setting: nixie reads no setting named trowel from the settings file',
      'refused unknown-setting: nixie reads no setting named NIXIE_SPADE',
      'refused bad-setting: owner_zone in the settings file must be an IANA time zone, such as Australia/Sydney',
    ],
  });
});
