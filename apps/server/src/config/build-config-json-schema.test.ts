import { expect, onTestFinished, test } from 'bun:test';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { deploymentConfigSchema } from '../deployment/deployment-config-schema';
import { getConfigValidator } from '../test-utils/get-config-validator';
import { buildConfigJSONSchema } from './build-config-json-schema';

function setupTest() {
  return { validate: getConfigValidator() };
}

// Each release publishes the committed file, and the schema check reads it at the last release
// tag, so the file must match the schema it was cut with. Run `bun run --cwd apps/server
// config-schema` to rewrite it.
test('it matches the committed config.schema.json', async () => {
  const committed = await readFile(join(import.meta.dir, '..', '..', 'config.schema.json'), 'utf8');

  expect(`${JSON.stringify(buildConfigJSONSchema(), null, 2)}\n`).toBe(committed);
});

test('it builds the same schema from the same configuration', () => {
  expect(buildConfigJSONSchema()).toStrictEqual(buildConfigJSONSchema());
});

test('it accepts the example configuration in the Kubernetes reference manifests', async () => {
  Object.assign(globalThis, { NIXIE_TEST_BUILD: false });

  onTestFinished(() => {
    Object.assign(globalThis, { NIXIE_TEST_BUILD: true });
  });

  const ctx = setupTest();

  const text = await readFile(
    join(import.meta.dir, '..', '..', '..', '..', 'deploy', 'kubernetes', 'config.yaml'),
    'utf8',
  );

  const manifestSchema = z.looseObject({
    metadata: z.looseObject({ name: z.string() }),
    data: z.record(z.string(), z.string()),
  });

  const manifests = z.array(manifestSchema).parse(Bun.YAML.parse(text));

  const example = manifests.find((manifest) => manifest.metadata.name === 'nixie-config')?.data[
    'config.yaml'
  ];

  invariant(example !== undefined);

  const result = ctx.validate(Bun.YAML.parse(example));

  expect(result.errors).toStrictEqual([]);
});

test('it accepts a configuration with only the required sections', () => {
  Object.assign(globalThis, { NIXIE_TEST_BUILD: false });

  onTestFinished(() => {
    Object.assign(globalThis, { NIXIE_TEST_BUILD: true });
  });

  const ctx = setupTest();

  const result = ctx.validate({
    models: {
      profiles: {
        main: {
          harness: 'agent-sdk',
          base_url: 'https://models.example.com',
          credential: 'deployment:models',
          auth_header: 'bearer',
          model: 'model-large',
          outside_claude: false,
          effort: 'medium',
          prices: { input: 1, cache_write: 1, cache_write_1h: 1, cached_input: 0.1, output: 4 },
        },
      },
      roles: { conversation: 'main' },
    },
    imp: { url: 'https://impd.example.com', host_addresses: ['192.0.2.10/32'] },
    definitions: { source: { kind: 'path', path: '/definitions' } },
  });

  expect(result.errors).toStrictEqual([]);
});

test.each([
  {
    name: 'with prices',
    prices: { input: 1, cache_write: 1, cache_write_1h: 1, cached_input: 0.1, output: 4 },
    isAccepted: false,
  },
  { name: 'with no prices', prices: undefined, isAccepted: true },
])('it agrees with the runtime check on a profile $name beside a spendStop section', (row) => {
  Object.assign(globalThis, { NIXIE_TEST_BUILD: false });

  onTestFinished(() => {
    Object.assign(globalThis, { NIXIE_TEST_BUILD: true });
  });

  const ctx = setupTest();

  const config = {
    models: {
      profiles: {
        main: {
          harness: 'agent-sdk',
          base_url: 'https://models.example.com',
          credential: 'deployment:models',
          auth_header: 'bearer',
          model: 'model-large',
          outside_claude: false,
          effort: 'medium',
          ...(row.prices === undefined ? {} : { prices: row.prices }),
        },
      },
      roles: { conversation: 'main' },
    },
    imp: { url: 'https://impd.example.com', host_addresses: ['192.0.2.10/32'] },
    definitions: { source: { kind: 'path', path: '/definitions' } },
    spendStop: {
      control: 'https://gateway.example.com:9000',
      token: 'deployment:gateway_token',
      modelURL: 'https://gateway.example.com',
    },
  };

  const isPublished = ctx.validate(config).valid;
  const isRuntime = deploymentConfigSchema.safeParse(config).success;

  expect([isPublished, isRuntime]).toStrictEqual([row.isAccepted, row.isAccepted]);
});

