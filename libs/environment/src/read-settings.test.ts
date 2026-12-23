import { expect, test } from 'bun:test';
import { z } from 'zod';
import { readSettings } from './read-settings.ts';

function setupTest() {
  const schema = z.object({
    SHED_DOOR: z.string().optional(),
    SHED_ROOF_COLOUR: z.string().default('green'),
    SHED_PORT: z.string().regex(/^\d+$/u, 'must be a port number').transform(Number).optional(),
  });

  return {
    read: (env: Readonly<Record<string, string | undefined>>) =>
      readSettings({
        env,
        prefix: 'SHED_',
        schema,
        elsewhere: { SHED_KEY: 'it belongs to the gate, and nixie must not hold it' },
      }),
  };
}

test('it reads each setting, fills in a default, and leaves other variables alone', () => {
  const ctx = setupTest();

  expect(ctx.read({ SHED_DOOR: 'oak', SHED_PORT: '8080', PATH: '/usr/bin' })).toStrictEqual({
    kind: 'read',
    settings: { SHED_DOOR: 'oak', SHED_PORT: 8080, SHED_ROOF_COLOUR: 'green' },
  });
});

test('it counts an empty value as left out, for a name it knows and one it does not', () => {
  const ctx = setupTest();

  expect(
    ctx.read({ SHED_ROOF_COLOUR: '', SHED_DOOR: undefined, SHED_WINDOW: '', SHED_KEY: '' }),
  ).toStrictEqual({
    kind: 'read',
    settings: { SHED_ROOF_COLOUR: 'green' },
  });
});

test('it refuses every unknown name, sorted, then every bad value, and still reads the rest', () => {
  const ctx = setupTest();

  const read = ctx.read({
    SHED_WINDOW: 'marker-larkspur',
    SHED_PORT: 'marker-larkspur',
    SHED_ROOF_COLOR: 'marker-larkspur',
    SHED_KEY: 'marker-larkspur',
    SHED_DOOR: 'oak',
  });

  expect(read).toStrictEqual({
    kind: 'refused',
    lines: [
      'refused unknown-setting: nixie reads no setting named SHED_KEY: it belongs to the gate, and nixie must not hold it',
      'refused unknown-setting: nixie reads no setting named SHED_ROOF_COLOR. Did you mean SHED_ROOF_COLOUR?',
      'refused unknown-setting: nixie reads no setting named SHED_WINDOW',
      'refused bad-setting: SHED_PORT must be a port number',
    ],
    settings: { SHED_DOOR: 'oak', SHED_ROOF_COLOUR: 'green' },
  });
});

test.each([
  ['SHED_SERVICE_HOST', '10.0.0.7'],
  ['SHED_SERVICE_PORT', '80'],
  ['SHED_SERVICE_PORT_HTTP', '80'],
  ['SHED_PORT_80_TCP_ADDR', '10.0.0.7'],
  ['SHED_WEB_PORT', 'tcp://10.0.0.7:80'],
])('it says how to stop Kubernetes adding %s', (name, value) => {
  const ctx = setupTest();

  expect(ctx.read({ [name]: value })).toStrictEqual({
    kind: 'refused',
    lines: [
      `refused unknown-setting: nixie reads no setting named ${name}. Kubernetes adds it: set enableServiceLinks: false on the pod`,
    ],
    settings: { SHED_ROOF_COLOUR: 'green' },
  });
});

test('it says how to stop Kubernetes setting a port that nixie reads itself', () => {
  const ctx = setupTest();

  expect(ctx.read({ SHED_PORT: 'tcp://10.0.0.7:80' })).toStrictEqual({
    kind: 'refused',
    lines: [
      'refused bad-setting: SHED_PORT holds an address that Kubernetes adds: set enableServiceLinks: false on the pod',
    ],
    settings: { SHED_ROOF_COLOUR: 'green' },
  });
});

test('it keeps its own advice for an address set on a setting that is no port', () => {
  const ctx = setupTest();

  expect(ctx.read({ SHED_ROOF_COLOR: 'tcp://10.0.0.7:80' })).toStrictEqual({
    kind: 'refused',
    lines: [
      'refused unknown-setting: nixie reads no setting named SHED_ROOF_COLOR. Did you mean SHED_ROOF_COLOUR?',
    ],
    settings: { SHED_ROOF_COLOUR: 'green' },
  });
});
