import { expect, onTestFinished, test } from 'bun:test';
import { codingConfigSchema } from '@heynixie/coding';
import { startFakeATCGateway } from '@heynixie/coding-atc/test-utils';
import { createResolver } from '@heynixie/credentials';
import { createServerCoding } from './create-server-coding';

function setupTest() {
  const coding = codingConfigSchema.parse({
    atc: {
      url: 'https://atc.example.net',
      principal: 'service:nixie',
      token: 'deployment:atc_token',
      targets: [{ daemon: 'cloud', target: 'cloud' }],
      defaultTarget: 'cloud/cloud',
    },
  });

  const file = {
    deployment_key: '',
    model_credentials: {},
    connector_credentials: { atc_token: 'atcs_token-value' },
    settings: {},
  };

  return {
    file,
    options: {
      config: { coding, owner: { name: 'your human', pronouns: { they: 'they', their: 'their' } } },
      secrets: {
        resolveCredential: createResolver(file),
        readFileValue: () => 'atcs_token-value',
      },
      log: () => {},
      testGatewayURL: null,
    },
  };
}

test('it builds no coding runner for a deployment that sets no coding section', () => {
  const ctx = setupTest();

  const coding = createServerCoding({
    ...ctx.options,
    config: { ...ctx.options.config, coding: undefined },
  });

  expect(coding).toBeNull();
});

test('it refuses to start when the config names the atc token and the connector credentials have none', () => {
  const ctx = setupTest();

  const secrets = {
    resolveCredential: createResolver({ ...ctx.file, connector_credentials: {} }),
    readFileValue: () => '',
  };

  expect(() => createServerCoding({ ...ctx.options, secrets })).toThrow(
    'coding.atc.token is deployment:atc_token, and the secrets file has no connector_credentials entry atc_token',
  );
});

test('it builds the runner of the adapter atc, which lists the sessions of a configured target through the test gateway', async () => {
  const ctx = setupTest();
  const gateway = startFakeATCGateway({ token: 'atcs_token-value' });

  onTestFinished(() => gateway.stop());

  gateway.addSession({ id: 'cloud.3f9a1c2e.a', name: 'Billing' });

  const coding = createServerCoding({ ...ctx.options, testGatewayURL: gateway.url });

  const listed = await coding?.adapter.list();

  expect({
    adapter: coding?.adapter.id,
    runner: coding?.runner.definition.key,
    names: listed?.status === 'ok' ? listed.value.map((session) => session.name) : null,
  }).toStrictEqual({ adapter: 'atc', runner: 'atc', names: ['Billing'] });
});

test('it refuses a read of the tasks context before the server binds it', () => {
  const ctx = setupTest();
  const coding = createServerCoding(ctx.options);

  expect(() => coding?.context.tasks).toThrow('the coding runner ran before the server bound');
});