test('it accepts a loop profile, which a release build gives the conversation role', () => {
  Object.assign(globalThis, { NIXIE_TEST_BUILD: false });

  onTestFinished(() => {
    Object.assign(globalThis, { NIXIE_TEST_BUILD: true });
  });

  const ctx = setupTest();

  const config = {
    models: {
      profiles: {
        main: {
          harness: 'loop',
          api: 'anthropic-messages',
          base_url: 'https://models.example.com',
          credential: 'deployment:models',
          model: 'model-large',
          effort: 'medium',
          context_window: 200_000,
          prices: { input: 1, cache_write: 1, cache_write_1h: 1, cached_input: 0.1, output: 4 },
        },
        voice: {
          harness: 'agent-sdk',
          base_url: 'https://models.example.com',
          credential: 'deployment:models',
          auth_header: 'x-api-key',
          model: 'claude-haiku-5-5',
          effort: 'medium',
          prices: { input: 1, cache_write: 1, cache_write_1h: 1, cached_input: 0.1, output: 4 },
        },
      },
      roles: { conversation: 'main', call: 'voice' },
    },
    imp: { url: 'https://impd.example.com', host_addresses: ['192.0.2.10/32'] },
    definitions: { source: { kind: 'path', path: '/definitions' } },
  };

  const isPublished = ctx.validate(config).valid;
  const isRuntime = deploymentConfigSchema.safeParse(config).success;

  expect([isPublished, isRuntime]).toStrictEqual([true, true]);
});

test.each([
  {
    name: 'an ftp base_url',
    profile: { api: 'anthropic-messages', base_url: 'ftp://models.example.com' },
    isAccepted: false,
  },
  {
    name: 'a base_url with a query',
    profile: { api: 'anthropic-messages', base_url: 'https://models.example.com/v1?key=1' },
    isAccepted: false,
  },
  {
    name: 'a base_url with a fragment',
    profile: { api: 'anthropic-messages', base_url: 'https://models.example.com/v1#top' },
    isAccepted: false,
  },
  {
    name: 'a base_url with a *',
    profile: { api: 'anthropic-messages', base_url: 'https://models.example.com/*' },
    isAccepted: false,
  },
  {
    name: 'a base_url with a user name',
    profile: { api: 'anthropic-messages', base_url: 'https://reed@models.example.com' },
    isAccepted: false,
  },
  {
    name: 'a base_url with an empty user name',
    profile: { api: 'anthropic-messages', base_url: 'https://@models.example.com' },
    isAccepted: true,
  },
  {
    name: 'a base_url with port 65536',
    profile: { api: 'anthropic-messages', base_url: 'https://models.example.com:65536' },
    isAccepted: false,
  },
  {
    name: 'a base_url with port 65535',
    profile: { api: 'anthropic-messages', base_url: 'https://models.example.com:65535' },
    isAccepted: true,
  },
  {
    name: 'a base_url with a path',
    profile: { api: 'anthropic-messages', base_url: 'https://models.example.com/v1' },
    isAccepted: true,
  },
  {
    name: 'a plan login on openai-responses away from chatgpt.com',
    profile: {
      api: 'openai-responses',
      base_url: 'https://models.example.com',
      plan_login: true,
    },
    isAccepted: false,
  },
  {
    name: 'a plan login on openai-responses at chatgpt.com',
    profile: { api: 'openai-responses', base_url: 'https://chatgpt.com', plan_login: true },
    isAccepted: true,
  },
  {
    name: 'a plan login on anthropic-messages',
    profile: {
      api: 'anthropic-messages',
      base_url: 'https://models.example.com',
      plan_login: true,
    },
    isAccepted: true,
  },
])('it agrees with the runtime check on a loop profile with $name', (row) => {
  Object.assign(globalThis, { NIXIE_TEST_BUILD: false });

  onTestFinished(() => {
    Object.assign(globalThis, { NIXIE_TEST_BUILD: true });
  });

  const ctx = setupTest();

  const config = {
    models: {
      profiles: {
        main: {
          harness: 'loop',
          credential: 'deployment:models',
          model: 'model-large',
          effort: 'medium',
          context_window: 200_000,
          ...row.profile,
        },
        voice: {
          harness: 'agent-sdk',
          base_url: 'https://models.example.com',
          credential: 'deployment:models',
          auth_header: 'x-api-key',
          model: 'claude-haiku-5-5',
          effort: 'medium',
        },
      },
      roles: { conversation: 'main', call: 'voice' },
    },
    imp: { url: 'https://impd.example.com', host_addresses: ['192.0.2.10/32'] },
    definitions: { source: { kind: 'path', path: '/definitions' } },
    spendStop: {
      control: 'https://gateway.example.com:9000',
      token: 'deployment:gateway_token',
      modelURL: 'https://gateway.example.com',
    },
  };

  const isPublished = ctx.validate(config).valid;
  const isRuntime = deploymentConfigSchema.safeParse(config).success;

  expect([isPublished, isRuntime]).toStrictEqual([row.isAccepted, row.isAccepted]);
});

