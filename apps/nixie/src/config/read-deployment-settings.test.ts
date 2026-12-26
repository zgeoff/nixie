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
    unknownKeys: [],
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
    unknownKeys: [],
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
    unknownKeys: [],
  });
});

test('it lists each unknown key of the file, then each unknown variable, and refuses neither', async () => {
  const ctx = setupTest();
  const env = { NIXIE_CONFIG_PATH: '/etc/nixie/config.yaml', NIXIE_SPADE: 'marker-larkspur' };

  const read = await ctx.read(env, 'trowel: marker-larkspur\nport: 8080\n');

  expect(read).toStrictEqual({
    kind: 'read',
    settings: {
      NIXIE_CONFIG_PATH: '/etc/nixie/config.yaml',
      NIXIE_OWNER_ZONE: 'UTC',
      NIXIE_PORT: 8080,
    },
    unknownKeys: [{ key: 'trowel' }, { key: 'NIXIE_SPADE' }],
  });
});

test('it refuses a value of the file by its key, without the value', async () => {
  const ctx = setupTest();
  const env = { NIXIE_CONFIG_PATH: '/etc/nixie/config.yaml', NIXIE_PORT: 'marker-larkspur' };

  const read = await ctx.read(env, 'owner_zone: marker-larkspur\n');

  expect(read).toMatchObject({
    kind: 'refused',
    lines: [
      'refused bad-setting: owner_zone in the settings file must be an IANA time zone, such as Australia/Sydney',
      'refused bad-setting: NIXIE_PORT must be a port from 1 to 65535, or 0 for any free port',
    ],
  });
});

test('it says what is wrong in a mapping of the file, and asks for no JSON', async () => {
  const ctx = setupTest();
  const env = { NIXIE_CONFIG_PATH: '/etc/nixie/config.yaml' };

  const read = await ctx.read(
    env,
    'mcp_tool_overrides:\n  garden.water:\n    changes_data: marker-larkspur\n',
  );

  expect(read).toMatchObject({
    kind: 'refused',
    lines: [
      'refused bad-setting: mcp_tool_overrides in the settings file must map each tool, such as garden.water, to what you correct of it: at garden.water.changes_data, Invalid input: expected boolean, received string',
    ],
  });
});

test('it reads the events that wake the assistant from a list, and none of them from none', async () => {
  const ctx = setupTest();
  const env = { NIXIE_CONFIG_PATH: '/etc/nixie/config.yaml' };

  const read = await ctx.read(
    env,
    'coding_wake_started: [waiting, ended]\ncoding_wake_joined: [none]\n',
  );

  expect(read).toStrictEqual({
    kind: 'read',
    settings: {
      NIXIE_CONFIG_PATH: '/etc/nixie/config.yaml',
      NIXIE_CODING_WAKE_STARTED: ['waiting', 'ended'],
      NIXIE_CODING_WAKE_JOINED: [],
      NIXIE_OWNER_ZONE: 'UTC',
    },
    unknownKeys: [],
  });
});