test.each([
  { name: 'that names it', roles: { conversation: 'main', call: 'main' } },
  { name: "that takes the conversation's profile", roles: { conversation: 'main' } },
])('it accepts a call role on a loop profile $name, which a release build refuses', (row) => {
  Object.assign(globalThis, { NIXIE_TEST_BUILD: false });

  onTestFinished(() => {
    Object.assign(globalThis, { NIXIE_TEST_BUILD: true });
  });

  const ctx = setupTest();

  const config = {
    models: {
      profiles: {
        main: {
          harness: 'loop',
          api: 'anthropic-messages',
          base_url: 'https://models.example.com',
          credential: 'deployment:models',
          model: 'model-large',
          effort: 'medium',
          context_window: 200_000,
          prices: { input: 1, cache_write: 1, cache_write_1h: 1, cached_input: 0.1, output: 4 },
        },
      },
      roles: row.roles,
    },
    imp: { url: 'https://impd.example.com', host_addresses: ['192.0.2.10/32'] },
    definitions: { source: { kind: 'path', path: '/definitions' } },
  };

  const isSchemaValid = ctx.validate(config).valid;
  const isNixieValid = deploymentConfigSchema.safeParse(config).success;

  expect(isSchemaValid).toBeTrue();
  expect(isNixieValid).toBeFalse();
});

test('it accepts a ChatGPT plan login on a loop profile with no spendStop section, which a release build refuses', () => {
  Object.assign(globalThis, { NIXIE_TEST_BUILD: false });

  onTestFinished(() => {
    Object.assign(globalThis, { NIXIE_TEST_BUILD: true });
  });

  const ctx = setupTest();

  const config = {
    models: {
      profiles: {
        main: {
          harness: 'loop',
          api: 'openai-responses',
          base_url: 'https://chatgpt.com',
          credential: 'deployment:models',
          plan_login: true,
          model: 'model-large',
          effort: 'medium',
          context_window: 200_000,
          prices: { input: 1, cache_write: 1, cache_write_1h: 1, cached_input: 0.1, output: 4 },
        },
        voice: {
          harness: 'agent-sdk',
          base_url: 'https://models.example.com',
          credential: 'deployment:models',
          auth_header: 'x-api-key',
          model: 'claude-haiku-5-5',
          effort: 'medium',
          prices: { input: 1, cache_write: 1, cache_write_1h: 1, cached_input: 0.1, output: 4 },
        },
      },
      roles: { conversation: 'main', call: 'voice' },
    },
    imp: { url: 'https://impd.example.com', host_addresses: ['192.0.2.10/32'] },
    definitions: { source: { kind: 'path', path: '/definitions' } },
  };

  const isPublished = ctx.validate(config).valid;
  const isRuntime = deploymentConfigSchema.safeParse(config).success;

  expect([isPublished, isRuntime]).toStrictEqual([true, false]);
});

test('it refuses an unknown key in a section', () => {
  Object.assign(globalThis, { NIXIE_TEST_BUILD: false });

  onTestFinished(() => {
    Object.assign(globalThis, { NIXIE_TEST_BUILD: true });
  });

  const ctx = setupTest();

  const result = ctx.validate({
    server: { port: 8080, ports: 8081 },
    models: {
      profiles: {
        main: {
          harness: 'agent-sdk',
          base_url: 'https://models.example.com',
          credential: 'deployment:models',
          auth_header: 'bearer',
          model: 'model-large',
          outside_claude: false,
          effort: 'medium',
          prices: { input: 1, cache_write: 1, cache_write_1h: 1, cached_input: 0.1, output: 4 },
        },
      },
      roles: { conversation: 'main' },
    },
    imp: { url: 'https://impd.example.com', host_addresses: ['192.0.2.10/32'] },
    definitions: { source: { kind: 'path', path: '/definitions' } },
  });

  expect(result.errors).toPartiallyContain({
    keyword: 'additionalProperties',
    instanceLocation: '#/server',
  });
});

test.each([
  {
    name: 'the fastmail host with a credential',
    mail: { address: 'assistant@nixie.example.org', host: 'fastmail', credential: 'deployment:fm' },
    isPublished: true,
    isRuntime: true,
  },
  {
    name: 'the fastmail host with no credential',
    mail: { address: 'assistant@nixie.example.org', host: 'fastmail' },
    isPublished: false,
    isRuntime: false,
  },
  {
    name: 'no host, which is the host in memory',
    mail: { address: 'assistant@nixie.example.org' },
    isPublished: false,
    isRuntime: true,
  },
])('it checks a mail section with $name as a release build does', (row) => {
  Object.assign(globalThis, { NIXIE_TEST_BUILD: false });

  onTestFinished(() => {
    Object.assign(globalThis, { NIXIE_TEST_BUILD: true });
  });

  const ctx = setupTest();

  const config = {
    models: {
      profiles: {
        main: {
          harness: 'agent-sdk',
          base_url: 'https://models.example.com',
          credential: 'deployment:models',
          auth_header: 'bearer',
          model: 'model-large',
          outside_claude: false,
          effort: 'medium',
          prices: { input: 1, cache_write: 1, cache_write_1h: 1, cached_input: 0.1, output: 4 },
        },
      },
      roles: { conversation: 'main' },
    },
    imp: { url: 'https://impd.example.com', host_addresses: ['192.0.2.10/32'] },
    definitions: { source: { kind: 'path', path: '/definitions' } },
    mail: row.mail,
  };

  const isPublished = ctx.validate(config).valid;
  const isRuntime = deploymentConfigSchema.safeParse(config).success;

  expect([isPublished, isRuntime]).toStrictEqual([row.isPublished, row.isRuntime]);
});

test('it refuses a credential that is not a deployment reference', () => {
  Object.assign(globalThis, { NIXIE_TEST_BUILD: false });

  onTestFinished(() => {
    Object.assign(globalThis, { NIXIE_TEST_BUILD: true });
  });

  const ctx = setupTest();

  const result = ctx.validate({
    models: {
      profiles: {
        main: {
          harness: 'agent-sdk',
          base_url: 'https://models.example.com',
          credential: 'plain-text-key',
          auth_header: 'bearer',
          model: 'model-large',
          outside_claude: false,
          effort: 'medium',
          prices: { input: 1, cache_write: 1, cache_write_1h: 1, cached_input: 0.1, output: 4 },
        },
      },
      roles: { conversation: 'main' },
    },
    imp: { url: 'https://impd.example.com', host_addresses: ['192.0.2.10/32'] },
    definitions: { source: { kind: 'path', path: '/definitions' } },
  });

  expect(result.errors).toPartiallyContain({
    instanceLocation: '#/models/profiles/main/credential',
  });
});

test('it refuses the test sandbox, which a release build does not hold', () => {
  Object.assign(globalThis, { NIXIE_TEST_BUILD: false });

  onTestFinished(() => {
    Object.assign(globalThis, { NIXIE_TEST_BUILD: true });
  });

  const ctx = setupTest();

  const result = ctx.validate({
    models: {
      profiles: {
        main: {
          harness: 'agent-sdk',
          base_url: 'https://models.example.com',
          credential: 'deployment:models',
          auth_header: 'bearer',
          model: 'model-large',
          outside_claude: false,
          effort: 'medium',
          prices: { input: 1, cache_write: 1, cache_write_1h: 1, cached_input: 0.1, output: 4 },
        },
      },
      roles: { conversation: 'main' },
    },
    sandbox: { adapter: 'test' },
    imp: { url: 'https://impd.example.com', host_addresses: ['192.0.2.10/32'] },
    definitions: { source: { kind: 'path', path: '/definitions' } },
  });

  expect(result.errors).toPartiallyContain({ instanceLocation: '#/sandbox/adapter' });
});

test('it refuses a model URL that is not HTTP', () => {
  Object.assign(globalThis, { NIXIE_TEST_BUILD: false });

  onTestFinished(() => {
    Object.assign(globalThis, { NIXIE_TEST_BUILD: true });
  });

  const ctx = setupTest();

  const result = ctx.validate({
    models: {
      profiles: {
        main: {
          harness: 'agent-sdk',
          base_url: 'ftp://models.example.com',
          credential: 'deployment:models',
          auth_header: 'bearer',
          model: 'model-large',
          outside_claude: false,
          effort: 'medium',
          prices: { input: 1, cache_write: 1, cache_write_1h: 1, cached_input: 0.1, output: 4 },
        },
      },
      roles: { conversation: 'main' },
    },
    imp: { url: 'https://impd.example.com', host_addresses: ['192.0.2.10/32'] },
    definitions: { source: { kind: 'path', path: '/definitions' } },
  });

  expect(result.errors).toPartiallyContain({
    instanceLocation: '#/models/profiles/main/base_url',
  });
});

test.each([
  [
    'a configuration with only the required sections',
    {
      models: {
        profiles: {
          main: {
            harness: 'agent-sdk',
            base_url: 'https://models.example.com',
            credential: 'deployment:models',
            auth_header: 'bearer',
            model: 'model-large',
            outside_claude: false,
            effort: 'medium',
            prices: { input: 1, cache_write: 1, cache_write_1h: 1, cached_input: 0.1, output: 4 },
          },
        },
        roles: { conversation: 'main' },
      },
      imp: { url: 'https://impd.example.com', host_addresses: ['192.0.2.10/32'] },
      definitions: { source: { kind: 'path', path: '/definitions' } },
    },
    true,
  ],
  [
    'the test sandbox',
    {
      models: {
        profiles: {
          main: {
            harness: 'agent-sdk',
            base_url: 'https://models.example.com',
            credential: 'deployment:models',
            auth_header: 'bearer',
            model: 'model-large',
            outside_claude: false,
            effort: 'medium',
            prices: { input: 1, cache_write: 1, cache_write_1h: 1, cached_input: 0.1, output: 4 },
          },
        },
        roles: { conversation: 'main' },
      },
      sandbox: { adapter: 'test' },
      imp: { url: 'https://impd.example.com', host_addresses: ['192.0.2.10/32'] },
      definitions: { source: { kind: 'path', path: '/definitions' } },
    },
    false,
  ],
  [
    'the imp sandbox set by name',
    {
      models: {
        profiles: {
          main: {
            harness: 'agent-sdk',
            base_url: 'https://models.example.com',
            credential: 'deployment:models',
            auth_header: 'bearer',
            model: 'model-large',
            outside_claude: false,
            effort: 'medium',
            prices: { input: 1, cache_write: 1, cache_write_1h: 1, cached_input: 0.1, output: 4 },
          },
        },
        roles: { conversation: 'main' },
      },
      sandbox: { adapter: 'imp' },
      imp: { url: 'https://impd.example.com', host_addresses: ['192.0.2.10/32'] },
      definitions: { source: { kind: 'path', path: '/definitions' } },
    },
    true,
  ],
  [
    'no imp section',
    {
      models: {
        profiles: {
          main: {
            harness: 'agent-sdk',
            base_url: 'https://models.example.com',
            credential: 'deployment:models',
            auth_header: 'bearer',
            model: 'model-large',
            outside_claude: false,
            effort: 'medium',
            prices: { input: 1, cache_write: 1, cache_write_1h: 1, cached_input: 0.1, output: 4 },
          },
        },
        roles: { conversation: 'main' },
      },
      definitions: { source: { kind: 'path', path: '/definitions' } },
    },
    false,
  ],
  [
    'an FTP model URL',
    {
      models: {
        profiles: {
          main: {
            harness: 'agent-sdk',
            base_url: 'ftp://models.example.com',
            credential: 'deployment:models',
            auth_header: 'bearer',
            model: 'model-large',
            outside_claude: false,
            effort: 'medium',
            prices: { input: 1, cache_write: 1, cache_write_1h: 1, cached_input: 0.1, output: 4 },
          },
        },
        roles: { conversation: 'main' },
      },
      imp: { url: 'https://impd.example.com', host_addresses: ['192.0.2.10/32'] },
      definitions: { source: { kind: 'path', path: '/definitions' } },
    },
    false,
  ],
  [
    'a model URL with no slashes after the scheme',
    {
      models: {
        profiles: {
          main: {
            harness: 'agent-sdk',
            base_url: 'https:models.example.com',
            credential: 'deployment:models',
            auth_header: 'bearer',
            model: 'model-large',
            outside_claude: false,
            effort: 'medium',
            prices: { input: 1, cache_write: 1, cache_write_1h: 1, cached_input: 0.1, output: 4 },
          },
        },
        roles: { conversation: 'main' },
      },
      imp: { url: 'https://impd.example.com', host_addresses: ['192.0.2.10/32'] },
      definitions: { source: { kind: 'path', path: '/definitions' } },
    },
    false,
  ],
  [
    'a model URL with an uppercase scheme',
    {
      models: {
        profiles: {
          main: {
            harness: 'agent-sdk',
            base_url: 'HTTPS://models.example.com',
            credential: 'deployment:models',
            auth_header: 'bearer',
            model: 'model-large',
            outside_claude: false,
            effort: 'medium',
            prices: { input: 1, cache_write: 1, cache_write_1h: 1, cached_input: 0.1, output: 4 },
          },
        },
        roles: { conversation: 'main' },
      },
      imp: { url: 'https://impd.example.com', host_addresses: ['192.0.2.10/32'] },
      definitions: { source: { kind: 'path', path: '/definitions' } },
    },
    true,
  ],
  [
    'a plain HTTP imp URL',
    {
      models: {
        profiles: {
          main: {
            harness: 'agent-sdk',
            base_url: 'https://models.example.com',
            credential: 'deployment:models',
            auth_header: 'bearer',
            model: 'model-large',
            outside_claude: false,
            effort: 'medium',
            prices: { input: 1, cache_write: 1, cache_write_1h: 1, cached_input: 0.1, output: 4 },
          },
        },
        roles: { conversation: 'main' },
      },
      imp: { url: 'http://impd.example.com:8443', host_addresses: ['192.0.2.10/32'] },
      definitions: { source: { kind: 'path', path: '/definitions' } },
    },
    true,
  ],
  [
    'an FTP imp URL',
    {
      models: {
        profiles: {
          main: {
            harness: 'agent-sdk',
            base_url: 'https://models.example.com',
            credential: 'deployment:models',
            auth_header: 'bearer',
            model: 'model-large',
            outside_claude: false,
            effort: 'medium',
            prices: { input: 1, cache_write: 1, cache_write_1h: 1, cached_input: 0.1, output: 4 },
          },
        },
        roles: { conversation: 'main' },
      },
      imp: { url: 'ftp://impd.example.com', host_addresses: ['192.0.2.10/32'] },
      definitions: { source: { kind: 'path', path: '/definitions' } },
    },
    false,
  ],
  [
    'no conversation role',
    {
      models: {
        profiles: {
          main: {
            harness: 'agent-sdk',
            base_url: 'https://models.example.com',
            credential: 'deployment:models',
            auth_header: 'bearer',
            model: 'model-large',
            outside_claude: false,
            effort: 'medium',
            prices: { input: 1, cache_write: 1, cache_write_1h: 1, cached_input: 0.1, output: 4 },
          },
        },
        roles: { task: 'main' },
      },
      imp: { url: 'https://impd.example.com', host_addresses: ['192.0.2.10/32'] },
      definitions: { source: { kind: 'path', path: '/definitions' } },
    },
    false,
  ],
  [
    'an uppercase IPv6 host address',
    {
      models: {
        profiles: {
          main: {
            harness: 'agent-sdk',
            base_url: 'https://models.example.com',
            credential: 'deployment:models',
            auth_header: 'bearer',
            model: 'model-large',
            outside_claude: false,
            effort: 'medium',
            prices: { input: 1, cache_write: 1, cache_write_1h: 1, cached_input: 0.1, output: 4 },
          },
        },
        roles: { conversation: 'main' },
      },
      imp: { url: 'https://impd.example.com', host_addresses: ['2001:DB8::/32'] },
      definitions: { source: { kind: 'path', path: '/definitions' } },
    },
    true,
  ],
  [
    'a host address that is a name',
    {
      models: {
        profiles: {
          main: {
            harness: 'agent-sdk',
            base_url: 'https://models.example.com',
            credential: 'deployment:models',
            auth_header: 'bearer',
            model: 'model-large',
            outside_claude: false,
            effort: 'medium',
            prices: { input: 1, cache_write: 1, cache_write_1h: 1, cached_input: 0.1, output: 4 },
          },
        },
        roles: { conversation: 'main' },
      },
      imp: { url: 'https://impd.example.com', host_addresses: ['gateway.example.com'] },
      definitions: { source: { kind: 'path', path: '/definitions' } },
    },
    false,
  ],
  [
    'a canonical time zone',
    {
      models: {
        profiles: {
          main: {
            harness: 'agent-sdk',
            base_url: 'https://models.example.com',
            credential: 'deployment:models',
            auth_header: 'bearer',
            model: 'model-large',
            outside_claude: false,
            effort: 'medium',
            prices: { input: 1, cache_write: 1, cache_write_1h: 1, cached_input: 0.1, output: 4 },
          },
        },
        roles: { conversation: 'main' },
      },
      imp: { url: 'https://impd.example.com', host_addresses: ['192.0.2.10/32'] },
      definitions: { source: { kind: 'path', path: '/definitions' } },
      time: { default_zone: 'Europe/Lisbon' },
    },
    true,
  ],
  [
    'a time zone that does not exist',
    {
      models: {
        profiles: {
          main: {
            harness: 'agent-sdk',
            base_url: 'https://models.example.com',
            credential: 'deployment:models',
            auth_header: 'bearer',
            model: 'model-large',
            outside_claude: false,
            effort: 'medium',
            prices: { input: 1, cache_write: 1, cache_write_1h: 1, cached_input: 0.1, output: 4 },
          },
        },
        roles: { conversation: 'main' },
      },
      imp: { url: 'https://impd.example.com', host_addresses: ['192.0.2.10/32'] },
      definitions: { source: { kind: 'path', path: '/definitions' } },
      time: { default_zone: 'Mars/Olympus_Mons' },
    },
    false,
  ],
  [
    'a context cap below the CLI range',
    {
      models: {
        profiles: {
          main: {
            harness: 'agent-sdk',
            base_url: 'https://models.example.com',
            credential: 'deployment:models',
            auth_header: 'bearer',
            model: 'model-large',
            outside_claude: false,
            effort: 'medium',
            context_tokens: 99_999,
          },
        },
        roles: { conversation: 'main' },
      },
      imp: { url: 'https://impd.example.com', host_addresses: ['192.0.2.10/32'] },
      definitions: { source: { kind: 'path', path: '/definitions' } },
    },
    false,
  ],
  [
    'a port past 65535',
    {
      server: { port: 65_536 },
      models: {
        profiles: {
          main: {
            harness: 'agent-sdk',
            base_url: 'https://models.example.com',
            credential: 'deployment:models',
            auth_header: 'bearer',
            model: 'model-large',
            outside_claude: false,
            effort: 'medium',
            prices: { input: 1, cache_write: 1, cache_write_1h: 1, cached_input: 0.1, output: 4 },
          },
        },
        roles: { conversation: 'main' },
      },
      imp: { url: 'https://impd.example.com', host_addresses: ['192.0.2.10/32'] },
      definitions: { source: { kind: 'path', path: '/definitions' } },
    },
    false,
  ],
  [
    'a profile ID that is not a slug',
    {
      models: {
        profiles: {
          Main: {
            harness: 'agent-sdk',
            base_url: 'https://models.example.com',
            credential: 'deployment:models',
            auth_header: 'bearer',
            model: 'model-large',
            outside_claude: false,
            effort: 'medium',
            prices: { input: 1, cache_write: 1, cache_write_1h: 1, cached_input: 0.1, output: 4 },
          },
        },
        roles: { conversation: 'main' },
      },
      imp: { url: 'https://impd.example.com', host_addresses: ['192.0.2.10/32'] },
      definitions: { source: { kind: 'path', path: '/definitions' } },
    },
    false,
  ],
  [
    'the worker role in the turn input log',
    {
      models: {
        profiles: {
          main: {
            harness: 'agent-sdk',
            base_url: 'https://models.example.com',
            credential: 'deployment:models',
            auth_header: 'bearer',
            model: 'model-large',
            outside_claude: false,
            effort: 'medium',
            prices: { input: 1, cache_write: 1, cache_write_1h: 1, cached_input: 0.1, output: 4 },
          },
        },
        roles: { conversation: 'main' },
      },
      imp: { url: 'https://impd.example.com', host_addresses: ['192.0.2.10/32'] },
      definitions: { source: { kind: 'path', path: '/definitions' } },
      turn_input_log: { roles: ['task', 'worker'] },
    },
    false,
  ],
  [
    'the checker role in the turn input log',
    {
      models: {
        profiles: {
          main: {
            harness: 'agent-sdk',
            base_url: 'https://models.example.com',
            credential: 'deployment:models',
            auth_header: 'bearer',
            model: 'model-large',
            outside_claude: false,
            effort: 'medium',
            prices: { input: 1, cache_write: 1, cache_write_1h: 1, cached_input: 0.1, output: 4 },
          },
        },
        roles: { conversation: 'main' },
      },
      imp: { url: 'https://impd.example.com', host_addresses: ['192.0.2.10/32'] },
      definitions: { source: { kind: 'path', path: '/definitions' } },
      turn_input_log: { roles: ['checker'] },
    },
    false,
  ],
  [
    'the task role in the turn input log',
    {
      models: {
        profiles: {
          main: {
            harness: 'agent-sdk',
            base_url: 'https://models.example.com',
            credential: 'deployment:models',
            auth_header: 'bearer',
            model: 'model-large',
            outside_claude: false,
            effort: 'medium',
            prices: { input: 1, cache_write: 1, cache_write_1h: 1, cached_input: 0.1, output: 4 },
          },
        },
        roles: { conversation: 'main' },
      },
      imp: { url: 'https://impd.example.com', host_addresses: ['192.0.2.10/32'] },
      definitions: { source: { kind: 'path', path: '/definitions' } },
      turn_input_log: { roles: ['task'] },
    },
    true,
  ],
])('it gives the same answer as a release build for %s', (_label, config, expected) => {
  Object.assign(globalThis, { NIXIE_TEST_BUILD: false });

  onTestFinished(() => {
    Object.assign(globalThis, { NIXIE_TEST_BUILD: true });
  });

  const ctx = setupTest();
  const isSchemaValid = ctx.validate(config).valid;
  const isNixieValid = deploymentConfigSchema.safeParse(config).success;

  expect(isSchemaValid).toBe(expected);
  expect(isNixieValid).toBe(expected);
});

test('it refuses a time zone alias that a release build reads', () => {
  Object.assign(globalThis, { NIXIE_TEST_BUILD: false });

  onTestFinished(() => {
    Object.assign(globalThis, { NIXIE_TEST_BUILD: true });
  });

  const ctx = setupTest();

  const config = {
    models: {
      profiles: {
        main: {
          harness: 'agent-sdk',
          base_url: 'https://models.example.com',
          credential: 'deployment:models',
          auth_header: 'bearer',
          model: 'model-large',
          outside_claude: false,
          effort: 'medium',
          prices: { input: 1, cache_write: 1, cache_write_1h: 1, cached_input: 0.1, output: 4 },
        },
      },
      roles: { conversation: 'main' },
    },
    imp: { url: 'https://impd.example.com', host_addresses: ['192.0.2.10/32'] },
    definitions: { source: { kind: 'path', path: '/definitions' } },
    time: { default_zone: 'europe/lisbon' },
  };

  const isSchemaValid = ctx.validate(config).valid;
  const isNixieValid = deploymentConfigSchema.safeParse(config).success;

  expect(isSchemaValid).toBeFalse();
  expect(isNixieValid).toBeTrue();
});

test('it accepts a role that names a missing profile, which a release build refuses', () => {
  Object.assign(globalThis, { NIXIE_TEST_BUILD: false });

  onTestFinished(() => {
    Object.assign(globalThis, { NIXIE_TEST_BUILD: true });
  });

  const ctx = setupTest();

  const config = {
    models: {
      profiles: {
        main: {
          harness: 'agent-sdk',
          base_url: 'https://models.example.com',
          credential: 'deployment:models',
          auth_header: 'bearer',
          model: 'model-large',
          outside_claude: false,
          effort: 'medium',
          prices: { input: 1, cache_write: 1, cache_write_1h: 1, cached_input: 0.1, output: 4 },
        },
      },
      roles: { conversation: 'main', task: 'spare' },
    },
    imp: { url: 'https://impd.example.com', host_addresses: ['192.0.2.10/32'] },
    definitions: { source: { kind: 'path', path: '/definitions' } },
  };

  const isSchemaValid = ctx.validate(config).valid;
  const isNixieValid = deploymentConfigSchema.safeParse(config).success;

  expect(isSchemaValid).toBeTrue();
  expect(isNixieValid).toBeFalse();
});

test.each(['openai', 'gemini'])(
  'it accepts the image provider %s in the published schema and at load',
  (provider) => {
    Object.assign(globalThis, { NIXIE_TEST_BUILD: false });

    onTestFinished(() => {
      Object.assign(globalThis, { NIXIE_TEST_BUILD: true });
    });

    const ctx = setupTest();

    const config = {
      models: {
        profiles: {
          main: {
            harness: 'agent-sdk',
            base_url: 'https://models.example.com',
            credential: 'deployment:models',
            auth_header: 'bearer',
            model: 'model-large',
            outside_claude: false,
            effort: 'medium',
            prices: { input: 1, cache_write: 1, cache_write_1h: 1, cached_input: 0.1, output: 4 },
          },
        },
        roles: { conversation: 'main' },
      },
      imp: { url: 'https://impd.example.com', host_addresses: ['192.0.2.10/32'] },
      definitions: { source: { kind: 'path', path: '/definitions' } },
      images: {
        default: 'easel',
        profiles: {
          easel: {
            provider,
            model: 'easel-1',
            credential: 'deployment:easel',
            prices: { '1024x1024': 1, '1536x1024': 1, '1024x1536': 1 },
          },
        },
      },
    };

    const isPublished = ctx.validate(config).valid;
    const loaded = deploymentConfigSchema.parse(config);

    expect({ isPublished, images: loaded.images }).toStrictEqual({
      isPublished: true,
      images: {
        default: 'easel',
        profiles: {
          easel: {
            provider,
            model: 'easel-1',
            credential: 'deployment:easel',
            prices: { '1024x1024': 1, '1536x1024': 1, '1024x1536': 1 },
          },
        },
      },
    });
  },
);

test('it refuses an image provider that no adapter has, in the published schema and at load', () => {
  Object.assign(globalThis, { NIXIE_TEST_BUILD: false });

  onTestFinished(() => {
    Object.assign(globalThis, { NIXIE_TEST_BUILD: true });
  });

  const ctx = setupTest();

  const config = {
    models: {
      profiles: {
        main: {
          harness: 'agent-sdk',
          base_url: 'https://models.example.com',
          credential: 'deployment:models',
          auth_header: 'bearer',
          model: 'model-large',
          outside_claude: false,
          effort: 'medium',
          prices: { input: 1, cache_write: 1, cache_write_1h: 1, cached_input: 0.1, output: 4 },
        },
      },
      roles: { conversation: 'main' },
    },
    imp: { url: 'https://impd.example.com', host_addresses: ['192.0.2.10/32'] },
    definitions: { source: { kind: 'path', path: '/definitions' } },
    images: {
      default: 'easel',
      profiles: {
        easel: {
          provider: 'brushwork',
          model: 'easel-1',
          credential: 'deployment:easel',
          prices: { '1024x1024': 1, '1536x1024': 1, '1024x1536': 1 },
        },
      },
    },
  };

  const isPublished = ctx.validate(config).valid;
  const loaded = deploymentConfigSchema.safeParse(config);

  expect({ isPublished, loaded }).toMatchObject({
    isPublished: false,
    loaded: {
      success: false,
      error: {
        issues: expect.arrayContaining([
          expect.objectContaining({ path: ['images', 'profiles', 'easel', 'provider'] }),
        ]),
      },
    },
  });
});
